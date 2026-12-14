-- ADR-045: the platform's own accounts for every app (no external sign-in provider), and one business per
-- installation, which either the POS or Admin Mobile can create.
--
-- One account = one identity + one `pos_pin` provider binding. It has a PIN (tills) and may also have a
-- password (Admin Mobile). Nothing here changes authorization: membership, roles and scopes still decide.

-- ===== 1. Passwords, recovery codes, app sessions, sign-in throttling =====================================
-- These tables live in staff_private and have no grants: only the functions below can reach them.
create table staff_private.account_passwords (
  tenant_id uuid not null,
  membership_id uuid not null,
  -- One-way scrypt verifiers: {"salt","hash","n","r","p","keyLength"}. Plain text is never stored.
  verifier jsonb not null,
  recovery_verifier jsonb,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, membership_id),
  foreign key (tenant_id, membership_id) references public.memberships (tenant_id, id) on delete cascade
);
create table staff_private.account_sessions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  membership_id uuid not null,
  provider_subject text not null,
  -- sha256 of a 256-bit random token. The token itself is only ever held by the signed-in phone.
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  foreign key (tenant_id, membership_id) references public.memberships (tenant_id, id) on delete cascade
);
create index account_sessions_member_idx on staff_private.account_sessions (tenant_id, membership_id);
create table staff_private.account_attempts (
  attempt_key text primary key,
  failed_count integer not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);
alter table staff_private.account_passwords enable row level security;
alter table staff_private.account_sessions enable row level security;
alter table staff_private.account_attempts enable row level security;

-- The attempt is counted BEFORE the password is checked, under the row lock, so parallel guesses cannot all
-- slip past the limit. Every 5 failures lock the key: 30 s, 1 min, 2 min … up to 15 min. Success clears it.
create function staff_private.account_attempt(p_key text) returns boolean
language plpgsql security definer set search_path='' as $f$
declare a staff_private.account_attempts; v_failed integer;
begin
  delete from staff_private.account_attempts where updated_at<clock_timestamp()-interval '1 day' and attempt_key<>p_key;
  insert into staff_private.account_attempts(attempt_key) values(p_key) on conflict do nothing;
  select * into a from staff_private.account_attempts where attempt_key=p_key for update;
  if a.locked_until is not null and a.locked_until>clock_timestamp() then return false; end if;
  v_failed:=case when a.updated_at<clock_timestamp()-interval '1 day' then 1 else a.failed_count+1 end;
  update staff_private.account_attempts set failed_count=v_failed,updated_at=clock_timestamp(),
    locked_until=case when v_failed%5=0
      then clock_timestamp()+least(interval '15 minutes',interval '30 seconds'*power(2,least(v_failed/5-1,10))) end
    where attempt_key=p_key;
  return true;
end $f$;

-- One sign-in (kind 'password') or recovery (kind 'recovery') attempt. Unknown names are counted the same way.
create function staff_private.account_sign_in_begin(p_kind text,p_username text) returns jsonb
language plpgsql security definer set search_path='' as $f$
declare v_name text:=lower(btrim(coalesce(p_username,''))); v_account jsonb;
begin
  if p_kind not in ('password','recovery') or length(v_name) not between 1 and 64 then
    raise exception using errcode='22023',message='Invalid sign-in'; end if;
  if not staff_private.account_attempt(p_kind||':'||v_name) then
    return jsonb_build_object('locked',true,'account',null); end if;
  select jsonb_build_object('subject',b.provider_subject,'tenantId',m.tenant_id,'membershipId',m.id,
      'username',u.login_username,'displayName',coalesce(u.display_name,u.login_username),
      'verifier',case p_kind when 'password' then p.verifier else p.recovery_verifier end)
    into v_account
    from public.user_identities u
    join public.user_identity_provider_bindings b on b.user_identity_id=u.id and b.provider='pos_pin' and b.unlinked_at is null
    join public.memberships m on m.user_identity_id=u.id and m.status='active'
    join staff_private.account_passwords p on p.tenant_id=m.tenant_id and p.membership_id=m.id
    where u.login_username=v_name and u.status='active' limit 1;
  return jsonb_build_object('locked',false,'account',case when v_account->'verifier'='null'::jsonb then null else v_account end);
end $f$;

create function staff_private.account_attempt_succeeded(p_kind text,p_username text) returns void
language sql security definer set search_path='' as $f$
  delete from staff_private.account_attempts where attempt_key=p_kind||':'||lower(btrim(p_username))
$f$;

