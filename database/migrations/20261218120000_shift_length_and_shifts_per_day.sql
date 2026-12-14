-- Shift length and shifts per day (SDK 0.80). Owner request, 2026-12-14:
--
--  1. tenants.shift_duration_hours (1-23, null = until the business day ends) is how long a cashier's shift
--     lasts from its opening. A shift still never runs past its business day, so it ends at whichever comes
--     first; after that it is overdue (the POS stops selling until the cashier counts and ends it).
--  2. tenants.one_shift_per_day: when on, a cashier works one shift per business day; the POS does not start
--     a second one until the next business day. The till applies this rule, and the API tells it about a shift
--     the cashier ended on another till (ended_today). An opening that still arrives is always stored: a till
--     may have been offline with the old setting, and a count must never be lost.
--
-- Both defaults keep what shops had before. A shift that is never ended is still closed "without a count" at
-- the end of its business day or at the cashier's next opening (open_shift is unchanged), not at its shift
-- length, so sales made before the cashier counted always stay in the shift.

alter table public.tenants
  add column shift_duration_hours smallint,
  add column one_shift_per_day boolean not null default false,
  add constraint tenants_shift_duration_hours_range
    check (shift_duration_hours is null or shift_duration_hours between 1 and 23);
comment on column public.tenants.shift_duration_hours is
  'How many hours a cashier shift lasts from its opening (1-23), never past its business day. Null = until the business day ends.';
comment on column public.tenants.one_shift_per_day is
  'Each cashier works one shift per business day; the POS does not start a second one until the next day.';

-- Settings: the 20261210120000 definitions plus the two settings.
create or replace function settings_private.business_json(t public.tenants) returns jsonb
language sql stable set search_path = '' as $f$
  select jsonb_build_object('id', t.id, 'slug', t.slug, 'normalizedSlug', t.normalized_slug,
    'displayName', t.display_name, 'legalName', t.legal_name, 'status', t.status,
    'onboardingState', t.onboarding_state, 'defaultLocale', t.default_locale,
    'defaultTimezone', t.default_timezone, 'defaultCurrency', t.default_currency,
    'countryCode', t.country_code, 'contactEmail', t.contact_email, 'contactPhone', t.contact_phone,
    'taxIdentifier', t.tax_identifier, 'lowStockThreshold', t.low_stock_threshold,
    'businessDayStartHour', t.business_day_start_hour,
    'shiftDurationHours', t.shift_duration_hours,
    'oneShiftPerDay', t.one_shift_per_day,
    'cashierDiscountLimitPercent', t.cashier_discount_limit_percent,
    'requireRefundApproval', t.require_refund_approval,
    'backup', jsonb_build_object('enabled', t.backup_enabled, 'folder', t.backup_folder,
      'keepLast', t.backup_keep_last),
    'receipt', t.receipt_design,
    'createdAt', t.created_at, 'updatedAt', t.updated_at)
$f$;

