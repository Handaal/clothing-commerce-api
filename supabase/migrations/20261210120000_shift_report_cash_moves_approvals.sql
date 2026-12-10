-- Ideas copied from the Modar cafe POS (SDK 0.71). Owner request, 2026-12-09:
--
--  1. Shift numbers. Every cashier shift gets a running number per business (1, 2, 3 ...), given when it
--     opens, printed on the end-of-shift report.
--  2. End-of-shift summary. Each shift carries what its cashier sold while it was open: sales per payment
--     method, refunds per method, net sales, discounts given, number of sales and returns, items sold.
--     The POS prints it when the shift ends.
--  3. Cash in / cash out. A cashier records cash put into or taken out of the drawer during a shift (paying
--     a supplier, taking cash to the bank, adding change). Expected cash = opening + cash sales + cash
--     balance payments - cash refunds + cash in - cash out. Ids and times come from the till, so moves made
--     offline sync later; replays are exact.
--  4. Manager approval at the till. tenants.cashier_discount_limit_percent (0-100, default 100 = no limit):
--     a cashier without promotions.manage needs a manager's approval to give a bigger instant discount.
--     tenants.require_refund_approval: a cashier without payments.refund needs approval for a return.
--     The approver types their POS username and override password (ADR-042 D-6); the API checks it and
--     records a one-use approval here (pos_approvals), which the sale or return then uses.
--  5. Leave deductions. payroll_settings.leave_grace_minutes (default 15) and
--     leave_deduction_per_hour_minor (default 0 = off): time away on a leave beyond the grace is deducted
--     per hour in the payroll report (Modar's leave grace / late-leave deduction). Computed on read.
--  6. Automatic backups. tenants.backup_enabled / backup_folder / backup_keep_last are edited with the
--     business settings; the API writes the dumps and logs each run in public.backup_runs.

-- ---------------------------------------------------------------------------------------------------
-- 1. Settings columns.
alter table public.tenants
  add column cashier_discount_limit_percent smallint not null default 100,
  add column require_refund_approval boolean not null default false,
  add column backup_enabled boolean not null default false,
  add column backup_folder text,
  add column backup_keep_last smallint not null default 14,
  add constraint tenants_cashier_discount_limit_range check (cashier_discount_limit_percent between 0 and 100),
  add constraint tenants_backup_keep_last_range check (backup_keep_last between 1 and 365),
  add constraint tenants_backup_folder_length check (backup_folder is null or length(btrim(backup_folder)) between 1 and 500);

create or replace function settings_private.business_json(t public.tenants) returns jsonb
language sql stable set search_path = '' as $f$
  select jsonb_build_object('id', t.id, 'slug', t.slug, 'normalizedSlug', t.normalized_slug,
    'displayName', t.display_name, 'legalName', t.legal_name, 'status', t.status,
    'onboardingState', t.onboarding_state, 'defaultLocale', t.default_locale,
    'defaultTimezone', t.default_timezone, 'defaultCurrency', t.default_currency,
    'countryCode', t.country_code, 'contactEmail', t.contact_email, 'contactPhone', t.contact_phone,
    'taxIdentifier', t.tax_identifier, 'lowStockThreshold', t.low_stock_threshold,
    'businessDayStartHour', t.business_day_start_hour,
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
    'businessDayStartHour', 'cashierDiscountLimitPercent', 'requireRefundApproval', 'backup', 'receipt']);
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

-- ---------------------------------------------------------------------------------------------------
-- 2. Shift numbers.
alter table public.pos_cash_shifts add column shift_number bigint;
do $b$
begin
  perform set_config('cash_drawer_private.allow_write', 'on', true);
  execute 'set local role cash_drawer_writer';
  update public.pos_cash_shifts s set shift_number = n.rn
    from (select id, row_number() over (partition by tenant_id order by opened_at, id) as rn
          from public.pos_cash_shifts) n
    where n.id = s.id;
  execute 'reset role';
  perform set_config('cash_drawer_private.allow_write', 'off', true);