create function staff_private.account_session_create(p_tenant uuid,p_membership uuid,p_subject text,p_token_hash text,p_ttl_seconds integer)
returns timestamptz language plpgsql security definer set search_path='' as $f$
declare v_expires timestamptz:=clock_timestamp()+make_interval(secs=>p_ttl_seconds);
begin
  delete from staff_private.account_sessions where tenant_id=p_tenant and membership_id=p_membership
    and (expires_at<now() or revoked_at<now()-interval '30 days');
  insert into staff_private.account_sessions(tenant_id,membership_id,provider_subject,token_hash,expires_at)
    values(p_tenant,p_membership,p_subject,p_token_hash,v_expires);
  return v_expires;
end $f$;

-- Returns the account's provider subject for a live session, and slides its expiry at most once an hour.
create function staff_private.account_session_resolve(p_token_hash text,p_ttl_seconds integer) returns text
language plpgsql security definer set search_path='' as $f$
declare s staff_private.account_sessions;
begin
  select * into s from staff_private.account_sessions
    where token_hash=p_token_hash and revoked_at is null and expires_at>clock_timestamp();
  if not found then return null; end if;
  if s.last_seen_at<clock_timestamp()-interval '1 hour' then
    update staff_private.account_sessions set last_seen_at=clock_timestamp(),
      expires_at=clock_timestamp()+make_interval(secs=>p_ttl_seconds) where id=s.id and revoked_at is null;
  end if;
  return s.provider_subject;
end $f$;

create function staff_private.account_session_revoke(p_token_hash text) returns void
language sql security definer set search_path='' as $f$
  update staff_private.account_sessions set revoked_at=clock_timestamp() where token_hash=p_token_hash and revoked_at is null
$f$;

-- Set, replace or (null verifier) remove a member's password. Always signs that member's phones out, except
-- the session making its own change. Changing someone else needs authority over everything they can do.
create function staff_private.account_password_set(p_tenant uuid,p_actor uuid,p_membership uuid,p_verifier jsonb,p_keep_token_hash text)
returns void language plpgsql security definer set search_path='' as $f$
begin
  if not exists(select 1 from public.staff_pos_pin_credentials c
      join public.memberships m on m.tenant_id=c.tenant_id and m.id=c.membership_id
      where c.tenant_id=p_tenant and c.membership_id=p_membership and m.status='active') then
    raise exception using errcode='ST404',message='Account not found'; end if;
  if p_actor is distinct from p_membership then
    perform staff_private.assert_covers_target(p_tenant,p_actor,p_membership); end if;
  if p_verifier is null then
    delete from staff_private.account_passwords where tenant_id=p_tenant and membership_id=p_membership;
  else
    insert into staff_private.account_passwords as ap (tenant_id,membership_id,verifier) values(p_tenant,p_membership,p_verifier)
      on conflict (tenant_id,membership_id) do update set verifier=excluded.verifier,updated_at=now(),
        -- Someone else resetting the password also cancels the old recovery code.
        recovery_verifier=case when p_actor=p_membership then ap.recovery_verifier end;
  end if;
  update staff_private.account_sessions set revoked_at=clock_timestamp()
    where tenant_id=p_tenant and membership_id=p_membership and revoked_at is null
      and (p_keep_token_hash is null or token_hash<>p_keep_token_hash);
end $f$;

create function staff_private.account_own_username(p_tenant uuid,p_membership uuid) returns text
language sql stable security definer set search_path='' as $f$
  select u.login_username from public.memberships m join public.user_identities u on u.id=m.user_identity_id
    where m.tenant_id=p_tenant and m.id=p_membership
$f$;

create function staff_private.account_recovery_set(p_tenant uuid,p_membership uuid,p_verifier jsonb) returns void
language plpgsql security definer set search_path='' as $f$
begin
  update staff_private.account_passwords set recovery_verifier=p_verifier where tenant_id=p_tenant and membership_id=p_membership;
  if not found then raise exception using errcode='ST404',message='Account not found'; end if;
end $f$;

-- Single use: the code must still be the one that was just checked.
create function staff_private.account_recovery_use(p_tenant uuid,p_membership uuid,p_checked jsonb,p_verifier jsonb) returns boolean
language plpgsql security definer set search_path='' as $f$
begin
  update staff_private.account_passwords set verifier=p_verifier,recovery_verifier=null,updated_at=now()
    where tenant_id=p_tenant and membership_id=p_membership and recovery_verifier=p_checked;
  if not found then return false; end if;
  update staff_private.account_sessions set revoked_at=clock_timestamp()
    where tenant_id=p_tenant and membership_id=p_membership and revoked_at is null;
  return true;
