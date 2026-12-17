-- Staff advances from the drawer, "سلفة" (owner request 2026-12-17, SDK 0.86). On the till, Cash in/out has
-- a "Staff advance" choice: pick any active staff member (with or without a sign-in), enter the amount, and
-- the cash leaves the drawer like any cash out. The same step adds a payroll DEDUCTION for that person,
-- dated the shop's calendar day of the withdrawal, so it comes off that pay period only (payroll already
-- sums deductions by effective_date). One database step: never cash out without the deduction, or the
-- other way round. Undoing it on the till (cash back in for the same person and amount, same shift) removes
-- that deduction again.
--
-- 1. pos_cash_movements.advance_membership_id: who got the advance (null for every other move).
-- 2. employee_adjustments.cash_movement_id: the drawer move behind a deduction (null for manual ones).
-- 3. record_movement gains p_advance_for (replaces the 20261217120000 definition, same rules otherwise).
-- 4. advance_staff: the till's list of people who can get an advance (names only), authorized like the
--    drawer itself, so a cashier without the Staff permission can still choose someone.

alter table public.pos_cash_movements add column advance_membership_id uuid;
alter table public.pos_cash_movements add constraint pos_cash_movements_advance_fk
  foreign key (tenant_id, advance_membership_id) references public.memberships (tenant_id, id)
  on delete restrict;
comment on column public.pos_cash_movements.advance_membership_id is
  'Staff advance (سلفة): the staff member the cash went to; their pay that period has a matching deduction.';

alter table public.employee_adjustments add column cash_movement_id uuid;
alter table public.employee_adjustments add constraint employee_adjustments_cash_movement_fk
  foreign key (cash_movement_id) references public.pos_cash_movements (id) on delete restrict;
create unique index employee_adjustments_cash_movement_idx
  on public.employee_adjustments (cash_movement_id) where cash_movement_id is not null;
comment on column public.employee_adjustments.cash_movement_id is
  'A deduction made by a staff advance from the till drawer (pos_cash_movements.id); null when entered by hand.';

-- The drawer writes only its own advance deductions.
grant select, insert, delete on table public.employee_adjustments to cash_drawer_writer;
create policy cash_drawer_writer_advances on public.employee_adjustments for all to cash_drawer_writer
  using (cash_movement_id is not null) with check (cash_movement_id is not null);

drop function cash_drawer_private.record_movement(uuid, uuid, uuid, uuid, uuid, uuid, text, bigint, text, timestamptz);
create function cash_drawer_private.record_movement(
  p_tenant uuid, p_id uuid, p_shift uuid, p_register uuid, p_actor uuid, p_operator uuid, p_kind text,
  p_amount bigint, p_reason text, p_at timestamptz, p_advance_for uuid default null
) returns jsonb language plpgsql security definer set search_path = '' as $f$
declare
  s public.pos_cash_shifts; old public.pos_cash_movements; v_reason text := btrim(coalesce(p_reason, ''));
  v_returned uuid;
