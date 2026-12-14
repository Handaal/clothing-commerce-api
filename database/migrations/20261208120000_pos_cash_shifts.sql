-- Cash drawer shifts (SDK 0.69): the cashier counts the cash in a till's drawer when the shift starts and
-- again when it ends; reports compare the count with the cash the drawer should hold and flag a
-- difference (over / short). Modelled on the Modar cafe POS shift close.
--
--   expected cash = opening count
--                 + cash taken on this till's sales placed during the shift (payments.amount_minor is
--                   the cash kept after change)
--                 + cash taken at this till for customer balances (customer_payments.register_id, or
--                   for a balance paid while the till was offline, offline_payment_ingestions.register_id)
--                 - cash handed back at this till for returns (returns.intent->>'registerId')
--   difference    = counted - expected   (> 0 over, < 0 short, null when the drawer was not counted)
--
-- A shift belongs to one till (register). Its id is made by the till, so a shift opened or closed
-- while the till is offline is recorded on the till first and sent here later with the till's own
-- times. Expected cash is worked out when read, so offline sales that arrive after the shift ended
-- still count. Opening a new shift while an older one on the same till was never closed here closes
-- the older one "without a count" so a lost till database never blocks the next shift.
--
-- Boundary: public.pos_cash_shifts is only written through cash_drawer_private functions owned by
-- cash_drawer_writer (nologin, nobypassrls); EXECUTE for service_role only. The API authorizes the
-- caller against the till's branch before calling them; the tenant always comes from that proof.

do $b$ begin
  if not exists(select 1 from pg_roles where rolname='cash_drawer_writer') then
    create role cash_drawer_writer nologin noinherit nobypassrls;
  end if;
  execute format('grant cash_drawer_writer to %I with set true',current_user);
end $b$;

create schema cash_drawer_private;
revoke all on schema cash_drawer_private from public, anon, authenticated;
grant usage on schema public, cash_drawer_private to cash_drawer_writer;

create table public.pos_cash_shifts (
  id uuid primary key,
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  branch_id uuid not null,
  register_id uuid not null,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  opened_at timestamptz not null,
  opened_by_membership_id uuid not null,
  opening_cash_minor bigint not null check (opening_cash_minor between 0 and 9007199254740991),
  opening_note text check (opening_note is null or length(btrim(opening_note)) between 1 and 500),
  closed_at timestamptz,
  closed_by_membership_id uuid,
  counted_cash_minor bigint check (counted_cash_minor between 0 and 9007199254740991),
  closing_note text check (closing_note is null or length(btrim(closing_note)) between 1 and 500),
  recorded_by_membership_id uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pos_cash_shifts_tenant_id_unique unique (tenant_id, id),
  constraint pos_cash_shifts_register_fk foreign key (tenant_id, branch_id, register_id)
    references public.registers (tenant_id, branch_id, id) on delete restrict,
  constraint pos_cash_shifts_opened_by_fk foreign key (tenant_id, opened_by_membership_id)
    references public.memberships (tenant_id, id) on delete restrict,
  constraint pos_cash_shifts_closed_by_fk foreign key (tenant_id, closed_by_membership_id)
    references public.memberships (tenant_id, id) on delete restrict,
  constraint pos_cash_shifts_recorded_by_fk foreign key (tenant_id, recorded_by_membership_id)
    references public.memberships (tenant_id, id) on delete restrict,
  constraint pos_cash_shifts_interval_valid check (closed_at is null or closed_at >= opened_at),
  constraint pos_cash_shifts_count_needs_close check (counted_cash_minor is null or closed_at is not null),
  constraint pos_cash_shifts_closer_needs_close check (closed_by_membership_id is null or closed_at is not null)
);

-- One open shift per till.
create unique index pos_cash_shifts_one_open
  on public.pos_cash_shifts (tenant_id, register_id) where closed_at is null;
create index pos_cash_shifts_by_time on public.pos_cash_shifts (tenant_id, opened_at desc);

comment on table public.pos_cash_shifts is
  'Till cash drawer shifts: opening and closing counts. Expected cash and the difference are derived on read.';