end
$b$;
alter table public.pos_cash_shifts alter column shift_number set not null;
alter table public.pos_cash_shifts add constraint pos_cash_shifts_number_unique unique (tenant_id, shift_number);

-- ---------------------------------------------------------------------------------------------------
-- 3. Cash in / cash out.
create table public.pos_cash_movements (
  id uuid primary key,
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  shift_id uuid not null,
  register_id uuid not null,
  kind text not null check (kind in ('in', 'out')),
  amount_minor bigint not null check (amount_minor between 1 and 9007199254740991),
  reason text not null check (length(btrim(reason)) between 1 and 200),
  occurred_at timestamptz not null,
  operator_membership_id uuid not null,
  recorded_by_membership_id uuid not null,
  created_at timestamptz not null default now(),
  constraint pos_cash_movements_shift_fk foreign key (tenant_id, shift_id)
    references public.pos_cash_shifts (tenant_id, id) on delete restrict,
  constraint pos_cash_movements_operator_fk foreign key (tenant_id, operator_membership_id)
    references public.memberships (tenant_id, id) on delete restrict,
  constraint pos_cash_movements_recorded_by_fk foreign key (tenant_id, recorded_by_membership_id)
    references public.memberships (tenant_id, id) on delete restrict
);
create index pos_cash_movements_by_shift on public.pos_cash_movements (tenant_id, shift_id, occurred_at);
comment on table public.pos_cash_movements is
  'Cash put into (in) or taken out of (out) the drawer during a cashier shift. Insert-only.';

create function cash_drawer_private.forbid_movement_mutation()
returns trigger language plpgsql security invoker set search_path = '' as $f$
begin
  raise exception using errcode = '42501', message = 'cash movements are not changeable';
end $f$;
create trigger pos_cash_movements_guard before update or delete on public.pos_cash_movements
  for each row execute function cash_drawer_private.forbid_movement_mutation();

