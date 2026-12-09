-- Only an owner can act on owners. Follows 20261203170000 (the Owner role cannot be removed).
--
--   * Giving someone the Owner role needs an actor who holds it (ST416), on every path that assigns a role;
--     the assignable-role catalog hides Owner from everyone else. The built-in Manager role holds every
--     permission, so the permission-subset check alone let a manager hand out Owner.
--   * Suspending or deactivating an owner needs an owner (ST416), and the last active owner can never be
--     suspended or deactivated, not even by themselves (ST417): nobody could give Owner out again.
--   * Reactivating an owner is still open to anyone who manages staff.
--
-- The replaced functions are otherwise unchanged (owner and grants are preserved).

grant create on schema staff_private to staff_writer;

create function staff_private.holds_owner_role(p_tenant uuid,p_membership uuid) returns boolean
language sql stable security definer set search_path='' as $f$
 select exists(select 1 from public.membership_role_assignments a
  join public.roles r on r.tenant_id=a.tenant_id and r.id=a.role_id
  where a.tenant_id=p_tenant and a.membership_id=p_membership and a.unassigned_at is null
    and r.is_protected and r.normalized_name='owner')
$f$;

create function staff_private.assert_may_grant_role(p_tenant uuid,p_actor uuid,p_role uuid) returns void
language plpgsql stable security definer set search_path='' as $f$
begin
 if exists(select 1 from public.roles r where r.tenant_id=p_tenant and r.id=p_role
    and r.is_protected and r.normalized_name='owner')
   and not staff_private.holds_owner_role(p_tenant,p_actor) then
   raise exception using errcode='ST416',message='Only an owner can give the Owner role'; end if;
end $f$;

