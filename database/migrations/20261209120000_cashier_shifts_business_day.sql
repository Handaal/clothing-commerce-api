-- Cashier shifts and the business day (SDK 0.70). Owner decisions, 2026-12-09:
--
--  1. A cash drawer shift belongs to the CASHIER (their account), not to the till, as in the Modar cafe POS.
--     Each signed-in cashier opens their own shift with an opening count and ends it with a blind count.
--     The cash a shift should hold is what that cashier took in cash while it was open: their POS sales
--     (orders.actor_membership_id, which is also the offline grant's operator for offline sales), the
--     customer balances they took in cash at a till, minus the cash refunds on returns they made at a till.
--     A cashier has at most one open shift. The till a shift was opened on is still recorded.
--
--  2. The business day. tenants.business_day_start_hour (0-23, default 0 = midnight) is when a shop day
--     starts; a day is the 24 hours from that hour in the tenant's time zone (Modar's business_day_start).
--     Every report period is read in business days (resolve_period), and the daily, sales and insights
--     reports group sales into business days. Edited with the business settings (settings.manage).
--
--  3. A shift must end with its business day. A shift still open after the end of the business day it
--     started in is reported as overdue (the POS stops selling until the cashier counts and ends it). If
--     it is never ended, the cashier's next shift closes it "without a count" at that day's end (or at the
--     new opening, if that is earlier); a late count sent afterwards is still recorded.

-- ---------------------------------------------------------------------------------------------------
-- 1. The business day start hour.
alter table public.tenants
  add column business_day_start_hour smallint not null default 0,
  add constraint tenants_business_day_start_hour_range check (business_day_start_hour between 0 and 23);
comment on column public.tenants.business_day_start_hour is
  'Hour (0-23, tenant time zone) a business day starts; a day is the 24 hours from it. 0 = calendar day.';

create or replace function settings_private.business_json(t public.tenants) returns jsonb
language sql stable set search_path = '' as $f$
  select jsonb_build_object('id', t.id, 'slug', t.slug, 'normalizedSlug', t.normalized_slug,
    'displayName', t.display_name, 'legalName', t.legal_name, 'status', t.status,
    'onboardingState', t.onboarding_state, 'defaultLocale', t.default_locale,
    'defaultTimezone', t.default_timezone, 'defaultCurrency', t.default_currency,
    'countryCode', t.country_code, 'contactEmail', t.contact_email, 'contactPhone', t.contact_phone,
    'taxIdentifier', t.tax_identifier, 'lowStockThreshold', t.low_stock_threshold,
    'businessDayStartHour', t.business_day_start_hour,
    'receipt', t.receipt_design,
    'createdAt', t.created_at, 'updatedAt', t.updated_at)
$f$;