-- Cash taken at a till for a customer balance (SDK 0.69). Null for payments recorded elsewhere.
alter table public.customer_payments add column register_id uuid;
alter table public.customer_payments add constraint customer_payments_register_fk
  foreign key (tenant_id, register_id) references public.registers (tenant_id, id) on delete restrict;
create index customer_payments_by_register
  on public.customer_payments (tenant_id, register_id, paid_at) where register_id is not null;

-- record_customer_payment runs as customers_ar_writer and now checks the till exists.
grant select on public.registers to customers_ar_writer;
do $block$ begin
  if not exists (select 1 from pg_catalog.pg_policies where schemaname = 'public'
    and tablename = 'registers' and policyname = 'customers_ar_writer_register_read') then
    create policy customers_ar_writer_register_read on public.registers for select to customers_ar_writer using (true);
  end if;
end $block$;

-- Paydown, now also remembering the till it was taken at (`registerId` in the input). Same signature and
-- body as 20261128150000 otherwise, so the existing grants and the exact-replay fingerprint persist.
create or replace function customers_ar_private.record_customer_payment(
  p_tenant uuid, p_customer uuid, p_actor uuid, p_key text, p_input jsonb
) returns jsonb
language plpgsql security definer set search_path = '' as $f$
declare
  v_key text := lower(btrim(p_key));
  v_fingerprint text := md5(p_input::text || E'\n' || p_customer::text || E'\n' || p_actor::text);
  v_replay jsonb;
  v_customer uuid;
  v_amount bigint;
  v_outstanding bigint;
  v_currency text;
  v_paid_at timestamptz;
  v_notes text;
  v_method text;
  v_register uuid;
  v_row public.customer_payments;
  v_response jsonb;
begin
  if p_tenant is null or p_customer is null or p_actor is null or p_input is null
    or jsonb_typeof(p_input) <> 'object' or v_key is null or length(v_key) not between 1 and 200
    or not (p_input ? 'amountMinor') then
    raise exception using errcode = 'CA422', message = 'Invalid customer payment';
  end if;
  perform pg_advisory_xact_lock(
    hashtextextended('customer-ar:' || p_tenant::text || ':payment:' || v_key, 0));
  v_replay := customers_ar_private.ar_command_replay(p_tenant, 'payment', v_key, v_fingerprint);
  if v_replay is not null then return v_replay; end if;

  if not exists (select 1 from public.customers where tenant_id = p_tenant and id = p_customer) then
    raise exception using errcode = 'CA404', message = 'Customer not found';
  end if;
  v_customer := customers_ar_private.canonical_customer(p_tenant, p_customer);
  v_amount := (p_input ->> 'amountMinor')::bigint;
  if v_amount is null or v_amount <= 0 or v_amount > 9007199254740991 then
    raise exception using errcode = 'CA422', message = 'payment amount must be positive';
  end if;
  v_method := nullif(p_input ->> 'method', '');
  if v_method is not null and v_method not in ('cash', 'card', 'instapay', 'wallet') then
    raise exception using errcode = 'CA422', message = 'unsupported payment method';
  end if;
  v_register := nullif(p_input ->> 'registerId', '')::uuid;
  if v_register is not null
    and not exists (select 1 from public.registers where tenant_id = p_tenant and id = v_register) then
    raise exception using errcode = 'CA422', message = 'unknown till';
  end if;
  -- Serialize paydowns per customer so two tills cannot both pass the outstanding check.
  perform pg_advisory_xact_lock(
    hashtextextended('customer-ar:' || p_tenant::text || ':customer:' || v_customer::text, 0));
  v_outstanding := customers_ar_private.customer_outstanding(p_tenant, v_customer);
  if v_amount > v_outstanding then
    raise exception using errcode = 'CA409', message = 'payment exceeds outstanding balance';
  end if;
  select default_currency into v_currency from public.tenants where id = p_tenant;
  v_paid_at := coalesce((p_input ->> 'paidAt')::timestamptz, now());
  v_notes := case when p_input ? 'notes' and btrim(coalesce(p_input ->> 'notes', '')) <> ''
    then btrim(p_input ->> 'notes') else null end;

  insert into public.customer_payments (
    tenant_id, customer_id, currency, amount_minor, paid_at, notes, actor_membership_id, method,
    register_id
  ) values (
    p_tenant, v_customer, v_currency, v_amount, v_paid_at, v_notes, p_actor, v_method, v_register
  ) returning * into v_row;

  if customers_ar_private.customer_outstanding(p_tenant, v_customer) = 0 then
    update public.customer_reminders set status = 'done', updated_at = clock_timestamp()
      where tenant_id = p_tenant and customer_id = v_customer and status = 'pending';
  end if;

  v_response := jsonb_build_object(
    'id', v_row.id, 'customerId', v_row.customer_id, 'currency', v_row.currency,
    'amountMinor', v_row.amount_minor, 'paidAt', v_row.paid_at, 'notes', v_row.notes,
    'method', v_row.method,
    'actorMembershipId', v_row.actor_membership_id, 'createdAt', v_row.created_at,
    'outstandingMinor', customers_ar_private.customer_outstanding(p_tenant, v_customer));
  insert into public.customer_ar_commands (
    tenant_id, command_kind, normalized_key, payload_fingerprint, response
  ) values (p_tenant, 'payment', v_key, v_fingerprint, v_response);
  return v_response;