-- ---------------------------------------------------------------------------------------------------
-- 4. Shift JSON: number, cash in/out, the end-of-shift summary.
create or replace function cash_drawer_private.shift_json(p_tenant uuid, p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $f$
declare
  s public.pos_cash_shifts; v_end timestamptz; v_sales bigint; v_sale_count bigint; v_dues bigint;
  v_refunds bigint; v_expected bigint; v_register text; v_branch text; v_day_end timestamptz;
  v_in bigint; v_out bigint; v_moves jsonb; v_by_method jsonb; v_sales_total bigint; v_orders bigint;
  v_discounts bigint; v_items bigint; v_refund_methods jsonb; v_refund_total bigint; v_returns bigint;
begin
  select * into s from public.pos_cash_shifts where tenant_id = p_tenant and id = p_id;
  if not found then return null; end if;
  v_end := coalesce(s.closed_at, now());
  v_day_end := cash_drawer_private.business_day_end(p_tenant, s.opened_at);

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
    'overdue', s.closed_at is null and now() >= v_day_end,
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

-- open_shift: same as 20261209120000 plus the running shift number (per business, under a tenant lock).
create or replace function cash_drawer_private.open_shift(
  p_tenant uuid, p_id uuid, p_branch uuid, p_register uuid, p_currency text, p_actor uuid,
  p_operator uuid, p_opened_at timestamptz, p_opening bigint, p_note text
) returns jsonb language plpgsql security definer set search_path = '' as $f$
declare old public.pos_cash_shifts; v_note text := nullif(btrim(coalesce(p_note, '')), ''); v_number bigint;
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
  perform pg_advisory_xact_lock(hashtextextended('cash-shift:' || p_tenant::text || ':' || p_operator::text, 0));

  select * into old from public.pos_cash_shifts where tenant_id = p_tenant and id = p_id;
  if found then
    if old.register_id <> p_register or old.opened_by_membership_id <> p_operator
      or old.opening_cash_minor <> p_opening or old.opened_at <> p_opened_at then
      raise exception using errcode = 'CS409', message = 'this shift was already opened differently';
    end if;
    return cash_drawer_private.shift_json(p_tenant, p_id);
  end if;
  if exists (select 1 from public.pos_cash_shifts where id = p_id) then
    raise exception using errcode = 'CS409', message = 'shift id already used';
  end if;

  perform set_config('cash_drawer_private.allow_write', 'on', true);
  update public.pos_cash_shifts
    set closed_at = greatest(opened_at, least(p_opened_at, cash_drawer_private.business_day_end(p_tenant, opened_at))),
      updated_at = now()
    where tenant_id = p_tenant and opened_by_membership_id = p_operator and closed_at is null;
  perform set_config('cash_drawer_private.allow_write', 'off', true);

  perform pg_advisory_xact_lock(hashtextextended('cash-shift-number:' || p_tenant::text, 0));
  select coalesce(max(shift_number), 0) + 1 into v_number from public.pos_cash_shifts where tenant_id = p_tenant;
  insert into public.pos_cash_shifts (
    id, tenant_id, branch_id, register_id, currency, opened_at, opened_by_membership_id,
    opening_cash_minor, opening_note, recorded_by_membership_id, shift_number
  ) values (
    p_id, p_tenant, p_branch, p_register, p_currency, p_opened_at, p_operator, p_opening, v_note, p_actor, v_number
  );
  return cash_drawer_private.shift_json(p_tenant, p_id);
end $f$;

-- Record cash in or out. Exact replay returns the shift; the same id with other figures is a conflict.
-- A move must fall inside its shift (a till sends open, moves, then close, in order).
create function cash_drawer_private.record_movement(
  p_tenant uuid, p_id uuid, p_shift uuid, p_register uuid, p_actor uuid, p_operator uuid,
  p_kind text, p_amount bigint, p_reason text, p_at timestamptz
) returns jsonb language plpgsql security definer set search_path = '' as $f$
declare s public.pos_cash_shifts; old public.pos_cash_movements; v_reason text := btrim(coalesce(p_reason, ''));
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
      or old.reason <> v_reason or old.occurred_at <> p_at then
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
  insert into public.pos_cash_movements (
    id, tenant_id, shift_id, register_id, kind, amount_minor, reason, occurred_at,
    operator_membership_id, recorded_by_membership_id
  ) values (p_id, p_tenant, p_shift, p_register, p_kind, p_amount, v_reason, p_at, p_operator, p_actor);
  return cash_drawer_private.shift_json(p_tenant, p_shift);
end $f$;

grant create on schema public, cash_drawer_private to cash_drawer_writer;
alter table public.pos_cash_movements owner to cash_drawer_writer;
alter function cash_drawer_private.forbid_movement_mutation() owner to cash_drawer_writer;
alter function cash_drawer_private.record_movement(uuid, uuid, uuid, uuid, uuid, uuid, text, bigint, text, timestamptz)
  owner to cash_drawer_writer;
revoke create on schema public, cash_drawer_private from cash_drawer_writer;

do $block$
begin
  grant select on public.order_lines to cash_drawer_writer;
  if not exists (select 1 from pg_catalog.pg_policies where schemaname = 'public'
      and tablename = 'order_lines' and policyname = 'cash_drawer_writer_read') then
    create policy cash_drawer_writer_read on public.order_lines for select to cash_drawer_writer using (true);
  end if;
end;
$block$;

alter table public.pos_cash_movements enable row level security;
create policy cash_drawer_writer_all on public.pos_cash_movements for all to cash_drawer_writer
  using (true) with check (true);
revoke all on table public.pos_cash_movements from public;
revoke all on function cash_drawer_private.record_movement(uuid, uuid, uuid, uuid, uuid, uuid, text, bigint, text, timestamptz)
  from public;
do $b$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on table public.pos_cash_movements from anon';
    execute 'revoke all on function cash_drawer_private.record_movement(uuid, uuid, uuid, uuid, uuid, uuid, text, bigint, text, timestamptz) from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on table public.pos_cash_movements from authenticated';
    execute 'revoke all on function cash_drawer_private.record_movement(uuid, uuid, uuid, uuid, uuid, uuid, text, bigint, text, timestamptz) from authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant select on table public.pos_cash_movements to service_role';
    execute 'grant execute on function cash_drawer_private.record_movement(uuid, uuid, uuid, uuid, uuid, uuid, text, bigint, text, timestamptz) to service_role';
  end if;
end
$b$;

-- ---------------------------------------------------------------------------------------------------
-- 5. Manager approvals at the till. The API checks the typed override password against the stored
-- one-way verifier (staff_private.pos_override_roster) and then records the outcome here. A granted
-- approval is used once, within 10 minutes, by the sale or return it was asked for.
create table public.pos_approvals (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  register_id uuid not null,
  kind text not null check (kind in ('discount', 'refund')),
  outcome text not null check (outcome in ('granted', 'refused')),
  requested_by_membership_id uuid not null,
  approver_membership_id uuid,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '10 minutes',
  used_at timestamptz,
  used_key text,
  constraint pos_approvals_requested_by_fk foreign key (tenant_id, requested_by_membership_id)
    references public.memberships (tenant_id, id) on delete restrict,
  constraint pos_approvals_approver_fk foreign key (tenant_id, approver_membership_id)
    references public.memberships (tenant_id, id) on delete restrict,
  constraint pos_approvals_granted_has_approver check (outcome <> 'granted' or approver_membership_id is not null),
  constraint pos_approvals_use_only_granted check (used_at is null or outcome = 'granted'),
  constraint pos_approvals_use_key check ((used_at is null) = (used_key is null))
);
create index pos_approvals_recent_refusals on public.pos_approvals (tenant_id, register_id, created_at desc)
  where outcome = 'refused';
comment on table public.pos_approvals is
  'Manager approvals typed at a till for an over-limit discount or a return. Used once.';

-- Record an attempt. Five refusals on a till within 10 minutes lock that till out for 10 minutes.
create function staff_private.record_pos_approval(
  p_tenant uuid, p_register uuid, p_kind text, p_requested_by uuid, p_approver uuid, p_granted boolean
) returns jsonb language plpgsql security definer set search_path = '' as $f$
declare v_row public.pos_approvals;
begin
  if p_tenant is null or p_register is null or p_kind is null or p_requested_by is null or p_granted is null then
    raise exception using errcode = '22023', message = 'invalid approval';
  end if;
  insert into public.pos_approvals (tenant_id, register_id, kind, outcome, requested_by_membership_id,
    approver_membership_id)
  values (p_tenant, p_register, p_kind, case when p_granted then 'granted' else 'refused' end, p_requested_by,
    case when p_granted then p_approver else null end)
  returning * into v_row;
  return jsonb_build_object('id', v_row.id, 'outcome', v_row.outcome, 'expiresAt', v_row.expires_at,
    'approverName', case when p_granted then
      (select ui.display_name from public.memberships m join public.user_identities ui on ui.id = m.user_identity_id
        where m.tenant_id = p_tenant and m.id = p_approver) end);
end $f$;

create function staff_private.pos_approval_locked(p_tenant uuid, p_register uuid)
returns boolean language sql stable security definer set search_path = '' as $f$
  select count(*) >= 5 from public.pos_approvals
  where tenant_id = p_tenant and register_id = p_register and outcome = 'refused'
    and created_at > now() - interval '10 minutes'
$f$;

-- Use an approval for one sale or return (p_key is that command's idempotency key; using it again with
-- the same key is a replay). Returns the approver, or raises AP403.
create function staff_private.use_pos_approval(p_tenant uuid, p_id uuid, p_kind text, p_key text)
returns uuid language plpgsql security definer set search_path = '' as $f$
declare v_row public.pos_approvals;
begin
  select * into v_row from public.pos_approvals where tenant_id = p_tenant and id = p_id for update;
  if not found or v_row.outcome <> 'granted' or v_row.kind <> p_kind then
    raise exception using errcode = 'AP403', message = 'approval not valid';
  end if;
  if v_row.used_at is not null then
    if v_row.used_key = p_key then return v_row.approver_membership_id; end if;
    raise exception using errcode = 'AP403', message = 'approval already used';
  end if;
  if v_row.expires_at < now() then
    raise exception using errcode = 'AP403', message = 'approval expired';
  end if;
  update public.pos_approvals set used_at = now(), used_key = p_key where id = v_row.id;
  return v_row.approver_membership_id;
end $f$;

grant create on schema public, staff_private to staff_writer;
alter table public.pos_approvals owner to staff_writer;
alter function staff_private.record_pos_approval(uuid, uuid, text, uuid, uuid, boolean) owner to staff_writer;
alter function staff_private.pos_approval_locked(uuid, uuid) owner to staff_writer;
alter function staff_private.use_pos_approval(uuid, uuid, text, text) owner to staff_writer;
revoke create on schema public, staff_private from staff_writer;
alter table public.pos_approvals enable row level security;
create policy staff_writer_all on public.pos_approvals for all to staff_writer using (true) with check (true);
revoke all on table public.pos_approvals from public;

-- ---------------------------------------------------------------------------------------------------
-- 6. Leave grace and deduction (payroll, computed on read).
alter table public.payroll_settings
  add column leave_grace_minutes integer not null default 15,
  add column leave_deduction_per_hour_minor bigint not null default 0,
  add constraint payroll_settings_leave_values check (
    leave_grace_minutes between 0 and 1440 and leave_deduction_per_hour_minor between 0 and 9007199254740991);

drop function attendance_private.upsert_payroll_settings(uuid, numeric, numeric);
create function attendance_private.upsert_payroll_settings(
  p_tenant_id uuid, p_normal_hours numeric, p_shift_hours numeric, p_leave_grace_minutes integer,
  p_leave_deduction_minor bigint
) returns jsonb language plpgsql security definer set search_path = '' as $f$
begin
  if p_tenant_id is null then
    raise exception using errcode = '22004', message = 'tenant is required';
  end if;
  insert into public.payroll_settings (tenant_id, normal_hours, shift_duration_hours, leave_grace_minutes,
    leave_deduction_per_hour_minor)
  values (p_tenant_id, coalesce(p_normal_hours, 0), coalesce(nullif(p_shift_hours, 0), 9),
    coalesce(p_leave_grace_minutes, 15), coalesce(p_leave_deduction_minor, 0))
  on conflict (tenant_id) do update
    set normal_hours = excluded.normal_hours,
        shift_duration_hours = excluded.shift_duration_hours,
        leave_grace_minutes = case when p_leave_grace_minutes is null
          then public.payroll_settings.leave_grace_minutes else excluded.leave_grace_minutes end,
        leave_deduction_per_hour_minor = case when p_leave_deduction_minor is null
          then public.payroll_settings.leave_deduction_per_hour_minor else excluded.leave_deduction_per_hour_minor end,
        updated_at = now();
  return attendance_private.get_payroll_settings(p_tenant_id);
end $f$;

create or replace function attendance_private.get_payroll_settings(p_tenant_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $f$
  select jsonb_build_object(
    'normalHours', coalesce(ps.normal_hours, 0),
    'shiftDurationHours', coalesce(ps.shift_duration_hours, 9),
    'leaveGraceMinutes', coalesce(ps.leave_grace_minutes, 15),
    'leaveDeductionPerHourMinor', coalesce(ps.leave_deduction_per_hour_minor, 0))
  from (select 1) one
  left join public.payroll_settings ps on ps.tenant_id = p_tenant_id;
$f$;

-- Same as 20261006184000 plus the leave deduction: per closed leave in range, minutes away beyond the
-- grace, priced per hour (rounded to a minor unit per member).
create or replace function attendance_private.payroll(p_tenant_id uuid, p_from date, p_to date)
returns setof jsonb language sql stable security definer set search_path='' as $f$
  with cand as (
    select membership_id from public.employee_compensation where tenant_id = p_tenant_id
    union
    select membership_id from public.attendance_entries
      where tenant_id = p_tenant_id and clock_out is not null
        and clock_in >= p_from and clock_in < (p_to + 1)
    union
    select membership_id from public.employee_adjustments
      where tenant_id = p_tenant_id and effective_date between p_from and p_to
  ),
  worked as (
    select membership_id, sum(extract(epoch from (clock_out - clock_in)) / 60.0) as minutes
    from public.attendance_entries
    where tenant_id = p_tenant_id and clock_out is not null
      and clock_in >= p_from and clock_in < (p_to + 1)
    group by membership_id
  ),
  adj as (
    select membership_id,
      coalesce(sum(amount_minor) filter (where type = 'bonus'), 0) as bonus_minor,
      coalesce(sum(amount_minor) filter (where type = 'deduction'), 0) as deduction_minor
    from public.employee_adjustments
    where tenant_id = p_tenant_id and effective_date between p_from and p_to
    group by membership_id
  ),
  leave_cfg as (
    select coalesce((select leave_grace_minutes from public.payroll_settings where tenant_id = p_tenant_id), 15) as grace,
           coalesce((select leave_deduction_per_hour_minor from public.payroll_settings where tenant_id = p_tenant_id), 0) as rate
  ),
  leave_over as (
    select e.membership_id,
      sum(greatest(0, floor(extract(epoch from (e.returned_at - e.left_at)) / 60) - lc.grace)) as over_minutes
    from public.staff_leave_entries e cross join leave_cfg lc
    where e.tenant_id = p_tenant_id and e.returned_at is not null
      and e.left_at >= p_from and e.left_at < (p_to + 1)
    group by e.membership_id
  ),
  leave_ded as (
    select lo.membership_id, lo.over_minutes,
      round(lo.over_minutes / 60.0 * lc.rate)::bigint as amount_minor
    from leave_over lo cross join leave_cfg lc
  )
  select jsonb_build_object(
    'membershipId', c.membership_id,
    'memberDisplayName', ui.display_name,
    'memberEmail', ui.primary_email,
    'workedMinutes', round(coalesce(w.minutes, 0))::int,
    'workedHours', round(coalesce(w.minutes, 0) / 60.0, 2),
    'workedDays', round((coalesce(w.minutes, 0) / 60.0) / nullif(ps.shift, 0), 1),
    'normalHours', ps.effective_normal,
    'overtimeHours', ps.overtime_hours,
    'baseSalaryMinor', coalesce(comp.base_salary_minor, 0),
    'overtimeRateMinor', coalesce(comp.overtime_rate_minor, 0),
    'overtimeAmountMinor', ps.overtime_amount_minor,
    'bonusMinor', coalesce(a.bonus_minor, 0),
    'deductionMinor', coalesce(a.deduction_minor, 0),
    'leaveOverMinutes', coalesce(ld.over_minutes, 0)::int,
    'leaveDeductionMinor', coalesce(ld.amount_minor, 0),
    'netPayMinor', coalesce(comp.base_salary_minor, 0) + ps.overtime_amount_minor
       + coalesce(a.bonus_minor, 0) - coalesce(a.deduction_minor, 0) - coalesce(ld.amount_minor, 0),
    'currency', coalesce(comp.currency, t.default_currency)
  )
  from cand c
  join public.memberships m on m.tenant_id = p_tenant_id and m.id = c.membership_id
  join public.tenants t on t.id = p_tenant_id
  left join public.user_identities ui on ui.id = m.user_identity_id
  left join public.employee_compensation comp
    on comp.tenant_id = p_tenant_id and comp.membership_id = c.membership_id
  left join worked w on w.membership_id = c.membership_id
  left join adj a on a.membership_id = c.membership_id
  left join leave_ded ld on ld.membership_id = c.membership_id
  cross join lateral (
    select
      coalesce((select shift_duration_hours from public.payroll_settings where tenant_id = p_tenant_id), 9) as shift,
      greatest(coalesce(nullif(comp.normal_hours, 0),
        (select normal_hours from public.payroll_settings where tenant_id = p_tenant_id), 0), 0) as effective_normal
  ) base
  cross join lateral (
    select
      base.shift as shift,
      base.effective_normal as effective_normal,
      round(greatest(0, coalesce(w.minutes, 0) / 60.0 - base.effective_normal), 2) as overtime_hours
  ) oth
  cross join lateral (
    select
      oth.shift as shift,
      oth.effective_normal as effective_normal,
      oth.overtime_hours as overtime_hours,
      round(oth.overtime_hours * coalesce(comp.overtime_rate_minor, 0))::bigint as overtime_amount_minor
  ) ps
  order by coalesce(comp.base_salary_minor, 0) + ps.overtime_amount_minor
    + coalesce(a.bonus_minor, 0) - coalesce(a.deduction_minor, 0) - coalesce(ld.amount_minor, 0) desc,
    ui.display_name nulls last, c.membership_id;
$f$;

grant create on schema attendance_private to attendance_writer;
alter function attendance_private.upsert_payroll_settings(uuid, numeric, numeric, integer, bigint) owner to attendance_writer;
revoke create on schema attendance_private from attendance_writer;
revoke all on function attendance_private.upsert_payroll_settings(uuid, numeric, numeric, integer, bigint) from public;

-- ---------------------------------------------------------------------------------------------------
-- 7. Backup log.
create table public.backup_runs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  trigger text not null check (trigger in ('manual', 'automatic')),
  started_at timestamptz not null,
  finished_at timestamptz not null,
  ok boolean not null,
  file_name text check (file_name is null or length(file_name) between 1 and 300),
  size_bytes bigint check (size_bytes is null or size_bytes >= 0),
  error text check (error is null or length(error) between 1 and 1000),
  actor_membership_id uuid,
  constraint backup_runs_ok_file check (not ok or file_name is not null),
  constraint backup_runs_actor_fk foreign key (tenant_id, actor_membership_id)
    references public.memberships (tenant_id, id) on delete set null
);
create index backup_runs_recent on public.backup_runs (tenant_id, started_at desc);

create function settings_private.record_backup_run(
  p_tenant uuid, p_trigger text, p_started timestamptz, p_finished timestamptz, p_ok boolean,
  p_file text, p_size bigint, p_error text, p_actor uuid
) returns void language sql security definer set search_path = '' as $f$
  insert into public.backup_runs (tenant_id, trigger, started_at, finished_at, ok, file_name, size_bytes, error,
    actor_membership_id)
  values (p_tenant, p_trigger, p_started, p_finished, p_ok, p_file, p_size, left(p_error, 1000), p_actor);
$f$;

create function settings_private.recent_backup_runs(p_tenant uuid)
returns jsonb language sql stable security definer set search_path = '' as $f$
  select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'trigger', b.trigger,
      'startedAt', b.started_at, 'finishedAt', b.finished_at, 'ok', b.ok, 'fileName', b.file_name,
      'sizeBytes', b.size_bytes, 'error', b.error) order by b.started_at desc), '[]'::jsonb)
  from (select * from public.backup_runs where tenant_id = p_tenant order by started_at desc limit 20) b
