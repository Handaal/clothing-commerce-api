-- Explicit Clerk first-business creation. No fixtures, existing-business claims, or automatic grants
-- on sign-in. The HTTP application verifies Clerk before passing the subject to these narrow RPCs.
do $block$ begin
  if not exists(select 1 from pg_roles where rolname='onboarding_writer') then
    create role onboarding_writer nologin noinherit nobypassrls;
  end if;
end $block$;
grant onboarding_writer to postgres;
grant usage on schema public, settings_private to onboarding_writer;
grant select, insert on public.tenants, public.user_identities, public.user_identity_provider_bindings,
  public.memberships, public.roles, public.role_permissions, public.access_scopes,
  public.membership_role_assignments to onboarding_writer;
grant select on public.permissions to onboarding_writer;
-- Row locks protect against concurrent identity deactivation and aliases of the same identity.
-- No RPC performs an UPDATE; this column grant only permits SELECT ... FOR UPDATE below.
grant update(id) on public.user_identities, public.user_identity_provider_bindings to onboarding_writer;
create policy onboarding_writer_lock on public.user_identities for update to onboarding_writer using (true) with check (true);
create policy onboarding_writer_lock on public.user_identity_provider_bindings for update to onboarding_writer using (true) with check (true);
do $block$
declare t text;
begin
  foreach t in array array['tenants','user_identities','user_identity_provider_bindings','memberships',
    'roles','role_permissions','access_scopes','membership_role_assignments'] loop
    execute format('create policy onboarding_writer_select on public.%I for select to onboarding_writer using (true)',t);
    execute format('create policy onboarding_writer_insert on public.%I for insert to onboarding_writer with check (true)',t);
  end loop;
end $block$;
create policy onboarding_writer_permissions on public.permissions for select to onboarding_writer using (true);

create table settings_private.business_onboarding_commands (
  provider_subject text primary key check (length(provider_subject) between 1 and 255),
  normalized_key text not null check (length(normalized_key) between 1 and 200),
  intent jsonb not null,
  response jsonb not null,
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  user_identity_id uuid not null references public.user_identities(id) on delete restrict,
  created_at timestamptz not null default now()
);
alter table settings_private.business_onboarding_commands enable row level security;
grant create on schema settings_private to onboarding_writer;
alter table settings_private.business_onboarding_commands owner to onboarding_writer;
revoke create on schema settings_private from onboarding_writer;
revoke all on settings_private.business_onboarding_commands from public, anon, authenticated, service_role;

create function settings_private.business_setup_status(p_subject text) returns jsonb
language plpgsql stable security definer set search_path='' as $f$
declare v_identity uuid; v_unlinked timestamptz; v_status text;
begin
  if p_subject is null or length(p_subject) not between 1 and 255 then
    raise exception using errcode='22023',message='Invalid subject'; end if;
  select b.user_identity_id,b.unlinked_at,u.status into v_identity,v_unlinked,v_status
    from public.user_identity_provider_bindings b join public.user_identities u on u.id=b.user_identity_id
    where b.provider='clerk' and b.provider_subject=p_subject;
  if not found then return jsonb_build_object('canCreateBusiness',true); end if;
  return jsonb_build_object('canCreateBusiness',v_unlinked is null and v_status='active'
    and not exists(select 1 from public.memberships where user_identity_id=v_identity)
    and not exists(select 1 from settings_private.business_onboarding_commands where provider_subject=p_subject));
end $f$;

create function settings_private.create_first_business(p_subject text,p_key text,p_input jsonb) returns jsonb
language plpgsql security definer set search_path='' as $f$
declare
  v_key text:=lower(btrim(coalesce(p_key,'')));
  v_identity uuid; v_unlinked timestamptz; v_status text;
  v_command settings_private.business_onboarding_commands%rowtype;
  v_tenant uuid:=gen_random_uuid(); v_membership uuid; v_role uuid; v_scope uuid; v_response jsonb;