end
$f$;

-- Shifts are only changed through the functions below.
create function cash_drawer_private.forbid_shift_mutation()
returns trigger language plpgsql security invoker set search_path='' as $f$
begin
  if current_user <> 'cash_drawer_writer'
    or current_setting('cash_drawer_private.allow_write', true) is distinct from 'on' then
    raise exception using errcode='42501', message='cash shifts change only through open/close';
  end if;
  if tg_op='DELETE' then
    raise exception using errcode='42501', message='cash shifts are not deletable';
  end if;
  return new;
end $f$;
create trigger pos_cash_shifts_guard before update or delete on public.pos_cash_shifts
  for each row execute function cash_drawer_private.forbid_shift_mutation();

create function cash_drawer_private.iso(p timestamptz)
returns text language sql immutable set search_path = '' as $f$
  select pg_catalog.to_char(p at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
$f$;

create function cash_drawer_private.member_name(p_tenant uuid, p_membership uuid)
returns text language sql stable security definer set search_path = '' as $f$
  select coalesce(nullif(pg_catalog.btrim(m.staff_display_name), ''), nullif(pg_catalog.btrim(u.display_name), ''),
    u.login_username)
  from public.memberships m
  left join public.user_identities u on u.id = m.user_identity_id
  where m.tenant_id = p_tenant and m.id = p_membership
$f$;

-- One shift with the cash it should hold. The window ends at the close, or now while still open.
create function cash_drawer_private.shift_json(p_tenant uuid, p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $f$
declare
  s public.pos_cash_shifts; v_end timestamptz; v_sales bigint; v_sale_count bigint; v_dues bigint;
  v_refunds bigint; v_expected bigint; v_register text; v_branch text;
begin
  select * into s from public.pos_cash_shifts where tenant_id = p_tenant and id = p_id;
  if not found then return null; end if;
  v_end := coalesce(s.closed_at, now());

  select coalesce(sum(p.amount_minor), 0), count(distinct o.id) into v_sales, v_sale_count
  from public.orders o
  join public.payments p on p.tenant_id = o.tenant_id and p.order_id = o.id
  where o.tenant_id = p_tenant and o.channel = 'pos' and o.register_id = s.register_id
    and o.placed_at >= s.opened_at and o.placed_at < v_end
    and p.method = 'cash' and p.status in ('captured', 'refunded') and p.currency = s.currency;

  select coalesce(sum(cp.amount_minor), 0) into v_dues
  from public.customer_payments cp
  where cp.tenant_id = p_tenant
    and cp.currency = s.currency and cp.paid_at >= s.opened_at and cp.paid_at < v_end
    and (
      (cp.method = 'cash' and cp.register_id = s.register_id)
      -- The offline till takes balances in cash only; its signed command carries no method.
      or (coalesce(cp.method, 'cash') = 'cash' and exists (
        select 1 from public.offline_payment_ingestions opi
        where opi.tenant_id = cp.tenant_id and opi.server_payment_id = cp.id
          and opi.register_id = s.register_id
      ))
    );

  select coalesce(sum(f.amount_minor), 0) into v_refunds
  from public.refunds f
  join public.returns r on r.tenant_id = f.tenant_id and r.id = f.return_id
  where f.tenant_id = p_tenant and f.method = 'cash' and f.status = 'succeeded'
    and f.currency = s.currency and r.intent ->> 'registerId' = s.register_id::text
    and f.settled_at >= s.opened_at and f.settled_at < v_end;

  v_expected := s.opening_cash_minor + v_sales + v_dues - v_refunds;
  select display_name into v_register from public.registers where tenant_id = p_tenant and id = s.register_id;
  select display_name into v_branch from public.branches where tenant_id = p_tenant and id = s.branch_id;

  return jsonb_build_object(
    'id', s.id,
    'registerId', s.register_id, 'registerName', coalesce(v_register, ''),
    'branchId', s.branch_id, 'branchName', coalesce(v_branch, ''),
    'currency', s.currency,
    'status', case when s.closed_at is null then 'open'
      when s.counted_cash_minor is null then 'closed_without_count' else 'closed' end,
    'openedAt', cash_drawer_private.iso(s.opened_at),
    'openedByMembershipId', s.opened_by_membership_id,
    'openedByName', cash_drawer_private.member_name(p_tenant, s.opened_by_membership_id),
    'openingCashMinor', s.opening_cash_minor,
    'openingNote', s.opening_note,
    'closedAt', case when s.closed_at is null then null else cash_drawer_private.iso(s.closed_at) end,
    'closedByMembershipId', s.closed_by_membership_id,
    'closedByName', case when s.closed_by_membership_id is null then null
      else cash_drawer_private.member_name(p_tenant, s.closed_by_membership_id) end,
    'countedCashMinor', s.counted_cash_minor,
    'closingNote', s.closing_note,
    'cashSalesMinor', v_sales,
    'cashSaleCount', v_sale_count,
    'cashCustomerPaymentsMinor', v_dues,
    'cashRefundsMinor', v_refunds,
    'expectedCashMinor', v_expected,
    'differenceMinor', case when s.counted_cash_minor is null then null else s.counted_cash_minor - v_expected end);
end $f$;

create function cash_drawer_private.open_shift(
  p_tenant uuid, p_id uuid, p_branch uuid, p_register uuid, p_currency text, p_actor uuid,
  p_operator uuid, p_opened_at timestamptz, p_opening bigint, p_note text
) returns jsonb language plpgsql security definer set search_path = '' as $f$
declare old public.pos_cash_shifts; v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if p_tenant is null or p_id is null or p_branch is null or p_register is null or p_actor is null
    or p_operator is null or p_opened_at is null or p_opening is null or p_currency is null then
    raise exception using errcode = 'CS422', message = 'cash shift fields are required';
  end if;
  if p_opening < 0 or p_opening > 9007199254740991 then
    raise exception using errcode = 'CS422', message = 'opening cash must not be negative';
  end if;
  if p_opened_at > now() + interval '10 minutes' then
    raise exception using errcode = 'CS422', message = 'opening time is in the future';
  end if;
  if not exists (select 1 from public.memberships where tenant_id = p_tenant and id = p_operator) then
    raise exception using errcode = 'CS422', message = 'unknown staff member';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('cash-shift:' || p_tenant::text || ':' || p_register::text, 0));

  select * into old from public.pos_cash_shifts where tenant_id = p_tenant and id = p_id;
  if found then
    -- Exact replay of the same opening is answered with the shift; anything else is a conflict.
    if old.register_id <> p_register or old.opening_cash_minor <> p_opening or old.opened_at <> p_opened_at then
      raise exception using errcode = 'CS409', message = 'this shift was already opened differently';
    end if;
    return cash_drawer_private.shift_json(p_tenant, p_id);
  end if;
  if exists (select 1 from public.pos_cash_shifts where id = p_id) then
    raise exception using errcode = 'CS409', message = 'shift id already used';
  end if;

  perform set_config('cash_drawer_private.allow_write', 'on', true);
  -- An older shift on this till that was never closed here ends, uncounted, when the new one starts.
  update public.pos_cash_shifts
    set closed_at = greatest(opened_at, p_opened_at), updated_at = now()
    where tenant_id = p_tenant and register_id = p_register and closed_at is null;
  perform set_config('cash_drawer_private.allow_write', 'off', true);

  insert into public.pos_cash_shifts (
    id, tenant_id, branch_id, register_id, currency, opened_at, opened_by_membership_id,
    opening_cash_minor, opening_note, recorded_by_membership_id
  ) values (
    p_id, p_tenant, p_branch, p_register, p_currency, p_opened_at, p_operator, p_opening, v_note, p_actor
  );
  return cash_drawer_private.shift_json(p_tenant, p_id);
end $f$;

create function cash_drawer_private.close_shift(
  p_tenant uuid, p_id uuid, p_register uuid, p_actor uuid, p_operator uuid, p_closed_at timestamptz,
  p_counted bigint, p_note text
) returns jsonb language plpgsql security definer set search_path = '' as $f$
declare s public.pos_cash_shifts; v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if p_tenant is null or p_id is null or p_register is null or p_actor is null or p_operator is null
    or p_closed_at is null or p_counted is null then
    raise exception using errcode = 'CS422', message = 'cash shift fields are required';
  end if;
  if p_counted < 0 or p_counted > 9007199254740991 then
    raise exception using errcode = 'CS422', message = 'counted cash must not be negative';
  end if;
  if p_closed_at > now() + interval '10 minutes' then
    raise exception using errcode = 'CS422', message = 'closing time is in the future';
  end if;
  if not exists (select 1 from public.memberships where tenant_id = p_tenant and id = p_operator) then
    raise exception using errcode = 'CS422', message = 'unknown staff member';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('cash-shift:' || p_tenant::text || ':' || p_register::text, 0));
  select * into s from public.pos_cash_shifts where tenant_id = p_tenant and id = p_id for update;
  if not found or s.register_id <> p_register then
    raise exception using errcode = 'CS404', message = 'cash shift not found';
  end if;
  if s.counted_cash_minor is not null then
    if s.counted_cash_minor = p_counted and s.closed_at = greatest(p_closed_at, s.opened_at) then
      return cash_drawer_private.shift_json(p_tenant, p_id);
    end if;
    raise exception using errcode = 'CS409', message = 'this shift was already closed with another count';
  end if;
  -- Still open, or ended uncounted when a newer shift started: record the real close.
  perform set_config('cash_drawer_private.allow_write', 'on', true);
  update public.pos_cash_shifts
    set closed_at = greatest(p_closed_at, s.opened_at), closed_by_membership_id = p_operator,
      counted_cash_minor = p_counted, closing_note = v_note, updated_at = now()
    where tenant_id = p_tenant and id = p_id;
  perform set_config('cash_drawer_private.allow_write', 'off', true);
  return cash_drawer_private.shift_json(p_tenant, p_id);