end $f$;

create function staff_private.accounts_with_password(p_tenant uuid) returns uuid[]
language sql stable security definer set search_path='' as $f$
  select coalesce(array_agg(membership_id),'{}') from staff_private.account_passwords where tenant_id=p_tenant
$f$;

grant create on schema staff_private to staff_writer;
do $b$ declare f text; begin
  foreach f in array array['account_passwords','account_sessions','account_attempts'] loop
    execute format('alter table staff_private.%I owner to staff_writer',f);
    execute format('revoke all on staff_private.%I from public,anon,authenticated,service_role',f);
  end loop;
  foreach f in array array['account_attempt(text)','account_sign_in_begin(text,text)','account_attempt_succeeded(text,text)',
    'account_session_create(uuid,uuid,text,text,integer)','account_session_resolve(text,integer)','account_session_revoke(text)',
    'account_password_set(uuid,uuid,uuid,jsonb,text)','account_own_username(uuid,uuid)','account_recovery_set(uuid,uuid,jsonb)',
    'account_recovery_use(uuid,uuid,jsonb,jsonb)','accounts_with_password(uuid)'] loop
    execute 'alter function staff_private.'||f||' owner to staff_writer';
    execute 'revoke all on function staff_private.'||f||' from public,anon,authenticated';
    if f<>'account_attempt(text)' then execute 'grant execute on function staff_private.'||f||' to service_role'; end if;
  end loop;
end $b$;
revoke create on schema staff_private from staff_writer;

-- ===== 2. One business per installation ===================================================================
drop function settings_private.create_first_business(text,text,jsonb);
drop function settings_private.business_setup_status(text);
drop table settings_private.business_onboarding_commands;

create table settings_private.installation_setup (
  singleton boolean primary key default true check (singleton),
  normalized_key text not null check (length(normalized_key) between 1 and 200),
  -- Business and owner details only. Passwords, PINs and their verifiers are never part of the intent.
  intent jsonb not null,
  response jsonb not null,
  created_at timestamptz not null default now()
);
alter table settings_private.installation_setup enable row level security;

grant usage on schema staff_private to onboarding_writer;
grant insert on staff_private.account_passwords to onboarding_writer;
create policy onboarding_writer_insert on staff_private.account_passwords for insert to onboarding_writer with check (true);
grant insert on public.staff_pos_pin_credentials to onboarding_writer;
create policy onboarding_writer_insert on public.staff_pos_pin_credentials for insert to onboarding_writer with check (true);

create function settings_private.create_installation(p_key text,p_input jsonb,p_subject text,p_pin jsonb,p_password jsonb) returns jsonb
language plpgsql security definer set search_path='' as $f$
declare
  v_key text:=lower(btrim(coalesce(p_key,'')));
  v_fields text[]:=array['businessName','legalName','contactPhone','contactEmail','taxIdentifier','currency','timezone',
    'locale','countryCode','ownerName','username'];
  v_done settings_private.installation_setup; v_tenant uuid:=gen_random_uuid(); v_identity uuid; v_membership uuid;
  v_role uuid; v_scope uuid; v_response jsonb;
