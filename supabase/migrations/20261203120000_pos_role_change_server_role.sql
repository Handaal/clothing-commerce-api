-- ADR-045 follow-up: changing a POS account between cashier and manager now changes its server role too.
-- Before this, update_pos_login only changed the screens the POS shows, so a demoted manager kept manager rights
-- and a promoted cashier got none. The swap is in the same transaction: both change or neither does.
--
--   * Only a real change of pos_role touches role assignments; renaming or section edits never do.
--   * Demotion replaces every assignment that can manage staff; promotion replaces the selling one(s).
--     The access scope is kept, other extra roles are kept, and history is preserved (unassigned, not deleted).
--   * The new role is the smallest active one that can sell, with staff.manage only for a manager (the same
--     rule the POS and Admin Mobile use for new accounts), never Owner, and never beyond the caller's own rights.
--   * The business owner cannot be demoted here (ST403). The last staff administrator cannot be lost (ST412).
--   * ST415: the business has no suitable role, or the person has no selling role to promote from.

create or replace function staff_private.update_pos_login(
  p_tenant uuid, p_actor uuid, p_key text, p_membership uuid,
  p_display_name text, p_pos_role text, p_pos_permissions text[]
) returns jsonb language plpgsql security definer set search_path='' as $f$
declare
  v_intent jsonb; v_replay jsonb; v_pos_role text := btrim(coalesce(p_pos_role,'')); v_response jsonb;
  v_old_role text; v_caller text[]; v_new_role uuid; v_replaced uuid[]; v_scopes uuid[];
  v_manage boolean;
  v_selling constant text[] := array['orders.create','orders.fulfill','orders.read','payments.capture','inventory.issue'];
begin
  if p_tenant is null or p_actor is null or p_membership is null then
    raise exception using errcode='22023', message='Invalid update-pos-login command'; end if;
  if v_pos_role not in ('admin','cashier') then
    raise exception using errcode='22023', message='Invalid POS role'; end if;
  v_manage := v_pos_role = 'admin';

  v_intent := jsonb_build_object('op','update_pos_login','actor',p_actor,'membership',p_membership,
    'posRole',v_pos_role);
  v_replay := staff_private.begin_command(p_tenant,p_key,v_intent);
  if v_replay is not null then return v_replay; end if;

  -- Serialize with assign_role/unassign_role, which lock the same row.
  perform 1 from public.memberships where tenant_id=p_tenant and id=p_membership for update;
  select pos_role into v_old_role from public.staff_pos_pin_credentials
    where tenant_id=p_tenant and membership_id=p_membership;
  if not found then
    raise exception using errcode='ST404', message='POS login not found'; end if;
  perform staff_private.assert_covers_target(p_tenant,p_actor,p_membership);
  v_caller := staff_private.tenant_permission_keys(p_tenant,p_actor);

  update public.staff_pos_pin_credentials
    set pos_role=v_pos_role, pos_permissions=coalesce(p_pos_permissions,'{}'),
        set_by_membership_id=p_actor, updated_at=now()
    where tenant_id=p_tenant and membership_id=p_membership;

  if v_old_role <> v_pos_role then
    if not v_manage and exists(
        select 1 from public.membership_role_assignments a
        join public.roles r on r.tenant_id=a.tenant_id and r.id=a.role_id
        where a.tenant_id=p_tenant and a.membership_id=p_membership and a.unassigned_at is null
          and r.is_protected and r.normalized_name='owner') then
      raise exception using errcode='ST403', message='The business owner cannot be made a cashier'; end if;

    with held as (
      select a.id, a.access_scope_id, coalesce(array_agg(p.key) filter (where p.key is not null),'{}') as keys
        from public.membership_role_assignments a
        left join public.role_permissions rp on rp.tenant_id=a.tenant_id and rp.role_id=a.role_id
        left join public.permissions p on p.id=rp.permission_id and p.status='active'
        where a.tenant_id=p_tenant and a.membership_id=p_membership and a.unassigned_at is null
        group by a.id, a.access_scope_id)
    select array_agg(id), array_agg(distinct access_scope_id) into v_replaced, v_scopes
      from held
      where case when v_manage
        then v_selling <@ keys and not exists(select 1 from held h where 'staff.manage'=any(h.keys))
        else 'staff.manage'=any(keys) end;

    if v_replaced is not null then
      select q.id into v_new_role from (
        select r.id, r.name, array_agg(p.key) as keys
          from public.roles r
          join public.role_permissions rp on rp.tenant_id=r.tenant_id and rp.role_id=r.id
          join public.permissions p on p.id=rp.permission_id and p.status='active'
          where r.tenant_id=p_tenant and r.status='active'
            and not (r.is_protected and r.normalized_name='owner')
          group by r.id, r.name) q
        where v_selling <@ q.keys and q.keys <@ v_caller and ('staff.manage'=any(q.keys)) = v_manage
        order by cardinality(q.keys), q.name, q.id limit 1;
      if v_new_role is null then
        raise exception using errcode='ST415', message='No suitable role for this change'; end if;

      update public.membership_role_assignments
        set unassigned_at=now(), unassignment_reason='POS role changed'
        where tenant_id=p_tenant and id=any(v_replaced);
      insert into public.membership_role_assignments(tenant_id,membership_id,role_id,access_scope_id,assignment_reason)
        select p_tenant,p_membership,v_new_role,s,'POS role changed' from unnest(v_scopes) s
        on conflict do nothing;
      if not v_manage and staff_private.staff_admin_count(p_tenant)=0 then
        raise exception using errcode='ST412', message='Operation would remove the last staff administrator'; end if;
    elsif v_manage and not exists(
        select 1 from public.membership_role_assignments a
        join public.role_permissions rp on rp.tenant_id=a.tenant_id and rp.role_id=a.role_id
        join public.permissions p on p.id=rp.permission_id and p.status='active' and p.key='staff.manage'
        where a.tenant_id=p_tenant and a.membership_id=p_membership and a.unassigned_at is null) then
      raise exception using errcode='ST415', message='No selling role to promote from'; end if;
  end if;

  if p_display_name is not null and btrim(p_display_name) <> '' then
    update public.user_identities ui set display_name=btrim(p_display_name)
      from public.memberships m
      where m.tenant_id=p_tenant and m.id=p_membership and ui.id=m.user_identity_id;
  end if;

  v_response := staff_private.staff_detail_json(p_tenant,p_membership);
  return staff_private.finish_command(p_tenant,p_key,v_intent,v_response);
end $f$;