begin
  if p_tenant is null or p_id is null or p_shift is null or p_register is null or p_actor is null
    or p_operator is null or p_kind is null or p_amount is null or p_at is null then
    raise exception using errcode = 'CS422', message = 'cash movement fields are required';
  end if;
  if p_kind not in ('in', 'out') then
    raise exception using errcode = 'CS422', message = 'cash movement must be in or out';
  end if;
  if p_amount < 1 or p_amount > 9007199254740991 then
    raise exception using errcode = 'CS422', message = 'cash movement amount must be positive';
  end if;
  if length(v_reason) not between 1 and 200 then
    raise exception using errcode = 'CS422', message = 'cash movement needs a reason';
  end if;
  if p_at > now() + interval '10 minutes' then
    raise exception using errcode = 'CS422', message = 'cash movement time is in the future';
  end if;
  if not exists (select 1 from public.memberships where tenant_id = p_tenant and id = p_operator) then
    raise exception using errcode = 'CS422', message = 'unknown staff member';
  end if;
  select * into s from public.pos_cash_shifts where tenant_id = p_tenant and id = p_shift;
  if not found then raise exception using errcode = 'CS404', message = 'cash shift not found'; end if;
  perform pg_advisory_xact_lock(
    hashtextextended('cash-shift:' || p_tenant::text || ':' || s.opened_by_membership_id::text, 0));

  select * into old from public.pos_cash_movements where tenant_id = p_tenant and id = p_id;
  if found then
    if old.shift_id <> p_shift or old.kind <> p_kind or old.amount_minor <> p_amount
      or old.reason <> v_reason or old.occurred_at <> p_at
      or old.advance_membership_id is distinct from p_advance_for then
      raise exception using errcode = 'CS409', message = 'this cash movement was already recorded differently';
    end if;
    return cash_drawer_private.shift_json(p_tenant, p_shift);
  end if;
  if exists (select 1 from public.pos_cash_movements where id = p_id) then
    raise exception using errcode = 'CS409', message = 'cash movement id already used';
  end if;
  if p_at < s.opened_at or (s.closed_at is not null and p_at > s.closed_at) then
    raise exception using errcode = 'CS409', message = 'the cash movement is outside its shift';
  end if;
  if p_kind = 'out' and p_at > now() - interval '5 minutes'
    and p_amount > (cash_drawer_private.shift_json(p_tenant, p_shift) ->> 'expectedCashMinor')::bigint then
    raise exception using errcode = 'CS410', message = 'the drawer does not hold that much cash';
  end if;

  if p_advance_for is not null then
    if p_kind = 'out' and not exists (
      select 1 from public.memberships m
      where m.tenant_id = p_tenant and m.id = p_advance_for and m.status = 'active' and m.removed_at is null
    ) then
      raise exception using errcode = 'CS422', message = 'an advance needs an active staff member';
    end if;
    if p_kind = 'in' then
      -- The advance is handed back: the latest one of this amount for this person on this shift.
      select a.id into v_returned
      from public.employee_adjustments a
      join public.pos_cash_movements m on m.id = a.cash_movement_id
      where a.tenant_id = p_tenant and a.membership_id = p_advance_for and a.amount_minor = p_amount
        and m.shift_id = p_shift and m.kind = 'out'
      order by m.occurred_at desc limit 1;
      if v_returned is null then
        raise exception using errcode = 'CS409', message = 'there is no advance of that amount to give back';
      end if;
    end if;
  end if;

  insert into public.pos_cash_movements (
    id, tenant_id, shift_id, register_id, kind, amount_minor, reason, occurred_at,
    operator_membership_id, recorded_by_membership_id, advance_membership_id
  ) values (p_id, p_tenant, p_shift, p_register, p_kind, p_amount, v_reason, p_at, p_operator, p_actor,
            p_advance_for);

  if p_advance_for is not null and p_kind = 'out' then
    insert into public.employee_adjustments
      (tenant_id, membership_id, type, amount_minor, reason, effective_date, created_by, cash_movement_id)
    select p_tenant, p_advance_for, 'deduction', p_amount, v_reason,
           (p_at at time zone t.default_timezone)::date, p_operator, p_id
    from public.tenants t where t.id = p_tenant;
  elsif v_returned is not null then
    delete from public.employee_adjustments where tenant_id = p_tenant and id = v_returned;
  end if;
  return cash_drawer_private.shift_json(p_tenant, p_shift);
end $f$;

-- Active staff (with or without a sign-in), names only, for the till's advance picker.
create function cash_drawer_private.advance_staff(p_tenant uuid)
returns jsonb language sql stable security definer set search_path = '' as $f$
  select coalesce(jsonb_agg(jsonb_build_object('membershipId', m.id, 'displayName', ui.display_name)
           order by lower(coalesce(ui.display_name, '')), m.id), '[]'::jsonb)
  from public.memberships m
  join public.user_identities ui on ui.id = m.user_identity_id
  where m.tenant_id = p_tenant and m.status = 'active' and m.removed_at is null
$f$;

grant create on schema cash_drawer_private to cash_drawer_writer;
alter function cash_drawer_private.record_movement(uuid, uuid, uuid, uuid, uuid, uuid, text, bigint, text, timestamptz, uuid)
  owner to cash_drawer_writer;
alter function cash_drawer_private.advance_staff(uuid) owner to cash_drawer_writer;
revoke create on schema cash_drawer_private from cash_drawer_writer;

do $block$
declare f text;
begin
  foreach f in array array[
    'cash_drawer_private.record_movement(uuid, uuid, uuid, uuid, uuid, uuid, text, bigint, text, timestamptz, uuid)',
    'cash_drawer_private.advance_staff(uuid)'
  ] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on function %s from anon', f);
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format('revoke all on function %s from authenticated', f);
    end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      execute format('grant execute on function %s to service_role', f);
    end if;
  end loop;
end;
$block$;