alter function staff_private.holds_owner_role(uuid,uuid) owner to staff_writer;
alter function staff_private.assert_may_grant_role(uuid,uuid,uuid) owner to staff_writer;
revoke create on schema staff_private from staff_writer;
revoke all on function staff_private.holds_owner_role(uuid,uuid),
 staff_private.assert_may_grant_role(uuid,uuid,uuid) from public,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION staff_private.assign_role(p_tenant uuid, p_actor uuid, p_key text, p_membership uuid, p_role uuid, p_scope uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_intent jsonb; v_replay jsonb; v_m public.memberships; v_r public.roles; v_s public.access_scopes;
 v_caller text[]; v_missing text[]; v_response jsonb;
begin
 if p_tenant is null or p_actor is null or p_membership is null or p_role is null or p_scope is null
   or (p_reason is not null and length(btrim(p_reason)) not between 1 and 500) then
   raise exception using errcode='22023',message='Invalid assignment command'; end if;
 v_intent:=jsonb_build_object('op','assign','actor',p_actor,'membershipId',p_membership,'roleId',p_role,'accessScopeId',p_scope,'reason',p_reason);
 v_replay:=staff_private.begin_command(p_tenant,p_key,v_intent);
 if v_replay is not null then return v_replay; end if;
 select * into v_m from public.memberships where tenant_id=p_tenant and id=p_membership for update;
 if not found then raise exception using errcode='ST404',message='Membership not found'; end if;
 if v_m.status='deactivated' then raise exception using errcode='ST409',message='Membership is revoked'; end if;
 select * into v_r from public.roles where tenant_id=p_tenant and id=p_role;
 if not found then raise exception using errcode='ST404',message='Role not found'; end if;
 if v_r.status<>'active' then raise exception using errcode='ST409',message='Role is archived'; end if;
 select * into v_s from public.access_scopes where tenant_id=p_tenant and id=p_scope;
 if not found then raise exception using errcode='ST404',message='Access scope not found'; end if;
 if v_s.status<>'active' then raise exception using errcode='ST409',message='Access scope is archived'; end if;
 -- Anti-escalation subset check against the actor's own tenant-wide permissions.
 perform staff_private.assert_may_grant_role(p_tenant,p_actor,p_role);
 v_caller:=staff_private.tenant_permission_keys(p_tenant,p_actor);
 select coalesce(array_agg(p.key),'{}') into v_missing
  from public.role_permissions rp join public.permissions p on p.id=rp.permission_id and p.status='active'
  where rp.tenant_id=p_tenant and rp.role_id=p_role and not (p.key=any(v_caller));
 if array_length(v_missing,1) is not null then
   raise exception using errcode='ST403',message='Assignment would grant permissions the caller does not hold'; end if;
 insert into public.membership_role_assignments(tenant_id,membership_id,role_id,access_scope_id,assignment_reason)
  values(p_tenant,p_membership,p_role,p_scope,p_reason);
 -- Only a person with a POS account has a row here; everyone else is untouched.
 if exists(select 1 from public.role_permissions rp join public.permissions p on p.id=rp.permission_id
    and p.status='active' and p.key='staff.manage' where rp.tenant_id=p_tenant and rp.role_id=p_role) then
   update public.staff_pos_pin_credentials set pos_role='admin',set_by_membership_id=p_actor,updated_at=now()
    where tenant_id=p_tenant and membership_id=p_membership and pos_role<>'admin';
 end if;
 v_response:=staff_private.staff_detail_json(p_tenant,p_membership);
 return staff_private.finish_command(p_tenant,p_key,v_intent,v_response);
end $function$;

CREATE OR REPLACE FUNCTION staff_private.create_staff_login(p_tenant uuid, p_actor uuid, p_key text, p_subject text, p_username text, p_display_name text, p_role uuid, p_scope uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_intent jsonb; v_replay jsonb;
  v_subject text := btrim(coalesce(p_subject,''));
  v_username text := lower(btrim(coalesce(p_username,'')));
  v_display text := btrim(coalesce(p_display_name,''));
  v_identity uuid; v_membership uuid; v_m_status text;
  v_r public.roles; v_s public.access_scopes;
  v_caller text[]; v_missing text[]; v_response jsonb;
begin
  if p_tenant is null or p_actor is null or p_role is null or p_scope is null
    or v_subject='' or v_display='' or v_username='' then
    raise exception using errcode='22023', message='Invalid create-login command'; end if;
  if v_username !~ '^[a-z0-9][a-z0-9._-]{1,30}$' then
    raise exception using errcode='22023', message='Invalid login username'; end if;

  v_intent := jsonb_build_object('op','create_login','actor',p_actor,'subject',v_subject,
    'username',v_username,'displayName',v_display,'roleId',p_role,'accessScopeId',p_scope);
  v_replay := staff_private.begin_command(p_tenant,p_key,v_intent);
  if v_replay is not null then return v_replay; end if;

  -- Validate role + scope and the anti-escalation subset BEFORE creating any identity rows, so an
  -- unauthorized/invalid request never leaves a dangling identity behind.
  select * into v_r from public.roles where tenant_id=p_tenant and id=p_role;
  if not found then raise exception using errcode='ST404',message='Role not found'; end if;
  if v_r.status<>'active' then raise exception using errcode='ST409',message='Role is archived'; end if;
  select * into v_s from public.access_scopes where tenant_id=p_tenant and id=p_scope;
  if not found then raise exception using errcode='ST404',message='Access scope not found'; end if;
  if v_s.status<>'active' then raise exception using errcode='ST409',message='Access scope is archived'; end if;
  perform staff_private.assert_may_grant_role(p_tenant,p_actor,p_role);
  v_caller := staff_private.tenant_permission_keys(p_tenant,p_actor);
  select coalesce(array_agg(p.key),'{}') into v_missing
   from public.role_permissions rp join public.permissions p on p.id=rp.permission_id and p.status='active'
   where rp.tenant_id=p_tenant and rp.role_id=p_role and not (p.key=any(v_caller));
  if array_length(v_missing,1) is not null then
    raise exception using errcode='ST403',message='Assignment would grant permissions the caller does not hold'; end if;

  -- Reuse an existing live clerk binding for this subject (idempotent partial retry); refuse an unlinked
  -- binding rather than silently rebind; otherwise create the email-less identity + binding.
  select user_identity_id into v_identity from public.user_identity_provider_bindings
   where provider='clerk' and provider_subject=v_subject and unlinked_at is null;
  if v_identity is null then
    if exists(select 1 from public.user_identity_provider_bindings
        where provider='clerk' and provider_subject=v_subject) then
      raise exception using errcode='ST409',message='Provider subject already bound'; end if;
    insert into public.user_identities(status,display_name,login_username)
      values('active',v_display,v_username) returning id into v_identity;
    insert into public.user_identity_provider_bindings(user_identity_id,provider,provider_subject)
      values(v_identity,'clerk',v_subject);
  elsif (select status from public.user_identities where id=v_identity) <> 'active' then
    raise exception using errcode='ST423',message='Identity is not active';
  end if;

  -- Active membership for (tenant, identity): reuse an active one, refuse silent reactivation, else create.
  select id,status into v_membership,v_m_status from public.memberships
   where tenant_id=p_tenant and user_identity_id=v_identity;
  if v_membership is not null then
    if v_m_status<>'active' then raise exception using errcode='ST409',message='Membership is not active'; end if;
  else
    insert into public.memberships(tenant_id,user_identity_id,status,activated_at)
      values(p_tenant,v_identity,'active',now()) returning id into v_membership;
  end if;

  -- Initial assignment; the current-unique index makes a duplicate role+scope a no-op on retry.
  if not exists(select 1 from public.membership_role_assignments
      where tenant_id=p_tenant and membership_id=v_membership and role_id=p_role
        and access_scope_id=p_scope and unassigned_at is null) then
    insert into public.membership_role_assignments(tenant_id,membership_id,role_id,access_scope_id)
      values(p_tenant,v_membership,p_role,p_scope);
  end if;

  v_response := staff_private.staff_detail_json(p_tenant,v_membership);
  return staff_private.finish_command(p_tenant,p_key,v_intent,v_response);
end $function$;

CREATE OR REPLACE FUNCTION staff_private.create_pos_login(p_tenant uuid, p_actor uuid, p_key text, p_subject text, p_username text, p_display_name text, p_role uuid, p_scope uuid, p_pos_role text, p_pos_permissions text[], p_salt text, p_hash text, p_n integer, p_r integer, p_p integer, p_key_length integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_intent jsonb; v_replay jsonb;
  v_subject text := btrim(coalesce(p_subject,''));
  v_username text := lower(btrim(coalesce(p_username,'')));
  v_display text := btrim(coalesce(p_display_name,''));
  v_pos_role text := btrim(coalesce(p_pos_role,''));
  v_identity uuid; v_membership uuid; v_m_status text;
  v_r public.roles; v_s public.access_scopes;
  v_caller text[]; v_missing text[]; v_response jsonb;
begin
  if p_tenant is null or p_actor is null or p_role is null or p_scope is null
    or v_subject='' or v_display='' or v_username='' or p_salt is null or p_hash is null then
    raise exception using errcode='22023', message='Invalid create-pos-login command'; end if;
  if v_username !~ '^[a-z0-9][a-z0-9._-]{1,30}$' then
    raise exception using errcode='22023', message='Invalid login username'; end if;
  if v_pos_role not in ('admin','cashier') then
    raise exception using errcode='22023', message='Invalid POS role'; end if;

  v_intent := jsonb_build_object('op','create_pos_login','actor',p_actor,'subject',v_subject,
    'username',v_username,'displayName',v_display,'roleId',p_role,'accessScopeId',p_scope,'posRole',v_pos_role);
  v_replay := staff_private.begin_command(p_tenant,p_key,v_intent);
  if v_replay is not null then return v_replay; end if;

  -- Validate role + scope and the anti-escalation subset BEFORE creating any identity rows.
  select * into v_r from public.roles where tenant_id=p_tenant and id=p_role;
  if not found then raise exception using errcode='ST404',message='Role not found'; end if;
  if v_r.status<>'active' then raise exception using errcode='ST409',message='Role is archived'; end if;
  select * into v_s from public.access_scopes where tenant_id=p_tenant and id=p_scope;
  if not found then raise exception using errcode='ST404',message='Access scope not found'; end if;
  if v_s.status<>'active' then raise exception using errcode='ST409',message='Access scope is archived'; end if;
  perform staff_private.assert_may_grant_role(p_tenant,p_actor,p_role);
  v_caller := staff_private.tenant_permission_keys(p_tenant,p_actor);
  select coalesce(array_agg(p.key),'{}') into v_missing
   from public.role_permissions rp join public.permissions p on p.id=rp.permission_id and p.status='active'
   where rp.tenant_id=p_tenant and rp.role_id=p_role and not (p.key=any(v_caller));
  if array_length(v_missing,1) is not null then
    raise exception using errcode='ST403',message='Assignment would grant permissions the caller does not hold'; end if;

  -- Reuse an existing live pos_pin binding for this subject (idempotent partial retry); refuse an unlinked
  -- binding rather than silently rebind; otherwise create the email-less identity + binding.
  select user_identity_id into v_identity from public.user_identity_provider_bindings
   where provider='pos_pin' and provider_subject=v_subject and unlinked_at is null;
  if v_identity is null then
    if exists(select 1 from public.user_identity_provider_bindings
        where provider='pos_pin' and provider_subject=v_subject) then
      raise exception using errcode='ST409',message='Provider subject already bound'; end if;
    insert into public.user_identities(status,display_name,login_username)
      values('active',v_display,v_username) returning id into v_identity;
    insert into public.user_identity_provider_bindings(user_identity_id,provider,provider_subject)
      values(v_identity,'pos_pin',v_subject);
  elsif (select status from public.user_identities where id=v_identity) <> 'active' then
    raise exception using errcode='ST423',message='Identity is not active';
  end if;

  -- Active membership for (tenant, identity): reuse an active one, refuse silent reactivation, else create.
  select id,status into v_membership,v_m_status from public.memberships
   where tenant_id=p_tenant and user_identity_id=v_identity;
  if v_membership is not null then
    if v_m_status<>'active' then raise exception using errcode='ST409',message='Membership is not active'; end if;
  else
    insert into public.memberships(tenant_id,user_identity_id,status,activated_at)
      values(p_tenant,v_identity,'active',now()) returning id into v_membership;
  end if;

  -- Initial assignment; the current-unique index makes a duplicate role+scope a no-op on retry.
  if not exists(select 1 from public.membership_role_assignments
      where tenant_id=p_tenant and membership_id=v_membership and role_id=p_role
        and access_scope_id=p_scope and unassigned_at is null) then
    insert into public.membership_role_assignments(tenant_id,membership_id,role_id,access_scope_id)
      values(p_tenant,v_membership,p_role,p_scope);
  end if;

  -- Online verifier + POS UI access. Upsert so a partial retry overwrites rather than duplicating.
  insert into public.staff_pos_pin_credentials(
    tenant_id,membership_id,salt_base64,hash_base64,scrypt_n,scrypt_r,scrypt_p,key_length,
    pos_role,pos_permissions,set_by_membership_id)
  values(p_tenant,v_membership,p_salt,p_hash,p_n,p_r,p_p,p_key_length,
    v_pos_role,coalesce(p_pos_permissions,'{}'),p_actor)
  on conflict (tenant_id,membership_id) do update set
    salt_base64=excluded.salt_base64,hash_base64=excluded.hash_base64,scrypt_n=excluded.scrypt_n,
    scrypt_r=excluded.scrypt_r,scrypt_p=excluded.scrypt_p,key_length=excluded.key_length,
    pos_role=excluded.pos_role,pos_permissions=excluded.pos_permissions,
    set_by_membership_id=excluded.set_by_membership_id,updated_at=now();

  v_response := staff_private.staff_detail_json(p_tenant,v_membership);
  return staff_private.finish_command(p_tenant,p_key,v_intent,v_response);
end $function$;

CREATE OR REPLACE FUNCTION staff_private.list_assignable_roles(p_tenant uuid, p_actor uuid, p_after text, p_limit integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_caller text[];
begin
 if p_tenant is null or p_actor is null or p_limit is null or p_limit not between 1 and 101
   or (p_after is not null and length(p_after)>400) then
   raise exception using errcode='22023',message='Invalid assignable role query'; end if;
 v_caller:=staff_private.tenant_permission_keys(p_tenant,p_actor);
 return (select coalesce(jsonb_agg(jsonb_build_object(
    'roleId',r.id,'roleName',r.name,'description',r.description,'isProtected',r.is_protected,
    'cursorKey',r.normalized_name,
    'permissionKeys',(select coalesce(jsonb_agg(p.key order by p.key),'[]'::jsonb)
      from public.role_permissions rp
      join public.permissions p on p.id=rp.permission_id and p.status='active'
      where rp.tenant_id=p_tenant and rp.role_id=r.id)
  ) order by r.normalized_name),'[]'::jsonb)
 from (select ro.id,ro.name,ro.normalized_name,ro.description,ro.is_protected
   from public.roles ro
   where ro.tenant_id=p_tenant and ro.status='active'
     and (p_after is null or ro.normalized_name>p_after)
     and (not (ro.is_protected and ro.normalized_name='owner') or staff_private.holds_owner_role(p_tenant,p_actor))
     and not exists(select 1 from public.role_permissions rp
       join public.permissions p on p.id=rp.permission_id and p.status='active'
       where rp.tenant_id=p_tenant and rp.role_id=ro.id and not (p.key=any(v_caller)))
   order by ro.normalized_name limit p_limit) r);
end $function$;

CREATE OR REPLACE FUNCTION staff_private.set_staff_status(p_tenant uuid, p_actor uuid, p_key text, p_membership uuid, p_status text, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_intent jsonb; v_replay jsonb; v_row public.memberships; v_response jsonb;
begin
 if p_tenant is null or p_actor is null or p_membership is null
   or p_status not in ('active','suspended','deactivated')
   or (p_reason is not null and length(btrim(p_reason)) not between 1 and 500) then
   raise exception using errcode='22023',message='Invalid status command'; end if;
 v_intent:=jsonb_build_object('op','status','actor',p_actor,'membershipId',p_membership,'status',p_status,'reason',p_reason);
 v_replay:=staff_private.begin_command(p_tenant,p_key,v_intent);
 if v_replay is not null then return v_replay; end if;
 select * into v_row from public.memberships where tenant_id=p_tenant and id=p_membership for update;
 if not found then raise exception using errcode='ST404',message='Membership not found'; end if;
 if v_row.status='deactivated' then raise exception using errcode='ST409',message='Membership is revoked'; end if;
 if v_row.status=p_status then raise exception using errcode='ST409',message='Membership already in status'; end if;
 if p_status in ('suspended','deactivated') and staff_private.holds_owner_role(p_tenant,p_membership) then
   if not staff_private.holds_owner_role(p_tenant,p_actor) then
     raise exception using errcode='ST416',message='Only an owner can suspend or deactivate an owner'; end if;
   -- Two owners acting on each other at once must not both succeed.
   perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('last_owner:'||p_tenant::text,0));
   if not exists(select 1 from public.memberships m where m.tenant_id=p_tenant and m.id<>p_membership
      and m.status='active' and staff_private.holds_owner_role(p_tenant,m.id)) then
     raise exception using errcode='ST417',message='Operation would remove the last owner'; end if;
 end if;
 update public.memberships set
   status=p_status,
   activated_at=case when p_status='active' then coalesce(activated_at,now()) else activated_at end,
   suspended_at=case when p_status='suspended' then now() else null end,
   deactivated_at=case when p_status='deactivated' then now() else null end,
   deactivation_reason=case when p_status='deactivated' then p_reason else null end,
   updated_at=clock_timestamp()
  where tenant_id=p_tenant and id=p_membership;
 if p_status in ('suspended','deactivated') and staff_private.staff_admin_count(p_tenant)=0 then
   raise exception using errcode='ST412',message='Operation would remove the last staff administrator'; end if;
 v_response:=staff_private.staff_detail_json(p_tenant,p_membership);
 return staff_private.finish_command(p_tenant,p_key,v_intent,v_response);
end $function$;