begin
  if p_subject is null or length(p_subject) not between 1 and 255 or length(v_key) not between 1 and 200
    or p_input is null or jsonb_typeof(p_input)<>'object'
    or (p_input - array['businessName','ownerName','currency','timezone','locale','countryCode'])<>'{}'::jsonb
    or not (p_input ?& array['businessName','ownerName','currency','timezone','locale','countryCode'])
    or exists(select 1 from jsonb_each(p_input) where jsonb_typeof(value)<>'string')
    or length(btrim(p_input->>'businessName')) not between 1 and 200
    or length(btrim(p_input->>'ownerName')) not between 1 and 200
    or (p_input->>'currency') not in ('EGP','USD','EUR','GBP','SAR','AED')
    or (p_input->>'locale') not in ('en','ar')
    or (p_input->>'countryCode') !~ '^[A-Z]{2}$'
    or not exists(select 1 from pg_catalog.pg_timezone_names where name=p_input->>'timezone') then
    raise exception using errcode='22023',message='Invalid business setup'; end if;

  -- Serialize all first-business requests for the same verified provider subject, including those
  -- using different keys. No global first-owner gate and no adoption of an existing tenant by name.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('business-onboarding:'||p_subject,0));
  select b.user_identity_id,b.unlinked_at,u.status into v_identity,v_unlinked,v_status
    from public.user_identity_provider_bindings b join public.user_identities u on u.id=b.user_identity_id
    where b.provider='clerk' and b.provider_subject=p_subject for update of b,u;
  if v_identity is not null and (v_unlinked is not null or v_status<>'active') then
    raise exception using errcode='OB403',message='Business setup unavailable'; end if;
  select * into v_command from settings_private.business_onboarding_commands where provider_subject=p_subject;
  if found then
    if v_command.normalized_key<>v_key then
      raise exception using errcode='OB409',message='Business setup completed'; end if;
    if v_command.intent<>p_input then
      raise exception using errcode='ID409',message='Idempotency conflict'; end if;
    if not exists(select 1 from public.memberships m join public.tenants t on t.id=m.tenant_id
      where m.user_identity_id=v_identity and m.tenant_id=v_command.tenant_id and m.status='active' and t.status='active') then
      raise exception using errcode='OB403',message='Business setup unavailable'; end if;
    return v_command.response;
  end if;
  if v_identity is not null and exists(select 1 from public.memberships where user_identity_id=v_identity) then
    raise exception using errcode='OB403',message='Business setup unavailable'; end if;
  -- Require the platform's permission catalog; never invent permissions or silently repair drift.
  if not exists(select 1 from public.permissions where key='settings.manage' and status='active')
    or not exists(select 1 from public.permissions where key='staff.manage' and status='active') then
    raise exception 'Business setup requires the canonical permission catalog'; end if;

  if v_identity is null then
    insert into public.user_identities(status,display_name) values('active',btrim(p_input->>'ownerName')) returning id into v_identity;
    insert into public.user_identity_provider_bindings(user_identity_id,provider,provider_subject)
      values(v_identity,'clerk',p_subject);
  end if;
  insert into public.tenants(id,slug,display_name,status,onboarding_state,default_currency,default_timezone,default_locale,country_code)
    values(v_tenant,'business-'||replace(v_tenant::text,'-',''),btrim(p_input->>'businessName'),'active','completed',
      p_input->>'currency',p_input->>'timezone',p_input->>'locale',p_input->>'countryCode');
  insert into public.memberships(tenant_id,user_identity_id,status,activated_at)
    values(v_tenant,v_identity,'active',now()) returning id into v_membership;
  insert into public.roles(tenant_id,name,description,is_protected)
    values(v_tenant,'Owner','Business owner; explicit platform permissions at creation.',true) returning id into v_role;
  insert into public.role_permissions(tenant_id,role_id,permission_id)
    select v_tenant,v_role,id from public.permissions where status='active';
  -- A new business also needs assignable roles before its owner can create POS accounts or staff.
  -- These are ordinary protected role templates, not string-based authorization or assignments.
  insert into public.roles(tenant_id,name,description,is_protected)
    values(v_tenant,'Manager','Management and POS administration.',true) returning id into v_role;
  insert into public.role_permissions(tenant_id,role_id,permission_id)
    select v_tenant,v_role,id from public.permissions where status='active';
  insert into public.roles(tenant_id,name,description,is_protected)
    values(v_tenant,'Cashier','Connected register selling and own attendance.',true) returning id into v_role;
  insert into public.role_permissions(tenant_id,role_id,permission_id)
    select v_tenant,v_role,id from public.permissions where status='active'
      and key in ('catalog.read','inventory.read','orders.read','orders.create','orders.fulfill','inventory.issue','payments.capture','attendance.record');
  select id into v_role from public.roles where tenant_id=v_tenant and normalized_name='owner';
  insert into public.access_scopes(tenant_id,name,scope_mode)
    values(v_tenant,'Entire business','tenant') returning id into v_scope;
  insert into public.membership_role_assignments(tenant_id,membership_id,role_id,access_scope_id,assignment_reason)
    values(v_tenant,v_membership,v_role,v_scope,'First-business owner setup');
  v_response:=jsonb_build_object('tenantId',v_tenant,'tenantName',btrim(p_input->>'businessName'),'membershipId',v_membership);
  insert into settings_private.business_onboarding_commands(provider_subject,normalized_key,intent,response,tenant_id,user_identity_id)
    values(p_subject,v_key,p_input,v_response,v_tenant,v_identity);
  return v_response;
end $f$;

grant create on schema settings_private to onboarding_writer;
alter function settings_private.business_setup_status(text) owner to onboarding_writer;
alter function settings_private.create_first_business(text,text,jsonb) owner to onboarding_writer;
revoke create on schema settings_private from onboarding_writer;
revoke all on function settings_private.business_setup_status(text),settings_private.create_first_business(text,text,jsonb) from public,anon,authenticated;
grant execute on function settings_private.business_setup_status(text),settings_private.create_first_business(text,text,jsonb) to service_role;
comment on function settings_private.create_first_business(text,text,jsonb) is
  'API-only explicit creation for a verified Clerk subject with no previous membership. Atomically creates only a new tenant and its first owner, with durable exact replay.';