create or replace function settings_private.write_business(p_tenant uuid, p_actor uuid, p_key text, p_input jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $f$
declare v_intent jsonb; v_replay jsonb; v_cur public.tenants; v_row public.tenants;
begin
  if p_tenant is null or p_actor is null then raise exception using errcode = '22023', message = 'invalid business command'; end if;
  perform settings_private.only_keys(p_input, array['displayName', 'legalName', 'contactEmail',
    'contactPhone', 'defaultTimezone', 'countryCode', 'taxIdentifier', 'defaultCurrency', 'lowStockThreshold',
    'businessDayStartHour', 'receipt']);
  if p_input ? 'receipt' and pg_catalog.jsonb_typeof(p_input -> 'receipt') <> 'object' then
    raise exception using errcode = '22023', message = 'invalid receipt design';
  end if;
  -- Nested checks so the integer cast only ever sees 1-4 plain digits (SQL OR does not short-circuit).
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
    receipt_design = case when p_input ? 'receipt' then p_input -> 'receipt' else receipt_design end,
    updated_at = clock_timestamp()
  where id = p_tenant returning * into v_row;
  return settings_private.record(p_tenant, p_key, v_intent, settings_private.business_json(v_row));
end;
$f$;

-- Every report period is a run of business days: [from + start hour, to + 1 day + start hour) local.
create or replace function reporting_private.resolve_period(p_tenant uuid, p_from date, p_to date)
returns table(tz text, from_ts timestamptz, to_ts timestamptz)
language plpgsql stable security definer set search_path = '' as $f$
declare v_tz text; v_shift interval;
begin
  if p_tenant is null or p_from is null or p_to is null or p_to < p_from then
    raise exception using errcode = '22023', message = 'invalid reporting period';
  end if;
  select default_timezone, pg_catalog.make_interval(hours => business_day_start_hour)
    into v_tz, v_shift from public.tenants where id = p_tenant;
  if v_tz is null then
    raise exception using errcode = 'RP404', message = 'tenant not found';
  end if;
  tz := v_tz;
  from_ts := (p_from::timestamp + v_shift) at time zone v_tz;
  to_ts := ((p_to + 1)::timestamp + v_shift) at time zone v_tz;
  return next;
end;
$f$;

-- ---------------------------------------------------------------------------------------------------
-- 2. Cash drawer shifts belong to the cashier.
drop index public.pos_cash_shifts_one_open;
create unique index pos_cash_shifts_one_open_per_cashier
  on public.pos_cash_shifts (tenant_id, opened_by_membership_id) where closed_at is null;
create index pos_cash_shifts_by_cashier
  on public.pos_cash_shifts (tenant_id, opened_by_membership_id, opened_at desc);
comment on table public.pos_cash_shifts is
  'Cashier cash drawer shifts: opening and closing counts. Expected cash and the difference are derived on read.';

-- When the business day containing p_at ends (the next start hour strictly after it, tenant time zone).
create function cash_drawer_private.business_day_end(p_tenant uuid, p_at timestamptz)
returns timestamptz language sql stable security definer set search_path = '' as $f$
  select ((pg_catalog.date_trunc('day', (p_at at time zone t.default_timezone)
      - pg_catalog.make_interval(hours => t.business_day_start_hour))
    + pg_catalog.make_interval(hours => t.business_day_start_hour) + interval '1 day')
    at time zone t.default_timezone)
  from public.tenants t where t.id = p_tenant
$f$;

-- One shift with the cash it should hold. The window ends at the close, or now while still open.
create or replace function cash_drawer_private.shift_json(p_tenant uuid, p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $f$
declare
  s public.pos_cash_shifts; v_end timestamptz; v_sales bigint; v_sale_count bigint; v_dues bigint;
  v_refunds bigint; v_expected bigint; v_register text; v_branch text; v_day_end timestamptz;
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
      -- The offline till takes balances in cash only; its signed command carries no method.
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

  v_expected := s.opening_cash_minor + v_sales + v_dues - v_refunds;
  select display_name into v_register from public.registers where tenant_id = p_tenant and id = s.register_id;
  select display_name into v_branch from public.branches where tenant_id = p_tenant and id = s.branch_id;

  return jsonb_build_object(
    'id', s.id,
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
    'expectedCashMinor', v_expected,
    'differenceMinor', case when s.counted_cash_minor is null then null else s.counted_cash_minor - v_expected end);
end $f$;

create or replace function cash_drawer_private.open_shift(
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
  perform pg_advisory_xact_lock(hashtextextended('cash-shift:' || p_tenant::text || ':' || p_operator::text, 0));

  select * into old from public.pos_cash_shifts where tenant_id = p_tenant and id = p_id;
  if found then
    -- Exact replay of the same opening is answered with the shift; anything else is a conflict.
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
  -- This cashier's older shift that was never ended here ends, uncounted, at the end of its business day
  -- (or when the new shift starts, if that is earlier).
  update public.pos_cash_shifts
    set closed_at = greatest(opened_at, least(p_opened_at, cash_drawer_private.business_day_end(p_tenant, opened_at))),
      updated_at = now()
    where tenant_id = p_tenant and opened_by_membership_id = p_operator and closed_at is null;
  perform set_config('cash_drawer_private.allow_write', 'off', true);

  insert into public.pos_cash_shifts (
    id, tenant_id, branch_id, register_id, currency, opened_at, opened_by_membership_id,
    opening_cash_minor, opening_note, recorded_by_membership_id
  ) values (
    p_id, p_tenant, p_branch, p_register, p_currency, p_opened_at, p_operator, p_opening, v_note, p_actor
  );
  return cash_drawer_private.shift_json(p_tenant, p_id);
end $f$;

-- The shift is the cashier's: it may be ended on any till the caller can sell on (p_register is the till
-- the API authorized), by the cashier or by a colleague counting for them.
create or replace function cash_drawer_private.close_shift(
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
  select * into s from public.pos_cash_shifts where tenant_id = p_tenant and id = p_id;
  if not found then
    raise exception using errcode = 'CS404', message = 'cash shift not found';
  end if;
  perform pg_advisory_xact_lock(
    hashtextextended('cash-shift:' || p_tenant::text || ':' || s.opened_by_membership_id::text, 0));
  select * into s from public.pos_cash_shifts where tenant_id = p_tenant and id = p_id for update;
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

-- Shifts that started in the period (business days), newest first, at most 500; optionally one cashier.
drop function cash_drawer_private.report_cash_shifts(uuid, date, date, uuid);
create function cash_drawer_private.report_cash_shifts(
  p_tenant uuid, p_from date, p_to date, p_register uuid, p_cashier uuid
) returns jsonb language plpgsql stable security definer set search_path = '' as $f$
declare v_tz text; v_shift interval; v_from timestamptz; v_to timestamptz; v_shifts jsonb;
begin
  if p_tenant is null or p_from is null or p_to is null or p_to < p_from or p_to - p_from > 365 then
    raise exception using errcode = '22023', message = 'invalid reporting period';
  end if;
  select default_timezone, pg_catalog.make_interval(hours => business_day_start_hour)
    into v_tz, v_shift from public.tenants where id = p_tenant;
  if v_tz is null then raise exception using errcode = 'RP404', message = 'tenant not found'; end if;
  v_from := (p_from::timestamp + v_shift) at time zone v_tz;
  v_to := ((p_to + 1)::timestamp + v_shift) at time zone v_tz;
  select coalesce(jsonb_agg(cash_drawer_private.shift_json(p_tenant, x.id) order by x.opened_at desc, x.id), '[]'::jsonb)
  into v_shifts
  from (
    select id, opened_at from public.pos_cash_shifts
    where tenant_id = p_tenant and opened_at >= v_from and opened_at < v_to
      and (p_register is null or register_id = p_register)
      and (p_cashier is null or opened_by_membership_id = p_cashier)
    order by opened_at desc, id limit 500
  ) x;
  return jsonb_build_object(
    'period', jsonb_build_object('timezone', v_tz, 'fromInclusive', cash_drawer_private.iso(v_from),
      'toExclusive', cash_drawer_private.iso(v_to)),
    'shifts', v_shifts);
end $f$;

-- The cashier's current open shift, if any (lets a till that lost its local copy pick it back up, and a
-- cashier who signs in on another till carry on with the same shift).
drop function cash_drawer_private.current_shift(uuid, uuid);
create function cash_drawer_private.current_shift(p_tenant uuid, p_cashier uuid)
returns jsonb language sql stable security definer set search_path = '' as $f$
  select cash_drawer_private.shift_json(p_tenant, s.id) from public.pos_cash_shifts s
  where s.tenant_id = p_tenant and s.opened_by_membership_id = p_cashier and s.closed_at is null
  order by s.opened_at desc limit 1
$f$;

grant create on schema public, cash_drawer_private to cash_drawer_writer;
alter function cash_drawer_private.business_day_end(uuid, timestamptz) owner to cash_drawer_writer;
alter function cash_drawer_private.report_cash_shifts(uuid, date, date, uuid, uuid) owner to cash_drawer_writer;
alter function cash_drawer_private.current_shift(uuid, uuid) owner to cash_drawer_writer;
revoke create on schema public, cash_drawer_private from cash_drawer_writer;

do $block$
declare f text;
begin
  foreach f in array array[
    'cash_drawer_private.business_day_end(uuid, timestamptz)',
    'cash_drawer_private.report_cash_shifts(uuid, date, date, uuid, uuid)',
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
    execute 'grant execute on function cash_drawer_private.report_cash_shifts(uuid, date, date, uuid, uuid) to service_role';
    execute 'grant execute on function cash_drawer_private.current_shift(uuid, uuid) to service_role';
  end if;
end;
$block$;

-- ---------------------------------------------------------------------------------------------------
-- 3. Reports group sales into business days. The bodies below are the current definitions (from
-- 20261126120000/20261128170000, 20261128120000 and 20261129140000) with one change each: local times are
-- moved back by the business day start hour before they are grouped into a day (clock hours are unchanged).

CREATE OR REPLACE FUNCTION reporting_private.report_sales(p_tenant uuid, p_from date, p_to date, p_view text, p_bucket text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_shift interval; v_tz text; v_from timestamptz; v_to timestamptz; v_items jsonb;
begin
  if p_view not in ('trend', 'channel', 'brand', 'pos_branch', 'pos_register', 'pos_operator') then
    raise exception using errcode = '22023', message = 'invalid sales view';
  end if;
  if p_view = 'trend' and coalesce(p_bucket, 'day') not in ('day', 'week', 'month') then
    raise exception using errcode = '22023', message = 'invalid trend bucket';
  end if;
  select tz, from_ts, to_ts into v_tz, v_from, v_to from reporting_private.resolve_period(p_tenant, p_from, p_to);
  -- Business day (20261209120000): a day starts at the tenant's business_day_start_hour, so local
  -- times are moved back by that many hours before they are grouped into days.
  select pg_catalog.make_interval(hours => business_day_start_hour) into v_shift from public.tenants where id = p_tenant;

  if p_view = 'trend' then
    v_items := coalesce((
      select jsonb_agg(jsonb_build_object('bucketStart', bucket, 'currency', currency,
        'grossSalesMinor', gross, 'discountsMinor', disc, 'netSalesMinor', net, 'orderCount', cnt)
        order by bucket, currency)
      from (
        select pg_catalog.to_char(pg_catalog.date_trunc(coalesce(p_bucket, 'day'), ((placed_at at time zone v_tz) - v_shift)), 'YYYY-MM-DD') bucket,
          currency, sum(gross_subtotal_minor) gross, sum(discount_total_minor) disc, sum(total_minor - delivery_fee_minor) net, count(*) cnt
        from public.orders
        where tenant_id = p_tenant and status = 'placed' and placed_at >= v_from and placed_at < v_to
        group by 1, currency) s), '[]'::jsonb);
  elsif p_view = 'channel' then
    v_items := coalesce((
      select jsonb_agg(jsonb_build_object('channel', channel, 'currency', currency,
        'grossSalesMinor', gross, 'discountsMinor', disc, 'netSalesMinor', net, 'orderCount', cnt)
        order by channel, currency)
      from (select channel, currency, sum(gross_subtotal_minor) gross, sum(discount_total_minor) disc,
        sum(total_minor - delivery_fee_minor) net, count(*) cnt
        from public.orders where tenant_id = p_tenant and status = 'placed' and placed_at >= v_from and placed_at < v_to
        group by channel, currency) s), '[]'::jsonb);
  elsif p_view = 'brand' then
    -- Per-line attribution: each line counts toward its own product brand. The order discount is
    -- shared across its lines pro rata to line totals (net excludes delivery fees, as elsewhere).
    v_items := coalesce((
      select jsonb_agg(jsonb_build_object('brandId', brand_id, 'brandName', brand_name, 'currency', currency,
        'grossSalesMinor', gross, 'discountsMinor', disc, 'netSalesMinor', gross - disc,
        'orderCount', cnt, 'itemsSold', items)
        order by brand_name, currency)
      from (select l.brand_id, b.display_name brand_name, o.currency,
        sum(l.line_total_minor)::bigint gross,
        sum(case when o.gross_subtotal_minor > 0
          then pg_catalog.round(o.discount_total_minor::numeric * l.line_total_minor / o.gross_subtotal_minor)
          else 0 end)::bigint disc,
        count(distinct o.id) cnt, sum(l.quantity)::bigint items
        from public.order_lines l
        join public.orders o on o.tenant_id = l.tenant_id and o.id = l.order_id
        join public.brands b on b.tenant_id = l.tenant_id and b.id = l.brand_id
        where o.tenant_id = p_tenant and o.status = 'placed' and o.placed_at >= v_from and o.placed_at < v_to
        group by l.brand_id, b.display_name, o.currency) s), '[]'::jsonb);
  elsif p_view = 'pos_branch' then
    v_items := coalesce((
      select jsonb_agg(jsonb_build_object('branchId', branch_id, 'branchName', branch_name, 'currency', currency,
        'grossSalesMinor', gross, 'discountsMinor', disc, 'netSalesMinor', net, 'orderCount', cnt)
        order by branch_name, currency)
      from (select o.branch_id, br.display_name branch_name, o.currency, sum(o.gross_subtotal_minor) gross,
        sum(o.discount_total_minor) disc, sum(o.total_minor - o.delivery_fee_minor) net, count(*) cnt
        from public.orders o join public.branches br on br.tenant_id = o.tenant_id and br.id = o.branch_id
        where o.tenant_id = p_tenant and o.channel = 'pos' and o.status = 'placed'
          and o.placed_at >= v_from and o.placed_at < v_to
        group by o.branch_id, br.display_name, o.currency) s), '[]'::jsonb);
  elsif p_view = 'pos_register' then
    v_items := coalesce((
      select jsonb_agg(jsonb_build_object('registerId', register_id, 'registerName', register_name,
        'branchId', branch_id, 'currency', currency,
        'grossSalesMinor', gross, 'discountsMinor', disc, 'netSalesMinor', net, 'orderCount', cnt)
        order by register_name, currency)
      from (select o.register_id, rg.display_name register_name, o.branch_id, o.currency,
        sum(o.gross_subtotal_minor) gross, sum(o.discount_total_minor) disc, sum(o.total_minor - o.delivery_fee_minor) net, count(*) cnt
        from public.orders o join public.registers rg on rg.tenant_id = o.tenant_id and rg.id = o.register_id
        where o.tenant_id = p_tenant and o.channel = 'pos' and o.status = 'placed'
          and o.placed_at >= v_from and o.placed_at < v_to
        group by o.register_id, rg.display_name, o.branch_id, o.currency) s), '[]'::jsonb);
  else -- pos_operator: operator/staff is only reliably attributed for POS.
    v_items := coalesce((
      select jsonb_agg(jsonb_build_object('membershipId', actor_membership_id, 'operatorName', operator_name,
        'currency', currency, 'grossSalesMinor', gross, 'discountsMinor', disc, 'netSalesMinor', net, 'orderCount', cnt)
        order by coalesce(operator_name, ''), currency)
      from (select o.actor_membership_id, ui.display_name operator_name, o.currency,
        sum(o.gross_subtotal_minor) gross, sum(o.discount_total_minor) disc, sum(o.total_minor - o.delivery_fee_minor) net, count(*) cnt
        from public.orders o
        left join public.memberships m on m.tenant_id = o.tenant_id and m.id = o.actor_membership_id
        left join public.user_identities ui on ui.id = m.user_identity_id
        where o.tenant_id = p_tenant and o.channel = 'pos' and o.status = 'placed'
          and o.placed_at >= v_from and o.placed_at < v_to
        group by o.actor_membership_id, ui.display_name, o.currency) s), '[]'::jsonb);
  end if;

  return jsonb_build_object('period', reporting_private.period_json(v_tz, v_from, v_to),
    'view', p_view, 'bucket', case when p_view = 'trend' then coalesce(p_bucket, 'day') else null end,
    'items', v_items);
end;
$function$;

CREATE OR REPLACE FUNCTION reporting_private.report_insights(p_tenant uuid, p_from date, p_to date, p_low_stock integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_shift interval; v_tz text; v_from timestamptz; v_to timestamptz; v_currency text;
  v_sales jsonb; v_payments jsonb; v_hours jsonb; v_weekdays jsonb; v_categories jsonb;
  v_customers jsonb; v_top_customers jsonb; v_online jsonb; v_online_money jsonb;
  v_cancellations jsonb; v_stock jsonb; v_stock_value jsonb; v_balances jsonb;
begin
  if p_low_stock is null or p_low_stock not between 1 and 1000 then
    raise exception using errcode = '22023', message = 'invalid low stock threshold';
  end if;
  select tz, from_ts, to_ts into v_tz, v_from, v_to from reporting_private.resolve_period(p_tenant, p_from, p_to);
  -- Business day (20261209120000): a day starts at the tenant's business_day_start_hour, so local
  -- times are moved back by that many hours before they are grouped into days.
  select pg_catalog.make_interval(hours => business_day_start_hour) into v_shift from public.tenants where id = p_tenant;
  select default_currency into v_currency from public.tenants where id = p_tenant;

  -- Sales totals with units, delivery fees and estimated cost of goods / gross profit.
  with o as (
    select id, currency, total_minor - delivery_fee_minor net, delivery_fee_minor fee
    from public.orders
    where tenant_id = p_tenant and status = 'placed' and placed_at >= v_from and placed_at < v_to
  ), l as (
    select o.currency, ol.quantity qty,
      ol.line_total_minor - coalesce((select sum(a.discount_minor) from public.order_line_adjustments a
        where a.tenant_id = ol.tenant_id and a.order_line_id = ol.id), 0) line_net,
      v.unit_cost_minor cost
    from o
    join public.order_lines ol on ol.tenant_id = p_tenant and ol.order_id = o.id
    left join public.product_variants v on v.tenant_id = ol.tenant_id and v.id = ol.variant_id
  ), lt as (
    select currency, sum(qty) units,
      coalesce(sum(qty * cost) filter (where cost is not null), 0) cogs,
      coalesce(sum(line_net) filter (where cost is not null), 0) net_with_cost,
      coalesce(sum(qty) filter (where cost is null), 0) units_no_cost,
      coalesce(sum(line_net) filter (where cost is null), 0) net_no_cost
    from l group by currency
  ), ot as (
    select currency, count(*) cnt, sum(net) net, sum(fee) fees from o group by currency
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'currency', ot.currency, 'orderCount', ot.cnt, 'netSalesMinor', ot.net,
      'deliveryFeesMinor', ot.fees, 'unitsSold', coalesce(lt.units, 0),
      'costOfGoodsMinor', coalesce(lt.cogs, 0),
      'estimatedGrossProfitMinor', coalesce(lt.net_with_cost, 0) - coalesce(lt.cogs, 0),
      'netSalesWithCostMinor', coalesce(lt.net_with_cost, 0),
      'unitsWithoutCost', coalesce(lt.units_no_cost, 0),
      'netSalesWithoutCostMinor', coalesce(lt.net_no_cost, 0)
    ) order by ot.currency), '[]'::jsonb)
  into v_sales
  from ot left join lt on lt.currency = ot.currency;

  -- How customers paid.
  select coalesce(jsonb_agg(jsonb_build_object('currency', currency, 'method', method,
      'amountMinor', amt, 'paymentCount', cnt) order by currency, amt desc, method), '[]'::jsonb)
  into v_payments
  from (
    select p.currency, p.method, sum(p.amount_minor) amt, count(*) cnt
    from public.payments p
    join public.orders o on o.tenant_id = p.tenant_id and o.id = p.order_id
    where p.tenant_id = p_tenant and p.status in ('captured', 'refunded')
      and o.status = 'placed' and o.placed_at >= v_from and o.placed_at < v_to
    group by p.currency, p.method
  ) s;

  -- When the shop is busy (tenant-local hour of day and ISO weekday, 1 = Monday).
  select coalesce(jsonb_agg(jsonb_build_object('hour', h, 'currency', currency,
      'orderCount', cnt, 'netSalesMinor', net) order by h, currency), '[]'::jsonb)
  into v_hours
  from (
    select extract(hour from (placed_at at time zone v_tz))::int h, currency, count(*) cnt,
      sum(total_minor - delivery_fee_minor) net
    from public.orders
    where tenant_id = p_tenant and status = 'placed' and placed_at >= v_from and placed_at < v_to
    group by 1, currency
  ) s;

  select coalesce(jsonb_agg(jsonb_build_object('weekday', d, 'currency', currency,
      'orderCount', cnt, 'netSalesMinor', net) order by d, currency), '[]'::jsonb)
  into v_weekdays
  from (
    select extract(isodow from ((placed_at at time zone v_tz) - v_shift))::int d, currency, count(*) cnt,
      sum(total_minor - delivery_fee_minor) net
    from public.orders
    where tenant_id = p_tenant and status = 'placed' and placed_at >= v_from and placed_at < v_to
    group by 1, currency
  ) s;

  -- Sales by category. A product in several categories counts in each; uncategorised products share a
  -- null-category row.
  with l as (
    select o.id order_id, o.currency, ol.product_id, ol.quantity qty,
      ol.line_total_minor - coalesce((select sum(a.discount_minor) from public.order_line_adjustments a
        where a.tenant_id = ol.tenant_id and a.order_line_id = ol.id), 0) line_net
    from public.orders o
    join public.order_lines ol on ol.tenant_id = o.tenant_id and ol.order_id = o.id
    where o.tenant_id = p_tenant and o.status = 'placed' and o.placed_at >= v_from and o.placed_at < v_to
  ), c as (
    select l.*, pc.category_id
    from l left join public.product_categories pc on pc.tenant_id = p_tenant and pc.product_id = l.product_id
  )
  select coalesce(jsonb_agg(jsonb_build_object('categoryId', category_id, 'categoryName', category_name,
      'currency', currency, 'unitsSold', units, 'netSalesMinor', net, 'orderCount', orders)
      order by net desc, category_name nulls last), '[]'::jsonb)
  into v_categories
  from (
    select c.category_id, cat.name category_name, c.currency, sum(c.qty) units, sum(c.line_net) net,
      count(distinct c.order_id) orders
    from c left join public.categories cat on cat.tenant_id = p_tenant and cat.id = c.category_id
    group by c.category_id, cat.name, c.currency
  ) s;

  -- Customers: new vs returning vs walk-in, and the top spenders.
  with po as (
    select id, customer_id, currency, total_minor - delivery_fee_minor net
    from public.orders
    where tenant_id = p_tenant and status = 'placed' and placed_at >= v_from and placed_at < v_to
  ), ids as (
    select distinct customer_id from po where customer_id is not null
  ), firsts as (
    select ids.customer_id,
      (select min(o2.placed_at) from public.orders o2
        where o2.tenant_id = p_tenant and o2.customer_id = ids.customer_id and o2.status = 'placed') first_at
    from ids
  )
  select jsonb_build_object(
      'identifiedCustomers', (select count(*) from ids),
      'newCustomers', (select count(*) from firsts where first_at >= v_from),
      'returningCustomers', (select count(*) from firsts where first_at < v_from),
      'identifiedOrders', (select count(*) from po where customer_id is not null),
      'walkInOrders', (select count(*) from po where customer_id is null)),
    coalesce((
      select jsonb_agg(jsonb_build_object('customerId', customer_id, 'customerName', name,
          'customerPhone', phone, 'currency', currency, 'orderCount', cnt, 'netSalesMinor', net)
          order by net desc, cnt desc, customer_id)
      from (
        select po.customer_id, cu.name, cu.phone, po.currency, count(*) cnt, sum(po.net) net,
          row_number() over (partition by po.currency order by sum(po.net) desc, count(*) desc, po.customer_id) rn
        from po join public.customers cu on cu.tenant_id = p_tenant and cu.id = po.customer_id
        group by po.customer_id, cu.name, cu.phone, po.currency
      ) t where rn <= 10), '[]'::jsonb)
  into v_customers, v_top_customers;

  -- Website orders placed in the period and where they stand now.
  with oo as (
    select o.id, o.status, o.currency,
      (select coalesce(sum(ol.quantity), 0) from public.order_lines ol
        where ol.tenant_id = o.tenant_id and ol.order_id = o.id) ordered,
      (select coalesce(sum(fl.quantity), 0) from public.fulfillment_lines fl
        where fl.tenant_id = o.tenant_id and fl.order_id = o.id) shipped,
      exists (select 1 from public.payments p where p.tenant_id = o.tenant_id and p.order_id = o.id
        and p.method = 'cash_on_delivery' and p.status = 'captured') collected
    from public.orders o
    where o.tenant_id = p_tenant and o.channel = 'online' and o.placed_at >= v_from and o.placed_at < v_to
  )
  select jsonb_build_object(
    'ordersPlaced', count(*),
    'awaitingShipment', count(*) filter (where status = 'placed' and shipped < ordered),
    'shipped', count(*) filter (where status = 'placed' and ordered > 0 and shipped >= ordered),
    'cashCollected', count(*) filter (where status = 'placed' and collected),
    'cancelled', count(*) filter (where status = 'cancelled'))
  into v_online from oo;

  -- Money still to be collected on delivery (current, all open website orders).
  select coalesce(jsonb_agg(jsonb_build_object('currency', currency,
      'codAwaitingCollectionMinor', amt, 'orderCount', cnt) order by currency), '[]'::jsonb)
  into v_online_money
  from (
    select p.currency, sum(p.amount_minor) amt, count(distinct p.order_id) cnt
    from public.payments p
    join public.orders o on o.tenant_id = p.tenant_id and o.id = p.order_id
    where p.tenant_id = p_tenant and p.method = 'cash_on_delivery'
      and p.status in ('pending', 'authorized') and o.status = 'placed'
    group by p.currency
  ) s;

  -- Orders cancelled during the period (by when they were cancelled).
  select coalesce(jsonb_agg(jsonb_build_object('currency', currency, 'channel', channel,
      'cancelledOrderCount', cnt, 'cancelledValueMinor', amt) order by currency, channel), '[]'::jsonb)
  into v_cancellations
  from (
    select currency, channel, count(*) cnt, sum(total_minor - delivery_fee_minor) amt
    from public.orders
    where tenant_id = p_tenant and status = 'cancelled' and cancelled_at >= v_from and cancelled_at < v_to
    group by currency, channel
  ) s;

  -- Current stock health and value.
  with live as (
    select v.id variant_id, v.unit_cost_minor cost,
      coalesce((select sum(b.on_hand_quantity) from public.inventory_balances b
        where b.tenant_id = v.tenant_id and b.variant_id = v.id), 0) on_hand
    from public.product_variants v
    join public.products p on p.tenant_id = v.tenant_id and p.id = v.product_id
    where v.tenant_id = p_tenant and v.status <> 'archived' and p.status <> 'archived'
  )
  select jsonb_build_object(
      'itemsInStock', count(*) filter (where on_hand > 0),
      'outOfStockItems', count(*) filter (where on_hand <= 0),
      'runningLowItems', count(*) filter (where on_hand between 1 and p_low_stock),
      'lowStockThreshold', p_low_stock,
      'unitsOnHand', coalesce(sum(on_hand) filter (where on_hand > 0), 0)),
    coalesce((
      select jsonb_agg(jsonb_build_object('currency', currency, 'retailValueMinor', retail,
          'costValueMinor', cost_value, 'unitsWithoutCost', units_no_cost) order by currency)
      from (
        select vp.currency, sum(live.on_hand * vp.amount_minor) retail,
          coalesce(sum(live.on_hand * live.cost) filter (where live.cost is not null), 0) cost_value,
          coalesce(sum(live.on_hand) filter (where live.cost is null), 0) units_no_cost
        from live
        join public.variant_prices vp on vp.tenant_id = p_tenant and vp.variant_id = live.variant_id
          and vp.status = 'active'
        where live.on_hand > 0
        group by vp.currency
      ) s), '[]'::jsonb)
  into v_stock, v_stock_value
  from live;

  -- Who owes whom (current) and what was bought from suppliers in the period.
  select jsonb_build_object(
    'currency', v_currency,
    'customersOweMinor', coalesce(sum(owed), 0),
    'customersWithBalance', count(*) filter (where owed > 0))
  into v_balances
  from (
    select greatest(0, coalesce(d.total, 0) - coalesce(d.initial_paid, 0) - coalesce(pay.paid, 0)) owed
    from (
      select customer_id, sum(total_minor) total, sum(initial_paid_minor) initial_paid
      from public.customer_sale_debts where tenant_id = p_tenant group by customer_id
    ) d
    left join (
      select customer_id, sum(amount_minor) paid
      from public.customer_payments where tenant_id = p_tenant group by customer_id
    ) pay on pay.customer_id = d.customer_id
  ) c;

  v_balances := v_balances || (
    select jsonb_build_object(
      'suppliersOwedMinor', coalesce(sum(owed), 0),
      'suppliersWithBalance', count(*) filter (where owed > 0))
    from (
      select greatest(0, coalesce(p.total, 0) - coalesce(p.initial_paid, 0) - coalesce(pay.paid, 0)) owed
      from (
        select supplier_id, sum(total_minor) total, sum(initial_paid_minor) initial_paid
        from public.supplier_purchases where tenant_id = p_tenant group by supplier_id
      ) p
      left join (
        select supplier_id, sum(amount_minor) paid
        from public.supplier_payments where tenant_id = p_tenant group by supplier_id
      ) pay on pay.supplier_id = p.supplier_id
    ) s
  ) || (
    select jsonb_build_object(
      'supplierPurchasesMinor', coalesce(sum(total_minor), 0),
      'supplierPurchaseCount', count(*),
      'supplierPaymentsMinor', coalesce(sum(initial_paid_minor), 0) + coalesce((
        select sum(amount_minor) from public.supplier_payments
        where tenant_id = p_tenant and paid_at >= v_from and paid_at < v_to), 0))
    from public.supplier_purchases
    where tenant_id = p_tenant and occurred_at >= v_from and occurred_at < v_to
  ) || jsonb_build_object(
    'customerPaymentsMinor', coalesce((
      select sum(amount_minor) from public.customer_payments
      where tenant_id = p_tenant and paid_at >= v_from and paid_at < v_to), 0));

  return jsonb_build_object(
    'period', reporting_private.period_json(v_tz, v_from, v_to),
    'sales', v_sales,
    'paymentMethods', v_payments,
    'byHour', v_hours,
    'byWeekday', v_weekdays,
    'categories', v_categories,
    'customers', v_customers,
    'topCustomers', v_top_customers,
    'online', v_online,
    'onlineMoney', v_online_money,
    'cancellations', v_cancellations,
    'stock', v_stock,
    'stockValue', v_stock_value,
    'balances', v_balances,
    'inventoryAsOf', reporting_private.iso(pg_catalog.now()));
end;
$function$;

CREATE OR REPLACE FUNCTION reporting_private.report_daily_sales(p_tenant uuid, p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_shift interval; v_tz text; v_from timestamptz; v_to timestamptz; v_currency text; v_days jsonb;
begin
  if p_to - p_from > 365 then
    raise exception using errcode = '22023', message = 'daily report period too long';
  end if;
  select tz, from_ts, to_ts into v_tz, v_from, v_to from reporting_private.resolve_period(p_tenant, p_from, p_to);
  -- Business day (20261209120000): a day starts at the tenant's business_day_start_hour, so local
  -- times are moved back by that many hours before they are grouped into days.
  select pg_catalog.make_interval(hours => business_day_start_hour) into v_shift from public.tenants where id = p_tenant;
  select default_currency into v_currency from public.tenants where id = p_tenant;

  with o as (
    select id, currency, channel, customer_id, (placed_at at time zone v_tz) local_ts,
      ((placed_at at time zone v_tz) - v_shift)::date d, total_minor - delivery_fee_minor net, delivery_fee_minor fee
    from public.orders
    where tenant_id = p_tenant and status = 'placed' and placed_at >= v_from and placed_at < v_to
  ), l as (
    select o.d, o.currency, ol.product_id, ol.product_name_snapshot pname, ol.quantity qty,
      ol.line_total_minor gross,
      coalesce((select sum(a.discount_minor) from public.order_line_adjustments a
        where a.tenant_id = ol.tenant_id and a.order_line_id = ol.id), 0) disc,
      v.unit_cost_minor cost
    from o
    join public.order_lines ol on ol.tenant_id = p_tenant and ol.order_id = o.id
    left join public.product_variants v on v.tenant_id = ol.tenant_id and v.id = ol.variant_id
  ), ot as (
    select d, currency, count(*) cnt,
      count(*) filter (where channel = 'pos') pos_cnt,
      count(*) filter (where channel = 'online') online_cnt,
      count(distinct customer_id) customers,
      sum(net) net, sum(fee) fees,
      min(local_ts) first_ts, max(local_ts) last_ts
    from o group by d, currency
  ), lt as (
    select d, currency, sum(qty) units, sum(gross) gross, sum(disc) disc,
      coalesce(sum(qty * cost) filter (where cost is not null), 0) cogs,
      coalesce(sum(gross - disc) filter (where cost is not null), 0) net_with_cost,
      coalesce(sum(qty) filter (where cost is null), 0) units_no_cost
    from l group by d, currency
  ), peak as (
    select distinct on (d, currency) d, currency, h, cnt
    from (
      select d, currency, extract(hour from local_ts)::int h, count(*) cnt
      from o group by d, currency, 3
    ) x
    order by d, currency, cnt desc, h
  ), pay as (
    select o.d, o.currency, jsonb_agg(jsonb_build_object('method', s.method, 'amountMinor', s.amt)
      order by s.amt desc, s.method) methods
    from (
      select o.d, p.currency, p.method, sum(p.amount_minor) amt
      from public.payments p
      join o on o.id = p.order_id
      where p.tenant_id = p_tenant and p.status in ('captured', 'refunded')
      group by o.d, p.currency, p.method
    ) s
    join (select distinct d, currency from o) o on o.d = s.d and o.currency = s.currency
    group by o.d, o.currency
  ), top as (
    select d, currency, jsonb_agg(jsonb_build_object('productId', product_id, 'productName', pname,
      'unitsSold', units, 'netSalesMinor', net) order by rn) items
    from (
      select d, currency, product_id, max(pname) pname, sum(qty) units, sum(gross - disc) net,
        row_number() over (partition by d, currency order by sum(qty) desc, sum(gross - disc) desc, max(pname)) rn
      from l group by d, currency, product_id
    ) x
    where rn <= 5
    group by d, currency
  ), ret as (
    select ((r.created_at at time zone v_tz) - v_shift)::date d, r.currency,
      count(*) returns_cnt, coalesce(sum(r.amount_minor), 0) refunds, coalesce(sum(u.units), 0) units
    from public.returns r
    left join lateral (
      select sum(rl.quantity) units from public.return_lines rl
      where rl.tenant_id = p_tenant and rl.return_id = r.id
    ) u on true
    where r.tenant_id = p_tenant and r.created_at >= v_from and r.created_at < v_to
    group by 1, r.currency
  ), keys as (
    select d, currency from ot
    union select d, currency from ret
    union
    select g::date, v_currency from pg_catalog.generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') g
    where not exists (select 1 from ot where ot.d = g::date)
      and not exists (select 1 from ret where ret.d = g::date)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'date', pg_catalog.to_char(k.d, 'YYYY-MM-DD'),
      'currency', k.currency,
      'orderCount', coalesce(ot.cnt, 0),
      'posOrderCount', coalesce(ot.pos_cnt, 0),
      'onlineOrderCount', coalesce(ot.online_cnt, 0),
      'customerCount', coalesce(ot.customers, 0),
      'unitsSold', coalesce(lt.units, 0),
      'grossSalesMinor', coalesce(lt.gross, 0),
      'discountsMinor', coalesce(lt.disc, 0),
      'netSalesMinor', coalesce(ot.net, 0),
      'deliveryFeesMinor', coalesce(ot.fees, 0),
      'averageOrderMinor', case when coalesce(ot.cnt, 0) = 0 then 0 else (ot.net / ot.cnt)::bigint end,
      'estimatedGrossProfitMinor', coalesce(lt.net_with_cost, 0) - coalesce(lt.cogs, 0),
      'unitsWithoutCost', coalesce(lt.units_no_cost, 0),
      'returnCount', coalesce(ret.returns_cnt, 0),
      'returnedUnits', coalesce(ret.units, 0),
      'refundsMinor', coalesce(ret.refunds, 0),
      'peakHour', peak.h,
      'firstSaleAt', case when ot.first_ts is null then null else pg_catalog.to_char(ot.first_ts, 'HH24:MI') end,
      'lastSaleAt', case when ot.last_ts is null then null else pg_catalog.to_char(ot.last_ts, 'HH24:MI') end,
      'paymentMethods', coalesce(pay.methods, '[]'::jsonb),
      'topItems', coalesce(top.items, '[]'::jsonb)
    ) order by k.d, k.currency), '[]'::jsonb)
  into v_days
  from keys k
  left join ot on ot.d = k.d and ot.currency = k.currency
  left join lt on lt.d = k.d and lt.currency = k.currency
  left join peak on peak.d = k.d and peak.currency = k.currency
  left join pay on pay.d = k.d and pay.currency = k.currency
  left join top on top.d = k.d and top.currency = k.currency
  left join ret on ret.d = k.d and ret.currency = k.currency;

  return jsonb_build_object(
    'period', reporting_private.period_json(v_tz, v_from, v_to),
    'days', v_days);
end;
$function$;

