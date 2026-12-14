-- Admin Mobile may now remove the built-in Manager and Cashier roles, so the server itself keeps the Owner role:
-- removing it is refused (ST403), whoever asks. Before this only the app hid the button.
-- Otherwise unchanged from 20261203130000 (owner and grants are preserved).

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
   if exists(select 1 from public.roles r where r.tenant_id=p_tenant and r.id=v_a.role_id
      and r.is_protected and r.normalized_name='owner') then
     raise exception using errcode='ST403',message='The Owner role cannot be removed'; end if;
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