end $f$;

-- Shifts that started in the period (tenant-local days), newest first, at most 500.
create function cash_drawer_private.report_cash_shifts(
  p_tenant uuid, p_from date, p_to date, p_register uuid
) returns jsonb language plpgsql stable security definer set search_path = '' as $f$
declare v_tz text; v_from timestamptz; v_to timestamptz; v_shifts jsonb;
begin
  if p_tenant is null or p_from is null or p_to is null or p_to < p_from or p_to - p_from > 365 then
    raise exception using errcode = '22023', message = 'invalid reporting period';
  end if;
  select default_timezone into v_tz from public.tenants where id = p_tenant;
  if v_tz is null then raise exception using errcode = 'RP404', message = 'tenant not found'; end if;
  v_from := (p_from::timestamp) at time zone v_tz;
  v_to := ((p_to + 1)::timestamp) at time zone v_tz;
  select coalesce(jsonb_agg(cash_drawer_private.shift_json(p_tenant, x.id) order by x.opened_at desc, x.id), '[]'::jsonb)
  into v_shifts
  from (
    select id, opened_at from public.pos_cash_shifts
    where tenant_id = p_tenant and opened_at >= v_from and opened_at < v_to
      and (p_register is null or register_id = p_register)
    order by opened_at desc, id limit 500
  ) x;
  return jsonb_build_object(
    'period', jsonb_build_object('timezone', v_tz, 'fromInclusive', cash_drawer_private.iso(v_from),
      'toExclusive', cash_drawer_private.iso(v_to)),
    'shifts', v_shifts);
