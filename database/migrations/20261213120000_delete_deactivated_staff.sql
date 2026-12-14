-- Delete a deactivated staff member (SDK 0.74, DELETE /api/v1/staff/{membershipId}).
--
-- Only a DEACTIVATED member can be deleted, and never by themself. The person disappears from the team
-- list, from POS sign-in and from future payroll:
--   * A member with no history (no sales, payments, shifts, stock moves, attendance, ...) is erased:
--     role assignments, salary, PIN/override/app-password credentials, sessions, the membership row and,
--     when nothing else uses it, the sign-in identity.
--   * A member with history keeps the membership row so old receipts, reports and logs still name them.
--     Their sign-ins and salary are removed, their username is freed, and `removed_at` hides them from
--     the staff list. Attendance, adjustments and payments they made stay as history.
-- Reactivation: a deactivated member can be set back to active (sign-ins were kept, so they work again).
-- Deleted members cannot come back.
-- The response says which happened: {"membershipId": ..., "outcome": "deleted" | "removed"}.

alter table public.memberships add column removed_at timestamptz;

grant create on schema staff_private to staff_writer;

create function staff_private.delete_staff(
  p_tenant uuid, p_actor uuid, p_key text, p_membership uuid
) returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_intent jsonb;
  v_replay jsonb;
  v_row public.memberships;
  v_outcome text := 'deleted';
  v_response jsonb;
begin
  if p_tenant is null or p_actor is null or p_membership is null then
    raise exception using errcode = '22023', message = 'Invalid delete command';
  end if;
  v_intent := pg_catalog.jsonb_build_object('op', 'delete', 'actor', p_actor, 'membershipId', p_membership);
  v_replay := staff_private.begin_command(p_tenant, p_key, v_intent);
  if v_replay is not null then return v_replay; end if;

  select * into v_row from public.memberships
   where tenant_id = p_tenant and id = p_membership and removed_at is null
   for update;
  if not found then raise exception using errcode = 'ST404', message = 'Membership not found'; end if;
  if p_membership = p_actor then
    raise exception using errcode = 'ST409', message = 'You cannot delete yourself';
  end if;
  if v_row.status <> 'deactivated' then
    raise exception using errcode = 'ST418', message = 'Only a deactivated member can be deleted';
  end if;

  -- Sign-ins and salary go either way.
  delete from public.staff_pos_pin_credentials where tenant_id = p_tenant and membership_id = p_membership;
  delete from public.staff_offline_pin_credentials where tenant_id = p_tenant and membership_id = p_membership;
  delete from public.staff_pos_override_credentials where tenant_id = p_tenant and membership_id = p_membership;
  delete from staff_private.account_sessions where tenant_id = p_tenant and membership_id = p_membership;
  delete from staff_private.account_passwords where tenant_id = p_tenant and membership_id = p_membership;
  delete from public.employee_compensation where tenant_id = p_tenant and membership_id = p_membership;

  begin
    delete from public.membership_role_assignments where tenant_id = p_tenant and membership_id = p_membership;
    delete from public.memberships where tenant_id = p_tenant and id = p_membership;
  exception when foreign_key_violation then
    -- History points at this member: keep the row, hide it.
    v_outcome := 'removed';
  end;

  if v_outcome = 'removed' then
    update public.membership_role_assignments set unassigned_at = pg_catalog.now()
     where tenant_id = p_tenant and membership_id = p_membership and unassigned_at is null;
    update public.memberships set removed_at = pg_catalog.now(), updated_at = pg_catalog.clock_timestamp()
     where tenant_id = p_tenant and id = p_membership;
    -- Free the username for someone new, unless the identity is used by another business.
    update public.user_identities ui set login_username = null, updated_at = pg_catalog.now()
     where ui.id = v_row.user_identity_id
       and not exists (select 1 from public.memberships m
                        where m.user_identity_id = ui.id and m.id <> p_membership);
  else
    begin
      delete from public.user_identities ui
       where ui.id = v_row.user_identity_id
         and not exists (select 1 from public.memberships m where m.user_identity_id = ui.id);
    exception when foreign_key_violation then
      update public.user_identities set login_username = null, updated_at = pg_catalog.now()
       where id = v_row.user_identity_id;
    end;
  end if;

  v_response := pg_catalog.jsonb_build_object('membershipId', p_membership, 'outcome', v_outcome);
  return staff_private.finish_command(p_tenant, p_key, v_intent, v_response);
end
$function$;

-- Removed members leave the team list. (POS sign-in lists only members with a PIN credential, which
-- delete_staff removes, so list_pos_logins needs no change.)
create or replace function staff_private.list_staff(
  p_tenant uuid, p_search text, p_status text, p_role uuid, p_after uuid, p_limit integer
) returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
begin
 if p_limit is null or p_limit not between 1 and 101
   or (p_status is not null and p_status not in ('invited','active','suspended','deactivated'))
   or length(p_search)>200 then raise exception using errcode='22023',message='Invalid staff query'; end if;
 return (select coalesce(jsonb_agg(jsonb_build_object(
    'membershipId',s.id,'identityId',s.user_identity_id,'tenantId',s.tenant_id,
    'displayName',s.display_name,'email',s.primary_email,'status',s.status,
    'createdAt',s.created_at,'updatedAt',s.updated_at,
    'roles',(select coalesce(jsonb_agg(distinct jsonb_build_object('roleId',r.id,'roleName',r.name,'isProtected',r.is_protected)),'[]'::jsonb)
      from public.membership_role_assignments a
      join public.roles r on r.tenant_id=a.tenant_id and r.id=a.role_id
      where a.tenant_id=p_tenant and a.membership_id=s.id and a.unassigned_at is null)
  ) order by s.id),'[]'::jsonb) from (
   select m.*,ui.display_name,ui.primary_email from public.memberships m
   join public.user_identities ui on ui.id=m.user_identity_id
   where m.tenant_id=p_tenant and m.removed_at is null and (p_status is null or m.status=p_status)
     and (p_after is null or m.id>p_after)
     and (p_search is null or position(lower(p_search) in lower(coalesce(ui.display_name,'')))>0
        or position(lower(p_search) in lower(coalesce(ui.primary_email,'')))>0)
     and (p_role is null or exists(select 1 from public.membership_role_assignments a
        where a.tenant_id=p_tenant and a.membership_id=m.id and a.role_id=p_role and a.unassigned_at is null))
   order by m.id limit p_limit) s);
end $function$;

-- Deactivated -> active is allowed again; removed (deleted) members are invisible here.
create or replace function staff_private.set_staff_status(p_tenant uuid, p_actor uuid, p_key text, p_membership uuid, p_status text, p_reason text)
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
 select * into v_row from public.memberships where tenant_id=p_tenant and id=p_membership and removed_at is null for update;
 if not found then raise exception using errcode='ST404',message='Membership not found'; end if;
 -- Since 20261213120000 a deactivated member can be reactivated (back to active only); a deleted one cannot.
 if v_row.status='deactivated' and p_status<>'active' then raise exception using errcode='ST409',message='Membership is revoked'; end if;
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

revoke create on schema staff_private from staff_writer;
-- delete_staff stays owned by the migration role on purpose: staff_writer has no DELETE grants, and this is
-- the one staff operation that erases rows.
revoke all on function staff_private.delete_staff(uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function staff_private.delete_staff(uuid, uuid, text, uuid) to service_role;