$f$;

grant create on schema public, settings_private to settings_writer;
alter table public.backup_runs owner to settings_writer;
alter function settings_private.record_backup_run(uuid, text, timestamptz, timestamptz, boolean, text, bigint, text, uuid)
  owner to settings_writer;
alter function settings_private.recent_backup_runs(uuid) owner to settings_writer;
revoke create on schema public, settings_private from settings_writer;
alter table public.backup_runs enable row level security;
create policy settings_writer_all on public.backup_runs for all to settings_writer using (true) with check (true);
revoke all on table public.backup_runs from public;

-- ---------------------------------------------------------------------------------------------------
-- Grants for the new functions: service_role only.
do $block$
declare f text;
begin
  foreach f in array array[
    'staff_private.record_pos_approval(uuid, uuid, text, uuid, uuid, boolean)',
    'staff_private.pos_approval_locked(uuid, uuid)',
    'staff_private.use_pos_approval(uuid, uuid, text, text)',
    'attendance_private.upsert_payroll_settings(uuid, numeric, numeric, integer, bigint)',
    'settings_private.record_backup_run(uuid, text, timestamptz, timestamptz, boolean, text, bigint, text, uuid)',
    'settings_private.recent_backup_runs(uuid)'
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
  foreach f in array array['public.pos_approvals', 'public.backup_runs'] loop
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on table %s from anon', f);
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format('revoke all on table %s from authenticated', f);
    end if;
  end loop;
end;
$block$;