end $f$;

-- The till's current open shift, if any (lets a till that lost its local copy pick it back up).
create function cash_drawer_private.current_shift(p_tenant uuid, p_register uuid)
returns jsonb language sql stable security definer set search_path = '' as $f$
  select cash_drawer_private.shift_json(p_tenant, s.id) from public.pos_cash_shifts s
  where s.tenant_id = p_tenant and s.register_id = p_register and s.closed_at is null
  order by s.opened_at desc limit 1
$f$;

-- Ownership and reads. cash_drawer_writer is nobypassrls: each RLS-protected table it reads needs a
-- SELECT grant AND a read policy.
grant create on schema public, cash_drawer_private to cash_drawer_writer;
alter table public.pos_cash_shifts owner to cash_drawer_writer;
alter function cash_drawer_private.forbid_shift_mutation() owner to cash_drawer_writer;
alter function cash_drawer_private.iso(timestamptz) owner to cash_drawer_writer;
alter function cash_drawer_private.member_name(uuid, uuid) owner to cash_drawer_writer;
alter function cash_drawer_private.shift_json(uuid, uuid) owner to cash_drawer_writer;
alter function cash_drawer_private.open_shift(uuid, uuid, uuid, uuid, text, uuid, uuid, timestamptz, bigint, text) owner to cash_drawer_writer;
alter function cash_drawer_private.close_shift(uuid, uuid, uuid, uuid, uuid, timestamptz, bigint, text) owner to cash_drawer_writer;
alter function cash_drawer_private.report_cash_shifts(uuid, date, date, uuid) owner to cash_drawer_writer;
alter function cash_drawer_private.current_shift(uuid, uuid) owner to cash_drawer_writer;
revoke create on schema public, cash_drawer_private from cash_drawer_writer;