create or replace function settings_private.write_business(p_tenant uuid, p_actor uuid, p_key text, p_input jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $f$
declare v_intent jsonb; v_replay jsonb; v_cur public.tenants; v_row public.tenants; v_backup jsonb;
begin
  if p_tenant is null or p_actor is null then raise exception using errcode = '22023', message = 'invalid business command'; end if;
  perform settings_private.only_keys(p_input, array['displayName', 'legalName', 'contactEmail',
    'contactPhone', 'defaultTimezone', 'countryCode', 'taxIdentifier', 'defaultCurrency', 'lowStockThreshold',
    'businessDayStartHour', 'shiftDurationHours', 'oneShiftPerDay', 'cashierDiscountLimitPercent', 'requireRefundApproval', 'backup', 'receipt']);
  if p_input ? 'receipt' and pg_catalog.jsonb_typeof(p_input -> 'receipt') <> 'object' then
    raise exception using errcode = '22023', message = 'invalid receipt design';
  end if;
  -- Nested checks so the integer cast only ever sees plain digits (SQL OR does not short-circuit).
  if p_input ? 'lowStockThreshold' then
    if pg_catalog.jsonb_typeof(p_input -> 'lowStockThreshold') <> 'number'
      or (p_input ->> 'lowStockThreshold') !~ '^[0-9]{1,4}$' then
      raise exception using errcode = '22023', message = 'invalid low stock threshold';
    end if;
    if (p_input ->> 'lowStockThreshold')::integer not between 1 and 1000 then
      raise exception using errcode = '22023', message = 'invalid low stock threshold';
    end if;
  end if;
  if p_input ? 'businessDayStartHour' then
    if pg_catalog.jsonb_typeof(p_input -> 'businessDayStartHour') <> 'number'
      or (p_input ->> 'businessDayStartHour') !~ '^[0-9]{1,2}$' then
      raise exception using errcode = '22023', message = 'invalid business day start hour';
    end if;
    if (p_input ->> 'businessDayStartHour')::integer not between 0 and 23 then
      raise exception using errcode = '22023', message = 'invalid business day start hour';
    end if;
  end if;
  -- null = until the business day ends.
  if p_input ? 'shiftDurationHours' and pg_catalog.jsonb_typeof(p_input -> 'shiftDurationHours') <> 'null' then
    if pg_catalog.jsonb_typeof(p_input -> 'shiftDurationHours') <> 'number'
      or (p_input ->> 'shiftDurationHours') !~ '^[0-9]{1,2}$' then
      raise exception using errcode = '22023', message = 'invalid shift length';
    end if;
    if (p_input ->> 'shiftDurationHours')::integer not between 1 and 23 then
      raise exception using errcode = '22023', message = 'invalid shift length';
    end if;
  end if;
  if p_input ? 'oneShiftPerDay' and pg_catalog.jsonb_typeof(p_input -> 'oneShiftPerDay') <> 'boolean' then
    raise exception using errcode = '22023', message = 'invalid shifts per day setting';
  end if;
  if p_input ? 'cashierDiscountLimitPercent' then
    if pg_catalog.jsonb_typeof(p_input -> 'cashierDiscountLimitPercent') <> 'number'
      or (p_input ->> 'cashierDiscountLimitPercent') !~ '^[0-9]{1,3}$' then
      raise exception using errcode = '22023', message = 'invalid cashier discount limit';
    end if;
    if (p_input ->> 'cashierDiscountLimitPercent')::integer not between 0 and 100 then
      raise exception using errcode = '22023', message = 'invalid cashier discount limit';
    end if;
  end if;
  if p_input ? 'requireRefundApproval' and pg_catalog.jsonb_typeof(p_input -> 'requireRefundApproval') <> 'boolean' then
    raise exception using errcode = '22023', message = 'invalid refund approval setting';
  end if;
  if p_input ? 'backup' then
    v_backup := p_input -> 'backup';
    if pg_catalog.jsonb_typeof(v_backup) <> 'object' then
      raise exception using errcode = '22023', message = 'invalid backup settings';
    end if;
    perform settings_private.only_keys(v_backup, array['enabled', 'folder', 'keepLast']);
    if v_backup ? 'enabled' and pg_catalog.jsonb_typeof(v_backup -> 'enabled') <> 'boolean' then
      raise exception using errcode = '22023', message = 'invalid backup settings';
    end if;
    if v_backup ? 'folder' and pg_catalog.jsonb_typeof(v_backup -> 'folder') not in ('string', 'null') then
      raise exception using errcode = '22023', message = 'invalid backup folder';
    end if;
    if v_backup ? 'keepLast' then
      if pg_catalog.jsonb_typeof(v_backup -> 'keepLast') <> 'number'
        or (v_backup ->> 'keepLast') !~ '^[0-9]{1,3}$' then
        raise exception using errcode = '22023', message = 'invalid backup copies';
      end if;
      if (v_backup ->> 'keepLast')::integer not between 1 and 365 then
        raise exception using errcode = '22023', message = 'invalid backup copies';
      end if;
    end if;
  end if;
  v_intent := jsonb_build_object('op', 'write_business', 'actor', p_actor, 'input', p_input);
  v_replay := settings_private.replay(p_tenant, p_key, v_intent);
  if v_replay is not null then return v_replay; end if;

  select * into v_cur from public.tenants where id = p_tenant for update;
  if not found then raise exception using errcode = 'ST404', message = 'tenant not found'; end if;
  if p_input ? 'defaultCurrency'
    and (p_input ->> 'defaultCurrency') is distinct from v_cur.default_currency
    and exists (select 1 from public.orders where tenant_id = p_tenant) then
    raise exception using errcode = 'SC409', message = 'default_currency is locked once the tenant has orders';
  end if;

  update public.tenants set
    display_name = case when p_input ? 'displayName' then p_input ->> 'displayName' else display_name end,
    legal_name = case when p_input ? 'legalName' then p_input ->> 'legalName' else legal_name end,
    contact_email = case when p_input ? 'contactEmail' then p_input ->> 'contactEmail' else contact_email end,
    contact_phone = case when p_input ? 'contactPhone' then p_input ->> 'contactPhone' else contact_phone end,
    default_timezone = case when p_input ? 'defaultTimezone' then p_input ->> 'defaultTimezone' else default_timezone end,
    country_code = case when p_input ? 'countryCode' then p_input ->> 'countryCode' else country_code end,
    tax_identifier = case when p_input ? 'taxIdentifier' then p_input ->> 'taxIdentifier' else tax_identifier end,
    default_currency = case when p_input ? 'defaultCurrency' then p_input ->> 'defaultCurrency' else default_currency end,
    low_stock_threshold = case when p_input ? 'lowStockThreshold'
      then (p_input ->> 'lowStockThreshold')::integer else low_stock_threshold end,
    business_day_start_hour = case when p_input ? 'businessDayStartHour'
      then (p_input ->> 'businessDayStartHour')::smallint else business_day_start_hour end,
    shift_duration_hours = case when p_input ? 'shiftDurationHours'
      then (p_input ->> 'shiftDurationHours')::smallint else shift_duration_hours end,
    one_shift_per_day = case when p_input ? 'oneShiftPerDay'
      then (p_input ->> 'oneShiftPerDay')::boolean else one_shift_per_day end,
    cashier_discount_limit_percent = case when p_input ? 'cashierDiscountLimitPercent'
      then (p_input ->> 'cashierDiscountLimitPercent')::smallint else cashier_discount_limit_percent end,
    require_refund_approval = case when p_input ? 'requireRefundApproval'
      then (p_input ->> 'requireRefundApproval')::boolean else require_refund_approval end,
    backup_enabled = case when v_backup ? 'enabled' then (v_backup ->> 'enabled')::boolean else backup_enabled end,
    backup_folder = case when v_backup ? 'folder' then nullif(btrim(coalesce(v_backup ->> 'folder', '')), '')
      else backup_folder end,
    backup_keep_last = case when v_backup ? 'keepLast' then (v_backup ->> 'keepLast')::smallint else backup_keep_last end,
    receipt_design = case when p_input ? 'receipt' then p_input -> 'receipt' else receipt_design end,
    updated_at = clock_timestamp()
  where id = p_tenant returning * into v_row;
  return settings_private.record(p_tenant, p_key, v_intent, settings_private.business_json(v_row));
end;
$f$;

-- When a shift opened at p_opened_at must end: its length, capped by its business day.
create function cash_drawer_private.shift_end(p_tenant uuid, p_opened_at timestamptz)
returns timestamptz language sql stable security definer set search_path = '' as $f$
  -- least() ignores null, so without a shift length this is the end of the business day.
  select least(
    p_opened_at + pg_catalog.make_interval(hours => t.shift_duration_hours::integer),
    cash_drawer_private.business_day_end(p_tenant, p_opened_at))
  from public.tenants t where t.id = p_tenant
$f$;

-- The cashier's latest shift, when it is ended and was started in the current business day.
create function cash_drawer_private.ended_today(p_tenant uuid, p_cashier uuid)
returns jsonb language sql stable security definer set search_path = '' as $f$
  select cash_drawer_private.shift_json(p_tenant, x.id)
  from (
    select s.id, s.opened_at, s.closed_at from public.pos_cash_shifts s
    where s.tenant_id = p_tenant and s.opened_by_membership_id = p_cashier
    order by s.opened_at desc limit 1
  ) x
  where x.closed_at is not null
    and cash_drawer_private.business_day_end(p_tenant, x.opened_at)
      = cash_drawer_private.business_day_end(p_tenant, now())
$f$;

-- One shift: the 20261210120000 definition with endsAt, and overdue from the shift's own end.
create or replace function cash_drawer_private.shift_json(p_tenant uuid, p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $f$
declare
  s public.pos_cash_shifts; v_end timestamptz; v_sales bigint; v_sale_count bigint; v_dues bigint;
  v_refunds bigint; v_expected bigint; v_register text; v_branch text; v_day_end timestamptz;
  v_in bigint; v_out bigint; v_moves jsonb; v_by_method jsonb; v_sales_total bigint; v_orders bigint;
  v_discounts bigint; v_items bigint; v_refund_methods jsonb; v_refund_total bigint; v_returns bigint;
  v_shift_end timestamptz;
begin
  select * into s from public.pos_cash_shifts where tenant_id = p_tenant and id = p_id;
  if not found then return null; end if;
  v_end := coalesce(s.closed_at, now());
  v_day_end := cash_drawer_private.business_day_end(p_tenant, s.opened_at);
  v_shift_end := cash_drawer_private.shift_end(p_tenant, s.opened_at);

  -- Cash this cashier took on POS sales (at any till) while the shift was open.
  select coalesce(sum(p.amount_minor), 0), count(distinct o.id) into v_sales, v_sale_count
  from public.orders o
  join public.payments p on p.tenant_id = o.tenant_id and p.order_id = o.id
  where o.tenant_id = p_tenant and o.channel = 'pos' and o.actor_membership_id = s.opened_by_membership_id
    and o.placed_at >= s.opened_at and o.placed_at < v_end
    and p.method = 'cash' and p.status in ('captured', 'refunded') and p.currency = s.currency;

  -- Cash this cashier took for customer balances at a till (online with a till, or synced from offline).
  select coalesce(sum(cp.amount_minor), 0) into v_dues
  from public.customer_payments cp
  where cp.tenant_id = p_tenant and cp.actor_membership_id = s.opened_by_membership_id
    and cp.currency = s.currency and cp.paid_at >= s.opened_at and cp.paid_at < v_end
    and (
      (cp.method = 'cash' and cp.register_id is not null)
      or (coalesce(cp.method, 'cash') = 'cash' and exists (
        select 1 from public.offline_payment_ingestions opi
        where opi.tenant_id = cp.tenant_id and opi.server_payment_id = cp.id
      ))
    );

  -- Cash this cashier handed back on returns made at a till.
  select coalesce(sum(f.amount_minor), 0) into v_refunds
  from public.refunds f
  join public.returns r on r.tenant_id = f.tenant_id and r.id = f.return_id
  where f.tenant_id = p_tenant and f.method = 'cash' and f.status = 'succeeded'
    and f.currency = s.currency and r.actor_membership_id = s.opened_by_membership_id
    and coalesce(r.intent ->> 'registerId', '') <> ''
    and f.settled_at >= s.opened_at and f.settled_at < v_end;

  -- Cash put into or taken out of the drawer during this shift.
  select coalesce(sum(amount_minor) filter (where kind = 'in'), 0),
         coalesce(sum(amount_minor) filter (where kind = 'out'), 0),
         coalesce(jsonb_agg(jsonb_build_object(
           'id', m.id, 'kind', m.kind, 'amountMinor', m.amount_minor, 'reason', m.reason,
           'occurredAt', cash_drawer_private.iso(m.occurred_at),
           'byName', cash_drawer_private.member_name(p_tenant, m.operator_membership_id))
           order by m.occurred_at, m.id), '[]'::jsonb)
    into v_in, v_out, v_moves
  from public.pos_cash_movements m where m.tenant_id = p_tenant and m.shift_id = s.id;

  -- The end-of-shift summary: everything this cashier sold at the POS while the shift was open.
  select count(*), coalesce(sum(o.discount_total_minor), 0) into v_orders, v_discounts
  from public.orders o
  where o.tenant_id = p_tenant and o.channel = 'pos' and o.status = 'placed'
    and o.actor_membership_id = s.opened_by_membership_id
    and o.placed_at >= s.opened_at and o.placed_at < v_end and o.currency = s.currency;
  select coalesce(sum(ol.quantity), 0) into v_items
  from public.order_lines ol
  join public.orders o on o.tenant_id = ol.tenant_id and o.id = ol.order_id
  where o.tenant_id = p_tenant and o.channel = 'pos' and o.status = 'placed'
    and o.actor_membership_id = s.opened_by_membership_id
    and o.placed_at >= s.opened_at and o.placed_at < v_end and o.currency = s.currency;
  select coalesce(jsonb_agg(jsonb_build_object('method', x.method, 'amountMinor', x.amount)
           order by x.amount desc, x.method), '[]'::jsonb), coalesce(sum(x.amount), 0)
    into v_by_method, v_sales_total
  from (
    select p.method, sum(p.amount_minor) as amount
    from public.orders o
    join public.payments p on p.tenant_id = o.tenant_id and p.order_id = o.id
    where o.tenant_id = p_tenant and o.channel = 'pos' and o.actor_membership_id = s.opened_by_membership_id
      and o.placed_at >= s.opened_at and o.placed_at < v_end
      and p.status in ('captured', 'refunded') and p.currency = s.currency
    group by p.method
  ) x;
  select coalesce(jsonb_agg(jsonb_build_object('method', x.method, 'amountMinor', x.amount)
           order by x.amount desc, x.method), '[]'::jsonb), coalesce(sum(x.amount), 0),
         coalesce(sum(x.returns), 0)
    into v_refund_methods, v_refund_total, v_returns
  from (
    select f.method, sum(f.amount_minor) as amount, count(distinct r.id) as returns
    from public.refunds f
    join public.returns r on r.tenant_id = f.tenant_id and r.id = f.return_id
    where f.tenant_id = p_tenant and f.status = 'succeeded' and f.currency = s.currency
      and r.actor_membership_id = s.opened_by_membership_id
      and coalesce(r.intent ->> 'registerId', '') <> ''
      and f.settled_at >= s.opened_at and f.settled_at < v_end
    group by f.method
  ) x;

  v_expected := s.opening_cash_minor + v_sales + v_dues - v_refunds + v_in - v_out;
  select display_name into v_register from public.registers where tenant_id = p_tenant and id = s.register_id;
  select display_name into v_branch from public.branches where tenant_id = p_tenant and id = s.branch_id;

  return jsonb_build_object(
    'id', s.id,
    'shiftNumber', s.shift_number,
    'cashierMembershipId', s.opened_by_membership_id,
    'cashierName', cash_drawer_private.member_name(p_tenant, s.opened_by_membership_id),
    'registerId', s.register_id, 'registerName', coalesce(v_register, ''),
    'branchId', s.branch_id, 'branchName', coalesce(v_branch, ''),
    'currency', s.currency,
    'status', case when s.closed_at is null then 'open'
      when s.counted_cash_minor is null then 'closed_without_count' else 'closed' end,
    'businessDayEndsAt', cash_drawer_private.iso(v_day_end),
    'endsAt', cash_drawer_private.iso(v_shift_end),
    'overdue', s.closed_at is null and now() >= v_shift_end,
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
    'cashInMinor', v_in,
    'cashOutMinor', v_out,
    'movements', v_moves,
    'expectedCashMinor', v_expected,
    'differenceMinor', case when s.counted_cash_minor is null then null else s.counted_cash_minor - v_expected end,
    'summary', jsonb_build_object(
      'salesByMethod', v_by_method,
      'salesTotalMinor', v_sales_total,
      'refundsByMethod', v_refund_methods,
      'refundsTotalMinor', v_refund_total,
      'netSalesMinor', v_sales_total - v_refund_total,
      'discountsMinor', v_discounts,
      'saleCount', v_orders,
      'returnCount', v_returns,
      'itemsSold', v_items));
end $f$;

grant create on schema cash_drawer_private to cash_drawer_writer;
alter function cash_drawer_private.shift_end(uuid, timestamptz) owner to cash_drawer_writer;
alter function cash_drawer_private.ended_today(uuid, uuid) owner to cash_drawer_writer;
revoke create on schema cash_drawer_private from cash_drawer_writer;

do $block$
declare f text;
begin
  foreach f in array array[
    'cash_drawer_private.shift_end(uuid, timestamptz)',
    'cash_drawer_private.ended_today(uuid, uuid)'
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
    execute 'grant execute on function cash_drawer_private.ended_today(uuid, uuid) to service_role';
  end if;
end;
$block$;