begin
  if length(v_key) not between 1 and 200 or p_input is null or jsonb_typeof(p_input)<>'object' or (p_input-v_fields)<>'{}'::jsonb
    or not (p_input ?& array['businessName','currency','timezone','locale','countryCode','ownerName','username'])
    or length(btrim(p_input->>'businessName')) not between 1 and 200 or length(btrim(p_input->>'ownerName')) not between 1 and 120
    or (p_input->>'username') !~ '^[a-z0-9][a-z0-9._-]{1,30}$' or (p_input->>'currency') !~ '^[A-Z]{3}$'
    or (p_input->>'locale') not in ('en','ar') or (p_input->>'countryCode') !~ '^[A-Z]{2}$'
    or not exists(select 1 from pg_catalog.pg_timezone_names where name=p_input->>'timezone')
    or length(coalesce(p_subject,''))<16 or p_pin is null or p_password is null then
    raise exception using errcode='22023',message='Invalid business setup'; end if;
  -- One global lock: the POS and a phone submitting together can never both create a business.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('installation-setup',0));
  select * into v_done from settings_private.installation_setup;
  if found and v_done.normalized_key=v_key then
    if v_done.intent<>p_input then raise exception using errcode='ID409',message='Idempotency conflict'; end if;
    return v_done.response;
  end if;
  if exists(select 1 from settings_private.installation_setup) or exists(select 1 from public.tenants) then
    raise exception using errcode='OB409',message='Business already created'; end if;
  if not exists(select 1 from public.permissions where key='settings.manage' and status='active')
    or not exists(select 1 from public.permissions where key='staff.manage' and status='active') then
    raise exception 'Business setup requires the canonical permission catalog'; end if;

  insert into public.user_identities(status,display_name,login_username)
    values('active',btrim(p_input->>'ownerName'),p_input->>'username') returning id into v_identity;
  insert into public.user_identity_provider_bindings(user_identity_id,provider,provider_subject)
    values(v_identity,'pos_pin',p_subject);
  insert into public.tenants(id,slug,display_name,legal_name,contact_phone,contact_email,tax_identifier,status,onboarding_state,
      default_currency,default_timezone,default_locale,country_code)
    values(v_tenant,'business-'||replace(v_tenant::text,'-',''),btrim(p_input->>'businessName'),nullif(btrim(p_input->>'legalName'),''),
      nullif(btrim(p_input->>'contactPhone'),''),nullif(btrim(p_input->>'contactEmail'),''),nullif(btrim(p_input->>'taxIdentifier'),''),
      'active','in_progress',p_input->>'currency',p_input->>'timezone',p_input->>'locale',p_input->>'countryCode');
  insert into public.memberships(tenant_id,user_identity_id,status,activated_at)
    values(v_tenant,v_identity,'active',now()) returning id into v_membership;
  insert into public.roles(tenant_id,name,description,is_protected)
    values(v_tenant,'Owner','Business owner; explicit platform permissions at creation.',true) returning id into v_role;
  insert into public.role_permissions(tenant_id,role_id,permission_id)
    select v_tenant,v_role,id from public.permissions where status='active';
  insert into public.access_scopes(tenant_id,name,scope_mode) values(v_tenant,'Entire business','tenant') returning id into v_scope;
  insert into public.membership_role_assignments(tenant_id,membership_id,role_id,access_scope_id,assignment_reason)
    values(v_tenant,v_membership,v_role,v_scope,'First-business owner setup');
  -- Ordinary protected role templates, so the owner can create manager and cashier accounts.
  insert into public.roles(tenant_id,name,description,is_protected)
    values(v_tenant,'Manager','Management and POS administration.',true) returning id into v_role;
  insert into public.role_permissions(tenant_id,role_id,permission_id)
    select v_tenant,v_role,id from public.permissions where status='active';
  insert into public.roles(tenant_id,name,description,is_protected)
    values(v_tenant,'Cashier','Connected register selling and own attendance.',true) returning id into v_role;
  insert into public.role_permissions(tenant_id,role_id,permission_id)
    select v_tenant,v_role,id from public.permissions where status='active'
      and key in ('catalog.read','inventory.read','orders.read','orders.create','orders.fulfill','inventory.issue','payments.capture','attendance.record');
  insert into public.staff_pos_pin_credentials(tenant_id,membership_id,salt_base64,hash_base64,scrypt_n,scrypt_r,scrypt_p,key_length,
      pos_role,pos_permissions,set_by_membership_id)
    values(v_tenant,v_membership,p_pin->>'salt',p_pin->>'hash',(p_pin->>'n')::int,(p_pin->>'r')::int,(p_pin->>'p')::int,
      (p_pin->>'keyLength')::int,'admin','{}',v_membership);
  insert into staff_private.account_passwords(tenant_id,membership_id,verifier) values(v_tenant,v_membership,p_password);
  v_response:=jsonb_build_object('tenantId',v_tenant,'tenantName',btrim(p_input->>'businessName'));
  insert into settings_private.installation_setup(normalized_key,intent,response) values(v_key,p_input,v_response);
  return v_response;
end $f$;

grant create on schema settings_private to onboarding_writer;
alter table settings_private.installation_setup owner to onboarding_writer;
alter function settings_private.create_installation(text,jsonb,text,jsonb,jsonb) owner to onboarding_writer;
revoke create on schema settings_private from onboarding_writer;
revoke all on settings_private.installation_setup from public,anon,authenticated,service_role;
revoke all on function settings_private.create_installation(text,jsonb,text,jsonb,jsonb) from public,anon,authenticated;
grant execute on function settings_private.create_installation(text,jsonb,text,jsonb,jsonb) to service_role;
comment on function settings_private.create_installation(text,jsonb,text,jsonb,jsonb) is
  'API-only. Creates the single business of this installation and its owner account after the API checks the one-time setup code.';
