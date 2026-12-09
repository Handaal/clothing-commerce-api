-- The other half of 20261203120000: assigning or removing roles directly (Admin Mobile's Staff screen) now
-- also changes the screens the POS shows, in the same transaction.
--
--   * Assigning a role that can manage staff makes the person's POS account a manager.
--   * Removing their last such role makes it a cashier. Other roles never touch pos_role.
--   * pos_permissions (the extra sections a cashier may open) are kept as they are.
--   * The existing guard refuses to lose the last active POS administrator (ST414 -> LAST_POS_ADMIN).
--   * Not a trigger on the assignments: update_pos_login swaps them in steps and sets pos_role itself.
--
-- Both functions are otherwise unchanged from 20260922180000 (owner and grants are preserved).

create or replace function staff_private.assign_role(p_tenant uuid,p_actor uuid,p_key text,p_membership uuid,p_role uuid,p_scope uuid,p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $f$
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
end $f$;

create or replace function staff_private.unassign_role(p_tenant uuid,p_actor uuid,p_key text,p_membership uuid,p_assignment uuid,p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $f$
declare v_intent jsonb; v_replay jsonb; v_a public.membership_role_assignments; v_response jsonb;
begin
 if p_tenant is null or p_actor is null or p_membership is null or p_assignment is null
   or (p_reason is not null and length(btrim(p_reason)) not between 1 and 500) then
   raise exception using errcode='22023',message='Invalid unassignment command'; end if;
 v_intent:=jsonb_build_object('op','unassign','actor',p_actor,'membershipId',p_membership,'assignmentId',p_assignment,'reason',p_reason);
 v_replay:=staff_private.begin_command(p_tenant,p_key,v_intent);
 if v_replay is not null then return v_replay; end if;
 -- Lock the owning membership so admin-count races serialize.
 perform 1 from public.memberships where tenant_id=p_tenant and id=p_membership for update;
 select * into v_a from public.membership_role_assignments
  where tenant_id=p_tenant and id=p_assignment and membership_id=p_membership;
 if not found then raise exception using errcode='ST404',message='Assignment not found'; end if;
 if v_a.unassigned_at is null then
   update public.membership_role_assignments set unassigned_at=now(),unassignment_reason=p_reason
    where tenant_id=p_tenant and id=p_assignment;
   if staff_private.staff_admin_count(p_tenant)=0 then
     raise exception using errcode='ST412',message='Operation would remove the last staff administrator'; end if;
   if exists(select 1 from public.role_permissions rp join public.permissions p on p.id=rp.permission_id
      and p.status='active' and p.key='staff.manage' where rp.tenant_id=p_tenant and rp.role_id=v_a.role_id)
     and not exists(select 1 from public.membership_role_assignments a
      join public.roles r on r.tenant_id=a.tenant_id and r.id=a.role_id and r.status='active'
      join public.role_permissions rp on rp.tenant_id=a.tenant_id and rp.role_id=a.role_id
      join public.permissions p on p.id=rp.permission_id and p.status='active' and p.key='staff.manage'
      where a.tenant_id=p_tenant and a.membership_id=p_membership and a.unassigned_at is null) then
     update public.staff_pos_pin_credentials set pos_role='cashier',set_by_membership_id=p_actor,updated_at=now()
      where tenant_id=p_tenant and membership_id=p_membership and pos_role<>'cashier';
   end if;
 end if;
 v_response:=staff_private.staff_detail_json(p_tenant,p_membership);
 return staff_private.finish_command(p_tenant,p_key,v_intent,v_response);
end $f$;