do $block$
declare t text;
begin
  foreach t in array array[
    'tenants', 'memberships', 'user_identities', 'branches', 'registers', 'orders', 'payments',
    'customer_payments', 'offline_payment_ingestions', 'returns', 'refunds'
  ] loop
    execute format('grant select on public.%I to cash_drawer_writer', t);
    if not exists (
      select 1 from pg_catalog.pg_policies
      where schemaname = 'public' and tablename = t and policyname = 'cash_drawer_writer_read'
    ) then
      execute format('create policy cash_drawer_writer_read on public.%I for select to cash_drawer_writer using (true)', t);
    end if;
  end loop;
end;
$block$;

alter table public.pos_cash_shifts enable row level security;
revoke all on table public.pos_cash_shifts from public;

do $block$
declare f text;
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on table public.pos_cash_shifts from anon';
    execute 'revoke all on schema cash_drawer_private from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on table public.pos_cash_shifts from authenticated';
    execute 'revoke all on schema cash_drawer_private from authenticated';
  end if;
  foreach f in array array[
    'cash_drawer_private.iso(timestamptz)',
    'cash_drawer_private.member_name(uuid, uuid)',
    'cash_drawer_private.shift_json(uuid, uuid)',
    'cash_drawer_private.open_shift(uuid, uuid, uuid, uuid, text, uuid, uuid, timestamptz, bigint, text)',
    'cash_drawer_private.close_shift(uuid, uuid, uuid, uuid, uuid, timestamptz, bigint, text)',
    'cash_drawer_private.report_cash_shifts(uuid, date, date, uuid)',
    'cash_drawer_private.current_shift(uuid, uuid)'
  ] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on function %s from anon', f);
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format('revoke all on function %s from authenticated', f);
    end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant select on table public.pos_cash_shifts to service_role';
    execute 'grant usage on schema cash_drawer_private to service_role';
    execute 'grant execute on function cash_drawer_private.open_shift(uuid, uuid, uuid, uuid, text, uuid, uuid, timestamptz, bigint, text) to service_role';
    execute 'grant execute on function cash_drawer_private.close_shift(uuid, uuid, uuid, uuid, uuid, timestamptz, bigint, text) to service_role';
    execute 'grant execute on function cash_drawer_private.report_cash_shifts(uuid, date, date, uuid) to service_role';
    execute 'grant execute on function cash_drawer_private.current_shift(uuid, uuid) to service_role';
    execute 'grant execute on function cash_drawer_private.shift_json(uuid, uuid) to service_role';
  end if;
end;
$block$;
