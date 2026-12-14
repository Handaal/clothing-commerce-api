-- Shop operations fixes from the role audit (2026-12-13).
--
--  1. Payroll: a salary is for one month, so a shorter period gets its share of it, counted only over the
--     days the person was employed. Before, any range (even one day) charged a whole month, also for people
--     who joined later or had left.
--  2. Returns on sales with a balance (installments): what is returned first comes off what the customer
--     still owes; only the rest is handed back, including money they paid towards the balance later.
--  3. Refused deliveries: a shipped cash-on-delivery order nobody paid for can be closed, its stock put
--     back (or not), and its payment cancelled.
--  4. Cash taken out of a drawer can never be more than the drawer holds.
--  5. A discount approval covers the amount the manager saw, not whatever is added to the sale later.
--  6. Courier name and tracking number of a shipped order.
--  7. Shop expenses (rent, electricity, bags), so profit can be worked out after them.
--  8. An activity report of the things an owner must be able to check, read from the records themselves.
--  9. Website: a customer can cancel an order nobody has confirmed yet.
--
-- CREATE OR REPLACE keeps each function's owner and grants. Existing rows are not changed.

-- ---------------------------------------------------------------------------------------------------
-- 1. Payroll by date.
alter table public.employee_compensation add column employed_from date;
comment on column public.employee_compensation.employed_from is
  'First day this person is paid for. Null: the day they were added to the business.';

-- How many monthly salaries a person earns in [p_from, p_to]: the period is cut into months counted from
-- p_from, and each part pays (days employed in it) / (days of that whole month). A full month is exactly 1.
create function attendance_private.salary_months(p_from date, p_to date, p_start date, p_end date)
returns numeric language sql immutable set search_path = '' as $f$
  select coalesce(sum(
    greatest(0, least(p_to, m.next_start - 1, coalesce(p_end, p_to)) - greatest(m.month_start, coalesce(p_start, p_from)) + 1)::numeric
    / (m.next_start - m.month_start)), 0)
  from (
    select (p_from + make_interval(months => i))::date month_start,
           (p_from + make_interval(months => i + 1))::date next_start
    from generate_series(0, 1200) i
    where (p_from + make_interval(months => i))::date <= p_to
  ) m
$f$;

create or replace function attendance_private.payroll(p_tenant_id uuid, p_from date, p_to date) RETURNS SETOF jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
    'basePayMinor', pay.salary_minor,
    'employedFrom', pay.employed_from,
    'memberDisplayName', coalesce(nullif(btrim(m.staff_display_name), ''), ui.display_name),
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
    'netPayMinor', pay.salary_minor + ps.overtime_amount_minor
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
  cross join lateral (
    select e.employed_from, e.months, round(coalesce(comp.base_salary_minor, 0) * e.months)::bigint as salary_minor
    from (
      select d.employed_from,
        attendance_private.salary_months(p_from, p_to, d.employed_from, d.employed_to) as months
      from (
        select coalesce(comp.employed_from, (coalesce(m.activated_at, m.created_at) at time zone t.default_timezone)::date) as employed_from,
          (least(m.deactivated_at, m.removed_at) at time zone t.default_timezone)::date as employed_to
      ) d
    ) e
  ) pay
  -- Someone who was not employed in this period, and has no hours or adjustments in it, is not listed.
  where pay.months > 0 or w.minutes is not null or a.membership_id is not null
  order by pay.salary_minor + ps.overtime_amount_minor
    + coalesce(a.bonus_minor, 0) - coalesce(a.deduction_minor, 0) - coalesce(ld.amount_minor, 0) desc,
    ui.display_name nulls last, c.membership_id;
$$;

drop function attendance_private.set_compensation(uuid, uuid, bigint, bigint, numeric, text);
create or replace function attendance_private.set_compensation(p_tenant_id uuid, p_membership_id uuid, p_base_minor bigint, p_ot_rate_minor bigint, p_normal_hours numeric, p_currency text, p_employed_from date DEFAULT NULL) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_row public.employee_compensation;
begin
  if p_tenant_id is null or p_membership_id is null or p_currency is null then
    raise exception using errcode='22004', message='compensation fields are required';
  end if;
  insert into public.employee_compensation
    (tenant_id, membership_id, base_salary_minor, overtime_rate_minor, normal_hours, currency, employed_from)
  values (p_tenant_id, p_membership_id, coalesce(p_base_minor,0), coalesce(p_ot_rate_minor,0),
          coalesce(p_normal_hours,0), upper(p_currency), p_employed_from)
  on conflict (tenant_id, membership_id) do update
    set base_salary_minor=excluded.base_salary_minor,
        overtime_rate_minor=excluded.overtime_rate_minor,
        normal_hours=excluded.normal_hours,
        currency=excluded.currency,
        -- Absent keeps the date already stored.
        employed_from=coalesce(excluded.employed_from, employee_compensation.employed_from),
        updated_at=now()
  returning * into v_row;
  return jsonb_build_object(
    'membershipId', v_row.membership_id, 'baseSalaryMinor', v_row.base_salary_minor,
    'overtimeRateMinor', v_row.overtime_rate_minor, 'normalHours', v_row.normal_hours,
    'currency', v_row.currency, 'employedFrom', v_row.employed_from, 'updatedAt', v_row.updated_at);
end $$;

create or replace function attendance_private.get_compensation(p_tenant_id uuid, p_membership_id uuid) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select jsonb_build_object(
    'membershipId', comp.membership_id,
    'baseSalaryMinor', comp.base_salary_minor,
    'overtimeRateMinor', comp.overtime_rate_minor,
    'normalHours', comp.normal_hours,
    'currency', comp.currency,
    'employedFrom', comp.employed_from,
    'updatedAt', comp.updated_at
  )
  from public.employee_compensation comp
  where comp.tenant_id = p_tenant_id and comp.membership_id = p_membership_id;
$$;

grant create on schema attendance_private to attendance_writer;
alter function attendance_private.salary_months(date, date, date, date) owner to attendance_writer;
alter function attendance_private.set_compensation(uuid, uuid, bigint, bigint, numeric, text, date) owner to attendance_writer;
revoke create on schema attendance_private from attendance_writer;
revoke all on function attendance_private.salary_months(date, date, date, date) from public;

-- ---------------------------------------------------------------------------------------------------
-- 2. Returns on sales with a customer balance.
--
-- A debt credit is the part of a return that came off what the customer owes. It belongs to the sale, so it
-- follows the customer when two customers are merged.
create table public.customer_debt_credits (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  order_id uuid not null,
  return_id uuid not null,
  amount_minor bigint not null check (amount_minor > 0 and amount_minor <= 9007199254740991),
  actor_membership_id uuid not null,
  created_at timestamptz not null default now(),
  constraint customer_debt_credits_one_per_return unique (tenant_id, return_id),
  constraint customer_debt_credits_return_fk foreign key (tenant_id, order_id, return_id)
    references public.returns (tenant_id, order_id, id) on delete restrict,
  constraint customer_debt_credits_actor_fk foreign key (tenant_id, actor_membership_id)
    references public.memberships (tenant_id, id) on delete restrict
);
create index customer_debt_credits_order on public.customer_debt_credits (tenant_id, order_id);
alter table public.customer_debt_credits enable row level security;

-- What is still owed on one sale, and how much of its balance has been paid since. Paydowns are recorded per
-- customer, so what is owed on the sale is never more than what the customer owes in total.
create function customers_ar_private.order_debt(p_tenant uuid, p_order uuid, p_balance_refunded bigint)
returns table (customer_id uuid, owed_minor bigint, balance_paid_minor bigint, balance_method text)
language sql stable security definer set search_path = '' as $f$
  select d.customer_id, x.owed, r.rest - x.owed,
    coalesce((select cp.method from public.customer_payments cp
      where cp.tenant_id = p_tenant and cp.customer_id = d.customer_id and cp.method is not null
      order by cp.paid_at desc, cp.id limit 1), 'cash')
  from public.customer_sale_debts d
  cross join lateral (
    select greatest(0, d.total_minor - d.initial_paid_minor - coalesce(p_balance_refunded, 0)
      - coalesce((select sum(c.amount_minor) from public.customer_debt_credits c
          where c.tenant_id = p_tenant and c.order_id = p_order), 0))::bigint rest
  ) r
  cross join lateral (
    select least(r.rest, greatest(0, customers_ar_private.customer_outstanding(p_tenant, d.customer_id)))::bigint owed
  ) x
  where d.tenant_id = p_tenant and d.order_id = p_order
$f$;

-- Serializes with paydowns of the same customer, so a payment and a return can never both use one balance.
create function customers_ar_private.lock_order_customer(p_tenant uuid, p_order uuid) returns void
language plpgsql security definer set search_path = '' as $f$
declare v_customer uuid;
begin
  select customer_id into v_customer from public.customer_sale_debts where tenant_id = p_tenant and order_id = p_order;
  if v_customer is not null then
    perform pg_advisory_xact_lock(hashtextextended('customer-ar:' || p_tenant::text || ':customer:' || v_customer::text, 0));
  end if;
end $f$;

create function customers_ar_private.credit_returned_goods(p_tenant uuid, p_order uuid, p_return uuid, p_amount bigint, p_actor uuid)
returns void language plpgsql security definer set search_path = '' as $f$
declare v_customer uuid;
begin
  insert into public.customer_debt_credits (tenant_id, order_id, return_id, amount_minor, actor_membership_id)
  values (p_tenant, p_order, p_return, p_amount, p_actor);
  select customer_id into v_customer from public.customer_sale_debts where tenant_id = p_tenant and order_id = p_order;
  -- Nothing left to pay: the pay-by reminders are finished, as they are after the last paydown.
  if customers_ar_private.customer_outstanding(p_tenant, v_customer) <= 0 then
    update public.customer_reminders set status = 'done', updated_at = clock_timestamp()
      where tenant_id = p_tenant and customer_id = v_customer and status = 'pending';
  end if;
end $f$;

grant create on schema public, customers_ar_private to customers_ar_writer;
alter table public.customer_debt_credits owner to customers_ar_writer;
alter function customers_ar_private.order_debt(uuid, uuid, bigint) owner to customers_ar_writer;
alter function customers_ar_private.lock_order_customer(uuid, uuid) owner to customers_ar_writer;
alter function customers_ar_private.credit_returned_goods(uuid, uuid, uuid, bigint, uuid) owner to customers_ar_writer;
revoke create on schema public, customers_ar_private from customers_ar_writer;
create policy customers_ar_writer_all on public.customer_debt_credits for all to customers_ar_writer using (true) with check (true);
create policy reporting_reader_read on public.customer_debt_credits for select to reporting_reader using (true);
create policy returns_writer_read on public.customer_debt_credits for select to returns_writer using (true);
revoke all on public.customer_debt_credits from public;
grant select on public.customer_debt_credits to reporting_reader, returns_writer;
revoke all on function customers_ar_private.order_debt(uuid, uuid, bigint) from public;
revoke all on function customers_ar_private.lock_order_customer(uuid, uuid) from public;
revoke all on function customers_ar_private.credit_returned_goods(uuid, uuid, uuid, bigint, uuid) from public;
grant usage on schema customers_ar_private to returns_writer;
grant execute on function customers_ar_private.order_debt(uuid, uuid, bigint),
  customers_ar_private.lock_order_customer(uuid, uuid),
  customers_ar_private.credit_returned_goods(uuid, uuid, uuid, bigint, uuid) to returns_writer;

-- Everything that adds up a customer's balance now takes the credits off.
create or replace function customers_ar_private.customer_outstanding(p_tenant uuid, p_customer uuid) RETURNS bigint
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  with c as (select customers_ar_private.canonical_customer(p_tenant, p_customer) id)
  select greatest(0,
    coalesce((select sum(d.total_minor - d.initial_paid_minor - (select coalesce(sum(k.amount_minor), 0) from public.customer_debt_credits k where k.tenant_id = d.tenant_id and k.order_id = d.order_id)) from public.customer_sale_debts d, c
      where d.tenant_id = p_tenant and d.customer_id = c.id), 0)
    - coalesce((select sum(amount_minor) from public.customer_payments p, c
      where p.tenant_id = p_tenant and p.customer_id = c.id), 0)
  )::bigint
$$;

create or replace function customers_ar_private.customer_dues(p_tenant uuid) RETURNS jsonb
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  with today as (
    select (now() at time zone default_timezone)::date d, default_currency from public.tenants where id = p_tenant
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'customerId', c.id, 'customerName', c.name, 'phone', c.phone,
    'currency', today.default_currency,
    'purchasedMinor', coalesce(d.total, 0),
    'paidMinor', least(coalesce(d.total, 0), coalesce(d.initial_paid, 0) + coalesce(pay.paid, 0)),
    'outstandingMinor', greatest(0,
      coalesce(d.total, 0) - coalesce(d.initial_paid, 0) - coalesce(pay.paid, 0)),
    'lastPaymentAt', pay.last_paid_at,
    'nextDueDate', rem.next_due,
    'isOverdue', greatest(0, coalesce(d.total, 0) - coalesce(d.initial_paid, 0) - coalesce(pay.paid, 0)) > 0
      and rem.next_due is not null and rem.next_due < today.d
  ) order by c.name, c.id), '[]'::jsonb)
  from public.customers c
  cross join today
  join lateral (
    select sum(d.total_minor - (select coalesce(sum(k.amount_minor), 0) from public.customer_debt_credits k where k.tenant_id = d.tenant_id and k.order_id = d.order_id))::bigint total, sum(d.initial_paid_minor)::bigint initial_paid
    from public.customer_sale_debts d where d.tenant_id = p_tenant and d.customer_id = c.id
  ) d on d.total is not null
  left join lateral (
    select sum(amount_minor)::bigint paid, max(paid_at) last_paid_at from public.customer_payments
    where tenant_id = p_tenant and customer_id = c.id
  ) pay on true
  left join lateral (
    select min(due_date) next_due from public.customer_reminders
    where tenant_id = p_tenant and customer_id = c.id and status = 'pending'
  ) rem on true
  where c.tenant_id = p_tenant and c.merged_into_customer_id is null
$$;

create or replace function reporting_private.report_insights(p_tenant uuid, p_from date, p_to date, p_low_stock integer) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
  ), rt as (
    -- Goods that came back in this period, whenever they were sold, and the profit that went with them:
    -- their cost is recovered only when they went back on the shelf.
    select r.currency, sum(rl.amount_minor) returned,
      coalesce(sum(rl.amount_minor - case when rl.disposition = 'restock' then rl.quantity * v.unit_cost_minor else 0 end)
        filter (where v.unit_cost_minor is not null), 0) lost_profit
    from public.returns r
    join public.return_lines rl on rl.tenant_id = r.tenant_id and rl.return_id = r.id
    left join public.product_variants v on v.tenant_id = rl.tenant_id and v.id = rl.variant_id
    where r.tenant_id = p_tenant and r.created_at >= v_from and r.created_at < v_to
    group by r.currency
  ), ot as (
    select currency, count(*) cnt, sum(net) net, sum(fee) fees from o group by currency
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'currency', cur.currency, 'orderCount', coalesce(ot.cnt, 0), 'netSalesMinor', coalesce(ot.net, 0),
      'returnedValueMinor', coalesce(rt.returned, 0), 'returnedProfitMinor', coalesce(rt.lost_profit, 0),
      'deliveryFeesMinor', coalesce(ot.fees, 0), 'unitsSold', coalesce(lt.units, 0),
      'costOfGoodsMinor', coalesce(lt.cogs, 0),
      'estimatedGrossProfitMinor', coalesce(lt.net_with_cost, 0) - coalesce(lt.cogs, 0),
      'netSalesWithCostMinor', coalesce(lt.net_with_cost, 0),
      'unitsWithoutCost', coalesce(lt.units_no_cost, 0),
      'netSalesWithoutCostMinor', coalesce(lt.net_no_cost, 0)
    ) order by cur.currency), '[]'::jsonb)
  into v_sales
  from (select currency from ot union select currency from rt) cur
  left join ot on ot.currency = cur.currency
  left join lt on lt.currency = cur.currency
  left join rt on rt.currency = cur.currency;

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
      select d.customer_id, sum(d.total_minor - (select coalesce(sum(k.amount_minor), 0) from public.customer_debt_credits k where k.tenant_id = d.tenant_id and k.order_id = d.order_id)) total, sum(d.initial_paid_minor) initial_paid
      from public.customer_sale_debts d where d.tenant_id = p_tenant group by d.customer_id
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
$$;

-- Money paid towards a balance later is not one of the sale's own payments, so a refund of it has none.
alter table public.refunds alter column payment_id drop not null;

create or replace function returns_private.return_eligibility(p_tenant uuid, p_order uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare o public.orders; s public.return_settings; reason text; ceiling bigint; captured bigint; has_payment boolean; debt record;
begin
 select * into o from public.orders where tenant_id=p_tenant and id=p_order;
 if not found then raise exception using errcode='RT404',message='order not found'; end if;
 select * into s from public.return_settings where tenant_id=p_tenant;
 select coalesce(sum(amount_minor),0),count(*)>0 into captured,has_payment from public.payments
 where tenant_id=p_tenant and order_id=p_order and status='captured';
 select * into debt from customers_ar_private.order_debt(p_tenant,p_order,(select coalesce(sum(amount_minor),0)::bigint from public.refunds where tenant_id=p_tenant and order_id=p_order and payment_id is null));
 reason:=case when s.enabled is distinct from true then 'RETURNS_DISABLED'
 when o.status<>'placed' then 'ORDER_NOT_RETURNABLE'
 when not has_payment and debt.customer_id is null then 'PAYMENT_NOT_CAPTURED'
 when s.window_days is not null and now()>coalesce((select max(f.fulfilled_at) from public.fulfillments f where f.tenant_id=p_tenant and f.order_id=o.id),o.placed_at)+make_interval(days=>s.window_days) then 'RETURN_WINDOW_EXPIRED' else null end;
 if reason is null and not exists(
  select 1 from public.order_lines l where l.tenant_id=p_tenant and l.order_id=p_order
  and least(l.quantity,coalesce((select sum(fl.quantity) from public.fulfillment_lines fl where fl.tenant_id=p_tenant and fl.order_line_id=l.id),0))>
  coalesce((select sum(rl.quantity) from public.return_lines rl where rl.tenant_id=p_tenant and rl.order_line_id=l.id),0)
 ) then reason:='RETURN_QUANTITY_EXCEEDED'; end if;
 ceiling:=greatest(0,least(captured,o.total_minor)-coalesce((select sum(amount_minor) from public.refunds where tenant_id=p_tenant and order_id=p_order and payment_id is not null),0))
  +coalesce(debt.owed_minor,0)+coalesce(debt.balance_paid_minor,0);
 return jsonb_build_object('orderId',o.id,'currency',o.currency,'eligible',reason is null,'reason',reason,
 'maxRefundableMinor',case when reason is null then ceiling else 0 end,
 'debt',case when debt.customer_id is null then null else jsonb_build_object('owedMinor',debt.owed_minor,'balancePaidMinor',debt.balance_paid_minor,'balanceMethod',debt.balance_method) end,
 'payments',coalesce((select jsonb_agg(jsonb_build_object('paymentId',rp.payment_id,'method',rp.method,'paidMinor',rp.paid_minor,
 'refundableMinor',rp.refundable_minor) order by rp.pay_order) from returns_private.refundable_payments(p_tenant,p_order) rp),'[]'),
 'policy',jsonb_build_object('windowDays',s.window_days,'allowedReasons',s.allowed_reasons,'manualRefundsEnabled',coalesce(s.manual_refunds_enabled,false),'maxManualRefundMinor',s.max_manual_refund_minor),
 'lines',(select jsonb_agg(jsonb_build_object('orderLineId',l.id,'lineNumber',l.line_number,'variantId',l.variant_id,
 'purchasedQuantity',l.quantity,'fulfilledQuantity',coalesce((select sum(fl.quantity) from public.fulfillment_lines fl where fl.tenant_id=p_tenant and fl.order_line_id=l.id),0),
 'returnedQuantity',coalesce((select sum(rl.quantity) from public.return_lines rl where rl.tenant_id=p_tenant and rl.order_line_id=l.id),0),
 'eligibleQuantity',case when reason is null then greatest(0,least(l.quantity,coalesce((select sum(fl.quantity) from public.fulfillment_lines fl where fl.tenant_id=p_tenant and fl.order_line_id=l.id),0))-coalesce((select sum(rl.quantity) from public.return_lines rl where rl.tenant_id=p_tenant and rl.order_line_id=l.id),0)) else 0 end,
 'unitPriceMinor',l.unit_price_minor) order by l.line_number) from public.order_lines l where l.tenant_id=p_tenant and l.order_id=p_order));
end $$;

create or replace function returns_private.return_detail(p_tenant uuid, p_return uuid) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
 select jsonb_build_object('id',r.id,'orderId',r.order_id,'channel',r.channel,'source',r.source,
 'actorMembershipId',r.actor_membership_id,'status',r.status,'currency',r.currency,'amountMinor',r.amount_minor,
 'debtCreditMinor',coalesce((select k.amount_minor from public.customer_debt_credits k where k.tenant_id=p_tenant and k.return_id=r.id),0),
 'inventoryLocationId',r.inventory_location_id,'inventoryOperationId',r.inventory_operation_id,
 'createdAt',to_char(r.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
 'lines',(select jsonb_agg(jsonb_build_object('orderLineId',l.order_line_id,'lineNumber',ol.line_number,
 'variantId',l.variant_id,'quantity',l.quantity,'reason',l.reason,'disposition',l.disposition,'amountMinor',l.amount_minor) order by ol.line_number)
 from public.return_lines l join public.order_lines ol on ol.tenant_id=l.tenant_id and ol.id=l.order_line_id where l.tenant_id=p_tenant and l.return_id=r.id),
 -- The refund as a whole: the total across every payment it goes back to.
 'refund',(select jsonb_build_object('id',(array_agg(f.id order by p.tender_sequence,p.created_at,p.id))[1],
 'paymentId',(array_agg(f.payment_id order by p.tender_sequence,p.created_at,p.id))[1],'returnId',r.id,
 'method',case when bool_or(f.method='electronic') then 'electronic' else (array_agg(f.method order by p.tender_sequence,p.created_at,p.id))[1] end,
 'status',case when bool_or(f.status='failed') then 'failed' when bool_or(f.status='pending') then 'pending' else 'succeeded' end,
 'amountMinor',sum(f.amount_minor),'currency',r.currency,'settlementReference',max(f.settlement_reference),
 'settledAt',to_char(max(f.settled_at) at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
 from public.refunds f left join public.payments p on p.tenant_id=f.tenant_id and p.id=f.payment_id where f.tenant_id=p_tenant and f.return_id=r.id),
 -- The same refund, one entry per payment.
 'refunds',(select jsonb_agg(jsonb_build_object('id',f.id,'paymentId',f.payment_id,'returnId',f.return_id,'method',f.method,
 'status',f.status,'amountMinor',f.amount_minor,'currency',f.currency,'settlementReference',f.settlement_reference,
 'settledAt',to_char(f.settled_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) order by p.tender_sequence,p.created_at,p.id)
 from public.refunds f left join public.payments p on p.tenant_id=f.tenant_id and p.id=f.payment_id where f.tenant_id=p_tenant and f.return_id=r.id))
 from public.returns r where r.tenant_id=p_tenant and r.id=p_return;
$$;

create or replace function returns_private.accept_return(p_tenant uuid, p_order uuid, p_actor uuid, p_source text, p_key text, p_intent jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare o public.orders; s public.return_settings; old public.returns;
 l public.order_lines; item jsonb; amount bigint:=0; qty bigint; fulfilled bigint; returned bigint;
 rid uuid:=gen_random_uuid(); loc uuid; operation uuid; moves jsonb:='[]'; eligibility jsonb;
 mode text:=p_intent->>'refundMode'; reference text:=p_intent->>'settlementReference';
 alloc bigint; net_line bigint; base_unit bigint; rem bigint; line_refund bigint;
 part record; remaining bigint; share bigint; debt record; credit bigint:=0; handed bigint;
begin
 if p_actor is null or p_key is null or length(btrim(p_key)) not between 1 and 200 or p_source not in ('admin-mobile','pos','management')
 or jsonb_typeof(p_intent->'lines') is distinct from 'array' or jsonb_array_length(p_intent->'lines') not between 1 and 100
 or mode is null or mode not in ('pending','manual_confirmed') then raise exception using errcode='RT400',message='invalid return'; end if;
 perform pg_advisory_xact_lock(hashtextextended('return_key:'||p_tenant::text||':'||lower(btrim(p_key)),0));
 select * into old from public.returns where tenant_id=p_tenant and normalized_key=lower(btrim(p_key));
 if found then
  if old.order_id<>p_order or old.intent is distinct from p_intent then raise exception using errcode='ID409',message='changed return intent'; end if;
  return returns_private.return_detail(p_tenant,old.id);
 end if;
 perform commerce_locks.acquire_order_execution_lock(p_tenant,p_order);
 select * into o from public.orders where tenant_id=p_tenant and id=p_order;
 if not found then raise exception using errcode='RT404',message='order not found'; end if;
 select * into s from public.return_settings where tenant_id=p_tenant;
 -- What the customer owes must not change between here and the credit below.
 perform customers_ar_private.lock_order_customer(p_tenant,p_order);
 eligibility:=returns_private.return_eligibility(p_tenant,p_order);
 if eligibility->>'reason' is not null then raise exception using errcode='RT422',message=eligibility->>'reason'; end if;
 if exists(select 1 from returns_private.refundable_payments(p_tenant,p_order) rp where rp.currency<>o.currency) then raise exception using errcode='RT409',message='payment currency mismatch'; end if;
 if (select count(distinct x->>'orderLineId') from jsonb_array_elements(p_intent->'lines') x)<>jsonb_array_length(p_intent->'lines') then raise exception using errcode='RT400',message='duplicate lines'; end if;
 loc:=(p_intent->>'inventoryLocationId')::uuid;
 if exists(select 1 from jsonb_array_elements(p_intent->'lines') x where x->>'disposition'='restock') then
  if loc is null then raise exception using errcode='RT400',message='restock location required'; end if;
  perform commerce_locks.acquire_inventory_location_lifecycle_lock(p_tenant,loc);
  if not exists(select 1 from public.inventory_locations where tenant_id=p_tenant and id=loc and status='active' and is_sellable) then raise exception using errcode='RTLOC',message='restock location unavailable'; end if;
 elsif loc is not null then raise exception using errcode='RT400',message='non-restock has no stock location'; end if;
 for item in select value from jsonb_array_elements(p_intent->'lines') loop
  if item->>'quantity' is null or (item->>'quantity') !~ '^[1-9][0-9]*$' or item->>'reason' is null or length(btrim(item->>'reason')) not between 1 and 500 or item->>'disposition' is null or item->>'disposition' not in ('restock','non_restock') then raise exception using errcode='RT400',message='invalid line'; end if;
  qty:=(item->>'quantity')::bigint;
  select * into l from public.order_lines where tenant_id=p_tenant and order_id=p_order and id=(item->>'orderLineId')::uuid;
  if not found then raise exception using errcode='RTLIN',message='line does not belong to order'; end if;
  if s.allowed_reasons is not null and not (item->>'reason'=any(s.allowed_reasons)) then raise exception using errcode='RT422',message='RETURN_REASON_NOT_ALLOWED'; end if;
  select coalesce(sum(quantity),0) into fulfilled from public.fulfillment_lines where tenant_id=p_tenant and order_line_id=l.id;
  select coalesce(sum(quantity),0) into returned from public.return_lines where tenant_id=p_tenant and order_line_id=l.id;
  if qty>least(l.quantity,fulfilled)-returned then raise exception using errcode='RTQTY',message='return quantity exceeds eligibility'; end if;
  -- NET refundable basis: gross line minus immutable allocated discount, spread by largest remainder.
  select coalesce(sum(discount_minor),0) into alloc from public.order_line_adjustments where tenant_id=p_tenant and order_line_id=l.id;
  net_line:=l.line_total_minor-alloc;
  base_unit:=net_line/l.quantity; rem:=net_line%l.quantity;
  line_refund:=base_unit*qty+(least(returned+qty,rem)-least(returned,rem));
  amount:=amount+line_refund;
  if item->>'disposition'='restock' then moves:=moves||jsonb_build_array(jsonb_build_object('variant_id',l.variant_id,'inventory_location_id',loc,'quantity_delta',qty)); end if;
 end loop;
 if amount>(eligibility->>'maxRefundableMinor')::bigint then raise exception using errcode='RT409',message='refund ceiling exceeded'; end if;
 select * into debt from customers_ar_private.order_debt(p_tenant,p_order,(select coalesce(sum(amount_minor),0)::bigint from public.refunds where tenant_id=p_tenant and order_id=p_order and payment_id is null));
 -- Goods that were not paid for yet come off the balance; only the rest is money to hand back.
 credit:=least(amount,coalesce(debt.owed_minor,0)); handed:=amount-credit;
 if mode='manual_confirmed' then
  if exists(select 1 from returns_private.refundable_payments(p_tenant,p_order) rp where rp.method='electronic') or not s.manual_refunds_enabled or (s.max_manual_refund_minor is not null and handed>s.max_manual_refund_minor) then raise exception using errcode='RT422',message='MANUAL_REFUND_NOT_ALLOWED'; end if;
  if reference is null or length(btrim(reference)) not between 1 and 200 then raise exception using errcode='RT400',message='settlement attestation required'; end if;
 elsif reference is not null then raise exception using errcode='RT400',message='pending is not settlement'; end if;
 if jsonb_array_length(moves)>0 then
  select jsonb_agg(x order by x->>'variant_id') into moves from jsonb_array_elements(moves) x;
  operation:=inventory_private.record_operation(p_tenant,'receipt',moves,p_actor,'return:'||rid::text,null,'Accepted merchandise return');
 end if;
 insert into public.returns(id,tenant_id,order_id,channel,source,actor_membership_id,currency,amount_minor,inventory_location_id,inventory_operation_id,normalized_key,intent,policy_snapshot)
 values(rid,p_tenant,p_order,o.channel,p_source,p_actor,o.currency,amount,loc,operation,lower(btrim(p_key)),p_intent,to_jsonb(s));
 for item in select value from jsonb_array_elements(p_intent->'lines') loop
  select * into l from public.order_lines where tenant_id=p_tenant and order_id=p_order and id=(item->>'orderLineId')::uuid;
  qty:=(item->>'quantity')::bigint;
  select coalesce(sum(quantity),0) into returned from public.return_lines where tenant_id=p_tenant and order_line_id=l.id;
  select coalesce(sum(discount_minor),0) into alloc from public.order_line_adjustments where tenant_id=p_tenant and order_line_id=l.id;
  net_line:=l.line_total_minor-alloc;
  base_unit:=net_line/l.quantity; rem:=net_line%l.quantity;
  line_refund:=base_unit*qty+(least(returned+qty,rem)-least(returned,rem));
  insert into public.return_lines(tenant_id,return_id,order_id,order_line_id,variant_id,quantity,reason,disposition,amount_minor)
  values(p_tenant,rid,p_order,l.id,l.variant_id,qty,item->>'reason',item->>'disposition',line_refund);
 end loop;
 -- Give the money back the way it was paid: each captured payment in turn, up to what is left on it.
 if credit>0 then perform customers_ar_private.credit_returned_goods(p_tenant,p_order,rid,credit,p_actor); end if;
 remaining:=handed;
 for part in select * from returns_private.refundable_payments(p_tenant,p_order) order by pay_order loop
  share:=least(remaining,part.refundable_minor);
  -- A return worth nothing (fully discounted) still records its one zero refund.
  if share>0 or (amount=0 and part.pay_order=1) then
   insert into public.refunds(tenant_id,order_id,return_id,payment_id,method,status,amount_minor,currency,settlement_reference,settled_by_membership_id,settled_at)
   values(p_tenant,p_order,rid,part.payment_id,part.method,case when mode='manual_confirmed' then 'succeeded' else 'pending' end,share,o.currency,reference,case when mode='manual_confirmed' then p_actor end,case when mode='manual_confirmed' then now() end);
  end if;
  remaining:=remaining-share;
 end loop;
 -- Then what they paid towards the balance afterwards.
 share:=least(remaining,coalesce(debt.balance_paid_minor,0));
 if share>0 then
  insert into public.refunds(tenant_id,order_id,return_id,payment_id,method,status,amount_minor,currency,settlement_reference,settled_by_membership_id,settled_at)
  values(p_tenant,p_order,rid,null,debt.balance_method,case when mode='manual_confirmed' then 'succeeded' else 'pending' end,share,o.currency,reference,case when mode='manual_confirmed' then p_actor end,case when mode='manual_confirmed' then now() end);
  remaining:=remaining-share;
 end if;
 -- All of it came off the balance: no money moves, so the refund is settled at zero.
 if handed=0 and not exists(select 1 from public.refunds where tenant_id=p_tenant and return_id=rid) then
  insert into public.refunds(tenant_id,order_id,return_id,payment_id,method,status,amount_minor,currency,settlement_reference,settled_by_membership_id,settled_at)
  values(p_tenant,p_order,rid,null,'cash','succeeded',0,o.currency,'Taken off what the customer owes',p_actor,now());
 end if;
 if remaining>0 then raise exception using errcode='RT409',message='refund ceiling exceeded'; end if;
 return returns_private.return_detail(p_tenant,rid);
end $_$;

create or replace function reporting_private.export_returns(p_tenant uuid, p_from date, p_to date, p_max_rows integer) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_tz text; v_from timestamptz; v_to timestamptz; v_rows jsonb; v_count bigint;
begin
  select tz, from_ts, to_ts into v_tz, v_from, v_to from reporting_private.resolve_period(p_tenant, p_from, p_to);
  with base as (
    select r.id return_id, r.order_id, r.created_at, ol.product_id, ol.product_name_snapshot name,
      rl.variant_id, ol.sku_snapshot sku, r.currency, rl.quantity, rl.amount_minor, rl.disposition,
      rf.id refund_id, rf.status refund_status, rf.amount_minor refund_amount, rf.settled_at, rl.id line_id
    from public.return_lines rl
    join public.returns r on r.tenant_id = rl.tenant_id and r.id = rl.return_id
    join public.order_lines ol on ol.tenant_id = rl.tenant_id and ol.id = rl.order_line_id
    left join lateral (
      select (array_agg(f.id order by p.tender_sequence, p.created_at, p.id))[1] id,
        case when bool_or(f.status = 'failed') then 'failed' when bool_or(f.status = 'pending') then 'pending'
          when count(*) > 0 then 'succeeded' end status,
        sum(f.amount_minor) amount_minor, max(f.settled_at) settled_at
      from public.refunds f
      left join public.payments p on p.tenant_id = f.tenant_id and p.id = f.payment_id
      where f.tenant_id = r.tenant_id and f.return_id = r.id) rf on true
    where rl.tenant_id = p_tenant and r.created_at >= v_from and r.created_at < v_to
    order by r.created_at, r.id, rl.id
    limit p_max_rows + 1)
  select count(*), coalesce(jsonb_agg(jsonb_build_object(
      'returnId', return_id, 'orderId', order_id, 'returnCreatedAt', reporting_private.iso(created_at),
      'productId', product_id, 'productName', name, 'variantId', variant_id, 'sku', sku,
      'currency', currency, 'returnedQuantity', quantity, 'acceptedNetReturnAmountMinor', amount_minor,
      'disposition', disposition, 'refundId', refund_id, 'refundStatus', refund_status,
      'refundAmountMinor', refund_amount,
      'refundSettledAt', case when settled_at is null then null else reporting_private.iso(settled_at) end)
    order by created_at, return_id, line_id), '[]'::jsonb)
  into v_count, v_rows from base;

  perform reporting_private.export_assert_within_bound(v_count, p_max_rows);
  return jsonb_build_object('period', reporting_private.period_json(v_tz, v_from, v_to), 'rows', v_rows);
end;
$$;

-- ---------------------------------------------------------------------------------------------------
-- 3. Refused deliveries.
alter table public.orders add column delivery_refused_at timestamptz;
alter table public.orders add constraint orders_delivery_refused_is_cancelled
  check (delivery_refused_at is null or (channel = 'online' and status = 'cancelled'));
comment on column public.orders.delivery_refused_at is
  'The parcel was sent and came back unpaid. The order is cancelled although it has fulfillments.';

create function orders_private.mark_delivery_refused(p_tenant uuid, p_order uuid, p_actor uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $f$
begin
  perform pg_catalog.set_config('orders_private.allow_order_write', 'on', true);
  update public.orders set status = 'cancelled', cancelled_at = now(), cancelled_by_membership_id = p_actor,
      cancellation_reason = p_reason, delivery_refused_at = now(), updated_at = now()
    where tenant_id = p_tenant and id = p_order and status = 'placed';
  perform pg_catalog.set_config('orders_private.allow_order_write', 'off', true);
end $f$;
grant create on schema orders_private to orders_writer;
alter function orders_private.mark_delivery_refused(uuid, uuid, uuid, text) owner to orders_writer;
revoke create on schema orders_private from orders_writer;
revoke all on function orders_private.mark_delivery_refused(uuid, uuid, uuid, text) from public;
grant execute on function orders_private.mark_delivery_refused(uuid, uuid, uuid, text) to online_writer;
grant execute on function inventory_private.record_operation(uuid, text, jsonb, uuid, text, timestamptz, text) to online_writer;
grant execute on function online_private.match_storefront_order(uuid, uuid, text, text) to online_writer;
grant select on public.fulfillments, public.fulfillment_lines to online_writer;
create policy online_writer_read on public.fulfillments for select to online_writer using (true);
create policy online_writer_read on public.fulfillment_lines for select to online_writer using (true);

-- Atomic: the items return to the place they were shipped from (unless p_restock is false), the pending
-- cash-on-delivery payment is cancelled and the order is closed. Repeating it changes nothing.
create function online_private.record_refused_delivery(p_tenant uuid, p_order uuid, p_actor uuid, p_reason text, p_restock boolean)
returns text language plpgsql security definer set search_path = '' as $f$
declare o public.orders; p public.payments; f record; v_moves jsonb;
  v_reason text := coalesce(nullif(btrim(coalesce(p_reason, '')), ''), 'Delivery refused');
begin
  if p_tenant is null or p_order is null or p_actor is null or p_restock is null or length(v_reason) > 500 then
    raise exception using errcode = '22023', message = 'invalid refused delivery'; end if;
  perform commerce_locks.acquire_order_execution_lock(p_tenant, p_order);
  select * into o from public.orders where tenant_id = p_tenant and id = p_order;
  if not found then raise exception using errcode = 'CD404', message = 'order not found'; end if;
  if o.delivery_refused_at is not null then return 'already_refused'; end if;
  if o.channel <> 'online' then raise exception using errcode = 'CD424', message = 'only online orders are delivered'; end if;
  if o.status = 'cancelled' then raise exception using errcode = 'CD409', message = 'order is cancelled'; end if;
  if not exists (select 1 from public.fulfillments where tenant_id = p_tenant and order_id = p_order) then
    raise exception using errcode = 'CD423', message = 'nothing has shipped yet'; end if;
  select * into p from public.payments where tenant_id = p_tenant and order_id = p_order order by created_at limit 1;
  if p.method is distinct from 'cash_on_delivery' or p.status not in ('pending', 'authorized') then
    raise exception using errcode = 'CD425', message = 'the order is already paid; record a return instead'; end if;
  if p_restock then
    for f in select id, inventory_location_id from public.fulfillments
        where tenant_id = p_tenant and order_id = p_order order by id loop
      select jsonb_agg(jsonb_build_object('variant_id', x.variant_id, 'inventory_location_id', f.inventory_location_id,
          'quantity_delta', x.quantity) order by x.variant_id) into v_moves
        from (select variant_id, sum(quantity) quantity from public.fulfillment_lines
          where tenant_id = p_tenant and fulfillment_id = f.id group by variant_id) x;
      perform inventory_private.record_operation(p_tenant, 'receipt', v_moves, p_actor,
        'delivery-refused:' || f.id::text, null::timestamptz, 'Delivery refused, items back in stock');
    end loop;
  end if;
  -- The cancellation trigger releases unshipped reservations and cancels the payment.
  perform orders_private.mark_delivery_refused(p_tenant, p_order, p_actor, v_reason);
  return 'refused';
end $f$;

-- ---------------------------------------------------------------------------------------------------
-- 6. Courier and tracking number (kept apart from the immutable fulfillment rows; may be corrected).
create table public.order_shipments (
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  order_id uuid not null,
  courier_name text check (courier_name is null or length(btrim(courier_name)) between 1 and 80),
  tracking_number text check (tracking_number is null or length(btrim(tracking_number)) between 1 and 80),
  updated_by_membership_id uuid not null,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, order_id),
  constraint order_shipments_order_fk foreign key (tenant_id, order_id) references public.orders (tenant_id, id) on delete restrict,
  constraint order_shipments_actor_fk foreign key (tenant_id, updated_by_membership_id)
    references public.memberships (tenant_id, id) on delete restrict
);
alter table public.order_shipments enable row level security;
create function online_private.set_order_shipment(p_tenant uuid, p_order uuid, p_actor uuid, p_courier text, p_tracking text)
returns void language plpgsql security definer set search_path = '' as $f$
begin
  if not exists (select 1 from public.orders where tenant_id = p_tenant and id = p_order and channel = 'online') then
    raise exception using errcode = 'CD404', message = 'order not found'; end if;
  insert into public.order_shipments (tenant_id, order_id, courier_name, tracking_number, updated_by_membership_id)
  values (p_tenant, p_order, nullif(btrim(p_courier), ''), nullif(btrim(p_tracking), ''), p_actor)
  on conflict (tenant_id, order_id) do update set courier_name = excluded.courier_name,
    tracking_number = excluded.tracking_number, updated_by_membership_id = excluded.updated_by_membership_id, updated_at = now();
end $f$;

-- ---------------------------------------------------------------------------------------------------
-- 9. The customer cancels their own website order, until the shop confirms or ships it. Same order-number +
-- phone check (and attempt limit) as tracking.
create function online_private.cancel_storefront_order(p_tenant uuid, p_brand uuid, p_reference text, p_phone text)
returns text language plpgsql security definer set search_path = '' as $f$
declare v_order uuid := online_private.match_storefront_order(p_tenant, p_brand, p_reference, p_phone); o public.orders;
begin
  if v_order is null then return 'not_found'; end if;
  perform commerce_locks.acquire_order_execution_lock(p_tenant, v_order);
  select * into o from public.orders where tenant_id = p_tenant and id = v_order;
  if o.status = 'cancelled' then return 'cancelled'; end if;
  if o.confirmed_at is not null or exists (select 1 from public.fulfillments where tenant_id = p_tenant and order_id = v_order) then
    return 'too_late'; end if;
  perform orders_private.cancel_order(p_tenant, v_order, null, 'Cancelled by the customer on the website');
  return 'cancelled';
end $f$;

create or replace function online_private.track_storefront_order(p_tenant uuid, p_brand uuid, p_reference text, p_phone text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_order uuid := online_private.match_storefront_order(p_tenant, p_brand, p_reference, p_phone);
  o public.orders;
  s public.return_settings;
  p public.payments;
  v_refusal text;
begin
  if v_order is null then return null; end if;
  select * into o from public.orders where tenant_id = p_tenant and id = v_order;
  select * into s from public.return_settings where tenant_id = p_tenant;
  select * into p from public.payments where tenant_id = p_tenant and order_id = v_order
    order by created_at limit 1;
  v_refusal := online_private.return_request_refusal(p_tenant, v_order);

  return pg_catalog.jsonb_build_object(
    'orderReference', o.order_number,
    'status', o.status,
    'placedAt', pg_catalog.to_char(o.placed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'confirmedAt', pg_catalog.to_char(o.confirmed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'cancelledAt', pg_catalog.to_char(o.cancelled_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'lastFulfilledAt', (select pg_catalog.to_char(pg_catalog.max(f.fulfilled_at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
      from public.fulfillments f where f.tenant_id = p_tenant and f.order_id = v_order),
    'currency', o.currency,
    'totalMinor', o.total_minor,
    'grossSubtotalMinor', coalesce(o.gross_subtotal_minor, o.total_minor),
    'discountTotalMinor', o.discount_total_minor,
    'deliveryFeeMinor', o.delivery_fee_minor,
    'payment', case when p.id is null then null else
      pg_catalog.jsonb_build_object('method', p.method, 'status', p.status) end,
    'recipientName', pg_catalog.split_part(pg_catalog.btrim(coalesce(o.delivery_snapshot ->> 'recipientName', '')), ' ', 1),
    'deliveryCity', o.delivery_snapshot ->> 'city',
    'deliveryRegion', o.delivery_snapshot ->> 'region',
    'lines', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'lineNumber', l.line_number,
        'productName', l.product_name_snapshot,
        'variantName', l.variant_name_snapshot,
        'optionSummary', online_private.readable_option_summary(p_tenant, l.option_summary_snapshot),
        'quantity', l.quantity,
        'unitPriceMinor', l.unit_price_minor,
        'lineTotalMinor', l.line_total_minor,
        'fulfilledQuantity', x.fulfilled,
        'returnedQuantity', x.returned,
        'requestedQuantity', x.requested,
        'returnableQuantity', case when v_refusal is null
          then greatest(0, x.fulfilled - x.returned - x.requested) else 0 end
      ) order by l.line_number)
      from public.order_lines l
      join online_private.order_line_return_state(p_tenant, v_order) x on x.order_line_id = l.id
      where l.tenant_id = p_tenant and l.order_id = v_order), '[]'::jsonb),
    'returns', pg_catalog.jsonb_build_object(
      'accepting', v_refusal is null,
      'reason', v_refusal,
      'windowDays', s.window_days,
      'windowEndsAt', case when s.window_days is null then null else
        pg_catalog.to_char((coalesce((select pg_catalog.max(f.fulfilled_at) from public.fulfillments f where f.tenant_id = p_tenant and f.order_id = o.id), o.placed_at) + pg_catalog.make_interval(days => s.window_days)) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') end
    ),
    'canCancel', o.status = 'placed' and o.confirmed_at is null
      and not exists (select 1 from public.fulfillments f where f.tenant_id = p_tenant and f.order_id = v_order),
    'deliveryRefused', o.delivery_refused_at is not null,
    'shipment', (select pg_catalog.jsonb_build_object('courierName', h.courier_name, 'trackingNumber', h.tracking_number)
      from public.order_shipments h where h.tenant_id = p_tenant and h.order_id = v_order),
    'returnRequests', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'reference', r.reference,
        'status', r.status,
        'preference', r.preference,
        'createdAt', pg_catalog.to_char(r.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'lines', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('lineNumber', q.line_number, 'quantity', q.quantity) order by q.line_number)
          from public.return_request_lines q where q.tenant_id = p_tenant and q.request_id = r.id)
      ) order by r.created_at)
      from public.return_requests r where r.tenant_id = p_tenant and r.order_id = v_order), '[]'::jsonb)
  );
end;
$$;

grant create on schema public, online_private to online_writer;
alter table public.order_shipments owner to online_writer;
alter function online_private.record_refused_delivery(uuid, uuid, uuid, text, boolean) owner to online_writer;
alter function online_private.set_order_shipment(uuid, uuid, uuid, text, text) owner to online_writer;
alter function online_private.cancel_storefront_order(uuid, uuid, text, text) owner to online_writer;
revoke create on schema public, online_private from online_writer;
create policy online_writer_all on public.order_shipments for all to online_writer using (true) with check (true);
revoke all on public.order_shipments from public;

-- ---------------------------------------------------------------------------------------------------
-- 4. Cash out is limited to what is in the drawer. Only checked for a movement made now: one synced later
-- describes cash that already left.
create or replace function cash_drawer_private.record_movement(p_tenant uuid, p_id uuid, p_shift uuid, p_register uuid, p_actor uuid, p_operator uuid, p_kind text, p_amount bigint, p_reason text, p_at timestamp with time zone) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
  if p_kind = 'out' and p_at > now() - interval '5 minutes'
    and p_amount > (cash_drawer_private.shift_json(p_tenant, p_shift) ->> 'expectedCashMinor')::bigint then
    raise exception using errcode = 'CS410', message = 'the drawer does not hold that much cash';
  end if;
  insert into public.pos_cash_movements (
    id, tenant_id, shift_id, register_id, kind, amount_minor, reason, occurred_at,
    operator_membership_id, recorded_by_membership_id
  ) values (p_id, p_tenant, p_shift, p_register, p_kind, p_amount, v_reason, p_at, p_operator, p_actor);
  return cash_drawer_private.shift_json(p_tenant, p_shift);
end $$;

-- ---------------------------------------------------------------------------------------------------
-- 5. An approval remembers the discount it was given for.
alter table public.pos_approvals add column amount_minor bigint check (amount_minor is null or amount_minor >= 0);
drop function staff_private.record_pos_approval(uuid, uuid, text, uuid, uuid, boolean);
drop function staff_private.use_pos_approval(uuid, uuid, text, text);
create or replace function staff_private.record_pos_approval(p_tenant uuid, p_register uuid, p_kind text, p_requested_by uuid, p_approver uuid, p_granted boolean, p_amount bigint DEFAULT NULL) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_row public.pos_approvals;
begin
  if p_tenant is null or p_register is null or p_kind is null or p_requested_by is null or p_granted is null then
    raise exception using errcode = '22023', message = 'invalid approval';
  end if;
  insert into public.pos_approvals (tenant_id, register_id, kind, outcome, requested_by_membership_id,
    approver_membership_id, amount_minor)
  values (p_tenant, p_register, p_kind, case when p_granted then 'granted' else 'refused' end, p_requested_by,
    case when p_granted then p_approver else null end, p_amount)
  returning * into v_row;
  return jsonb_build_object('id', v_row.id, 'outcome', v_row.outcome, 'expiresAt', v_row.expires_at,
    'approverName', case when p_granted then
      (select ui.display_name from public.memberships m join public.user_identities ui on ui.id = m.user_identity_id
        where m.tenant_id = p_tenant and m.id = p_approver) end);
end $$;

create or replace function staff_private.use_pos_approval(p_tenant uuid, p_id uuid, p_kind text, p_key text, p_amount bigint DEFAULT NULL) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
  -- The basket grew (or the discount did) after the manager approved it: ask again.
  if v_row.amount_minor is not null and p_amount is not null and p_amount > v_row.amount_minor then
    raise exception using errcode = 'AP403', message = 'approval covers a smaller discount';
  end if;
  update public.pos_approvals set used_at = now(), used_key = p_key where id = v_row.id;
  return v_row.approver_membership_id;
end $$;

grant create on schema staff_private to staff_writer;
alter function staff_private.record_pos_approval(uuid, uuid, text, uuid, uuid, boolean, bigint) owner to staff_writer;
alter function staff_private.use_pos_approval(uuid, uuid, text, text, bigint) owner to staff_writer;
revoke create on schema staff_private from staff_writer;

-- ---------------------------------------------------------------------------------------------------
-- 7. Shop expenses. A mistake is removed by voiding it, so the history stays.
create table public.shop_expenses (
  id uuid primary key,
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  spent_on date not null,
  category text not null check (category in ('rent', 'utilities', 'supplies', 'marketing', 'delivery', 'maintenance', 'other')),
  amount_minor bigint not null check (amount_minor between 1 and 9007199254740991),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  note text check (note is null or length(btrim(note)) between 1 and 300),
  actor_membership_id uuid not null,
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by_membership_id uuid,
  constraint shop_expenses_void check ((voided_at is null) = (voided_by_membership_id is null)),
  constraint shop_expenses_actor_fk foreign key (tenant_id, actor_membership_id)
    references public.memberships (tenant_id, id) on delete restrict,
  constraint shop_expenses_voider_fk foreign key (tenant_id, voided_by_membership_id)
    references public.memberships (tenant_id, id) on delete restrict
);
create index shop_expenses_day on public.shop_expenses (tenant_id, spent_on desc);
alter table public.shop_expenses enable row level security;

create function settings_private.expense_json(e public.shop_expenses) returns jsonb
language sql stable security definer set search_path = '' as $f$
  select jsonb_build_object('id', e.id, 'spentOn', e.spent_on, 'category', e.category, 'amountMinor', e.amount_minor,
    'currency', e.currency, 'note', e.note, 'createdAt', e.created_at,
    'byName', (select coalesce(nullif(btrim(m.staff_display_name), ''), nullif(btrim(u.display_name), ''), u.login_username)
      from public.memberships m left join public.user_identities u on u.id = m.user_identity_id
      where m.tenant_id = e.tenant_id and m.id = e.actor_membership_id))
$f$;
create function settings_private.record_expense(p_tenant uuid, p_id uuid, p_actor uuid, p_spent_on date, p_category text, p_amount bigint, p_note text)
returns jsonb language plpgsql security definer set search_path = '' as $f$
declare e public.shop_expenses; v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  select * into e from public.shop_expenses where id = p_id;
  if found then
    if e.tenant_id <> p_tenant or e.spent_on <> p_spent_on or e.category <> p_category or e.amount_minor <> p_amount
      or e.note is distinct from v_note then raise exception using errcode = 'ID409', message = 'changed expense'; end if;
    return settings_private.expense_json(e);
  end if;
  insert into public.shop_expenses (id, tenant_id, spent_on, category, amount_minor, currency, note, actor_membership_id)
  select p_id, t.id, p_spent_on, p_category, p_amount, t.default_currency, v_note, p_actor
    from public.tenants t where t.id = p_tenant returning * into e;
  return settings_private.expense_json(e);
end $f$;
create function settings_private.void_expense(p_tenant uuid, p_id uuid, p_actor uuid) returns boolean
language plpgsql security definer set search_path = '' as $f$
begin
  update public.shop_expenses set voided_at = now(), voided_by_membership_id = p_actor
    where tenant_id = p_tenant and id = p_id and voided_at is null;
  return found or exists (select 1 from public.shop_expenses where tenant_id = p_tenant and id = p_id);
end $f$;
create function settings_private.list_expenses(p_tenant uuid, p_from date, p_to date) returns jsonb
language sql stable security definer set search_path = '' as $f$
  select jsonb_build_object(
    'items', coalesce(jsonb_agg(settings_private.expense_json(e) order by e.spent_on desc, e.created_at desc), '[]'::jsonb),
    'totalMinor', coalesce(sum(e.amount_minor), 0),
    'currency', (select default_currency from public.tenants where id = p_tenant))
  from public.shop_expenses e
  where e.tenant_id = p_tenant and e.voided_at is null and e.spent_on between p_from and p_to
$f$;
grant create on schema public, settings_private to settings_writer;
alter table public.shop_expenses owner to settings_writer;
alter function settings_private.expense_json(public.shop_expenses) owner to settings_writer;
alter function settings_private.record_expense(uuid, uuid, uuid, date, text, bigint, text) owner to settings_writer;
alter function settings_private.void_expense(uuid, uuid, uuid) owner to settings_writer;
alter function settings_private.list_expenses(uuid, date, date) owner to settings_writer;
revoke create on schema public, settings_private from settings_writer;
create policy settings_writer_all on public.shop_expenses for all to settings_writer using (true) with check (true);
create policy reporting_reader_read on public.shop_expenses for select to reporting_reader using (true);
revoke all on public.shop_expenses from public;
grant select on public.shop_expenses to reporting_reader;
revoke all on function settings_private.expense_json(public.shop_expenses) from public;

-- ---------------------------------------------------------------------------------------------------
-- 8. The activity report. Nothing new is logged: every row is read from the record the action itself wrote,
-- so it covers the past too, all tills and phones, and cannot be switched off or cleared on a device.
do $block$
declare t text;
begin
  foreach t in array array['pos_cash_movements', 'pos_cash_shifts', 'pos_approvals', 'settings_commands', 'payroll_cycle_payments'] loop
    execute format('grant select on public.%I to reporting_reader', t);
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and policyname = 'reporting_reader_read') then
      execute format('create policy reporting_reader_read on public.%I for select to reporting_reader using (true)', t);
    end if;
  end loop;
end $block$;
grant usage on schema cash_drawer_private to reporting_reader;
grant execute on function cash_drawer_private.shift_json(uuid, uuid) to reporting_reader;

-- Staff commands can hold PIN hashes, so only the action, who did it and whom it was about leave this schema.
create function staff_private.command_activity(p_tenant uuid, p_from timestamptz, p_to timestamptz)
returns table (at timestamptz, key text, op text, actor uuid, member uuid)
language sql stable security definer set search_path = '' as $f$
  select c.created_at, c.normalized_key, c.intent ->> 'op', (c.intent ->> 'actor')::uuid,
    coalesce(c.intent ->> 'membership', c.intent ->> 'membershipId', c.response ->> 'membershipId', c.response ->> 'id')::uuid
  from public.staff_commands c
  where c.tenant_id = p_tenant and c.created_at >= p_from and c.created_at < p_to
$f$;
grant create on schema staff_private to staff_writer;
alter function staff_private.command_activity(uuid, timestamptz, timestamptz) owner to staff_writer;
revoke create on schema staff_private from staff_writer;
revoke all on function staff_private.command_activity(uuid, timestamptz, timestamptz) from public;
grant usage on schema staff_private to reporting_reader;
grant execute on function staff_private.command_activity(uuid, timestamptz, timestamptz) to reporting_reader;

create function reporting_private.report_activity(p_tenant uuid, p_from date, p_to date, p_attention boolean, p_limit integer, p_offset integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $f$
declare v_tz text; v_from timestamptz; v_to timestamptz; v_currency text; v_items jsonb; v_total bigint; v_attention bigint; v_shown bigint;
begin
  if p_limit not between 1 and 200 or p_offset < 0 or p_to - p_from > 365 then
    raise exception using errcode = '22023', message = 'invalid activity query'; end if;
  select tz, from_ts, to_ts into v_tz, v_from, v_to from reporting_private.resolve_period(p_tenant, p_from, p_to);
  select default_currency into v_currency from public.tenants where id = p_tenant;
  with e as (
    select m.id::text id, m.occurred_at at, case m.kind when 'in' then 'cash_in' else 'cash_out' end kind, m.operator_membership_id actor,
      m.amount_minor amount, m.kind = 'out' attention, jsonb_build_object('reason', m.reason) details
    from public.pos_cash_movements m where m.tenant_id = p_tenant and m.occurred_at >= v_from and m.occurred_at < v_to
    union all
    select s.id::text, s.closed_at, 'shift_closed', s.closed_by_membership_id, (j.v ->> 'differenceMinor')::bigint,
      coalesce((j.v ->> 'differenceMinor')::bigint, 0) <> 0,
      jsonb_build_object('shiftNumber', s.shift_number,
        'expectedMinor', (j.v ->> 'expectedCashMinor')::bigint, 'countedMinor', s.counted_cash_minor)
    from public.pos_cash_shifts s cross join lateral (select cash_drawer_private.shift_json(p_tenant, s.id) v) j
    where s.tenant_id = p_tenant and s.counted_cash_minor is not null and s.closed_at >= v_from and s.closed_at < v_to
    union all
    select a.id::text, a.created_at, case a.outcome when 'granted' then 'approval_granted' else 'approval_refused' end,
      coalesce(a.approver_membership_id, a.requested_by_membership_id), a.amount_minor, true,
      jsonb_build_object('approvalFor', a.kind, 'requestedBy', reporting_private.member_name(p_tenant, a.requested_by_membership_id))
    from public.pos_approvals a where a.tenant_id = p_tenant and a.created_at >= v_from and a.created_at < v_to
    union all
    select d.id::text, d.created_at, 'discount', d.actor_membership_id, d.discount_total_minor,
      d.discount_total_minor * 5 >= d.basis_minor,
      jsonb_build_object('orderId', d.order_id, 'orderNumber', o.order_number, 'reason', d.reason,
        'percent', round(d.discount_total_minor * 100.0 / nullif(d.basis_minor, 0), 1))
    from public.order_manual_discounts d join public.orders o on o.tenant_id = d.tenant_id and o.id = d.order_id
    where d.tenant_id = p_tenant and d.created_at >= v_from and d.created_at < v_to
    union all
    select r.id::text, r.created_at, 'return', r.actor_membership_id, r.amount_minor, false,
      jsonb_build_object('orderId', r.order_id, 'orderNumber', o.order_number,
        'reason', (select string_agg(distinct rl.reason, ', ') from public.return_lines rl where rl.tenant_id = p_tenant and rl.return_id = r.id))
    from public.returns r join public.orders o on o.tenant_id = r.tenant_id and o.id = r.order_id
    where r.tenant_id = p_tenant and r.created_at >= v_from and r.created_at < v_to
    union all
    select f.id::text, f.settled_at, 'refund_paid', f.settled_by_membership_id, f.amount_minor, true,
      jsonb_build_object('orderId', f.order_id, 'orderNumber', o.order_number, 'method', f.method, 'reason', f.settlement_reference)
    from public.refunds f join public.orders o on o.tenant_id = f.tenant_id and o.id = f.order_id
    where f.tenant_id = p_tenant and f.status = 'succeeded' and f.amount_minor > 0 and f.settled_at >= v_from and f.settled_at < v_to
    union all
    select o.id::text, o.cancelled_at, case when o.delivery_refused_at is null then 'order_cancelled' else 'delivery_refused' end,
      o.cancelled_by_membership_id, o.total_minor, o.delivery_refused_at is not null,
      jsonb_build_object('orderId', o.id, 'orderNumber', o.order_number, 'reason', o.cancellation_reason)
    from public.orders o where o.tenant_id = p_tenant and o.cancelled_at >= v_from and o.cancelled_at < v_to
    union all
    select c.id::text, c.paid_at, 'customer_payment', c.actor_membership_id, c.amount_minor, false,
      jsonb_build_object('customerName', u.name, 'method', c.method)
    from public.customer_payments c join public.customers u on u.tenant_id = c.tenant_id and u.id = c.customer_id
    where c.tenant_id = p_tenant and c.paid_at >= v_from and c.paid_at < v_to
    union all
    select n.id::text, n.created_at, 'price_changed', null, n.amount_minor, true,
      jsonb_build_object('productId', v.product_id, 'productName', pr.name, 'sku', v.sku, 'previousMinor', old.amount_minor)
    from public.variant_prices n
    join public.product_variants v on v.tenant_id = n.tenant_id and v.id = n.variant_id
    join public.products pr on pr.tenant_id = v.tenant_id and pr.id = v.product_id
    cross join lateral (select q.amount_minor from public.variant_prices q where q.tenant_id = n.tenant_id and q.variant_id = n.variant_id
      and q.currency = n.currency and q.created_at < n.created_at order by q.created_at desc, q.id limit 1) old
    where n.tenant_id = p_tenant and n.created_at >= v_from and n.created_at < v_to and old.amount_minor <> n.amount_minor
    union all
    select i.id::text, i.recorded_at, 'stock_adjusted', i.actor_membership_id, null, coalesce(q.units, 0) < 0,
      jsonb_build_object('units', coalesce(q.units, 0), 'productName', q.product_name, 'reason', i.notes)
    from public.inventory_operations i
    left join lateral (select sum(mv.quantity_delta) units, max(pr.name) product_name from public.inventory_movements mv
      join public.product_variants v on v.tenant_id = mv.tenant_id and v.id = mv.variant_id
      join public.products pr on pr.tenant_id = v.tenant_id and pr.id = v.product_id
      where mv.tenant_id = i.tenant_id and mv.operation_id = i.id) q on true
    where i.tenant_id = p_tenant and i.operation_type = 'adjustment' and i.recorded_at >= v_from and i.recorded_at < v_to
    union all
    select x.id::text, x.created_at, 'expense', x.actor_membership_id, x.amount_minor, false,
      jsonb_build_object('category', x.category, 'reason', x.note)
    from public.shop_expenses x where x.tenant_id = p_tenant and x.created_at >= v_from and x.created_at < v_to
    union all
    select g.id::text, g.paid_at, 'payroll_paid', g.paid_by, g.total_minor, false, jsonb_build_object('reason', g.notes)
    from public.payroll_cycle_payments g where g.tenant_id = p_tenant and g.paid_at >= v_from and g.paid_at < v_to
    union all
    select k.normalized_key, k.created_at, 'setting_changed', (k.intent ->> 'actor')::uuid, null, true,
      jsonb_build_object('setting', k.intent ->> 'op',
        'fields', case when jsonb_typeof(k.intent -> 'input') = 'object' then (select jsonb_agg(f order by f) from jsonb_object_keys(k.intent -> 'input') f) else '[]'::jsonb end)
    from public.settings_commands k where k.tenant_id = p_tenant and k.created_at >= v_from and k.created_at < v_to
    union all
    select h.key, h.at, 'staff_changed', h.actor, null, true,
      jsonb_build_object('action', h.op, 'staffName', case when h.member is null then null else reporting_private.member_name(p_tenant, h.member) end)
    from staff_private.command_activity(p_tenant, v_from, v_to) h
  ), counted as (
    select count(*) n, count(*) filter (where attention) a from e
  ), page as (
    select * from e where not coalesce(p_attention, false) or attention order by at desc, kind, id limit p_limit offset p_offset
  )
  select counted.n, counted.a, coalesce((select jsonb_agg(jsonb_build_object('id', kind || ':' || id, 'at', reporting_private.iso(at), 'kind', kind,
      'attention', attention, 'actorName', case when actor is null then null else reporting_private.member_name(p_tenant, actor) end,
      'amountMinor', amount, 'currency', v_currency, 'details', details) order by at desc, kind, id) from page), '[]'::jsonb)
    into v_total, v_attention, v_items from counted;
  v_shown := case when coalesce(p_attention, false) then v_attention else v_total end;
  return jsonb_build_object('period', reporting_private.period_json(v_tz, v_from, v_to), 'items', v_items,
    'totalCount', v_total, 'attentionCount', v_attention,
    'pageInfo', jsonb_build_object('hasMore', p_offset + p_limit < v_shown,
      'nextOffset', case when p_offset + p_limit < v_shown then p_offset + p_limit end));
end $f$;
grant create on schema reporting_private to reporting_reader;
alter function reporting_private.report_activity(uuid, date, date, boolean, integer, integer) owner to reporting_reader;
revoke create on schema reporting_private from reporting_reader;

-- ---------------------------------------------------------------------------------------------------
-- 10. Who may approve at a till, so the cashier picks a name instead of typing one.
create function staff_private.pos_approvers(p_tenant uuid, p_register uuid)
returns table (membership_id uuid, username text, display_name text, permissions text[], has_pin boolean, has_password boolean)
language plpgsql stable security definer set search_path = '' as $f$
declare v_branch uuid;
begin
  select r.branch_id into v_branch from public.registers r where r.tenant_id = p_tenant and r.id = p_register and r.status = 'active';
  if not found then raise exception using errcode = 'ST404', message = 'register not found'; end if;
  return query
    select q.id, q.login_username, q.name, q.perms, q.pin, q.pass from (
      select m.id, ui.login_username, coalesce(nullif(btrim(m.staff_display_name), ''), ui.display_name, ui.login_username) as name,
        array(select k from unnest(array['payments.refund', 'promotions.manage']) k
          where staff_private.covers_permission(p_tenant, m.id, k, v_branch, null)) as perms,
        exists (select 1 from public.staff_pos_pin_credentials c where c.tenant_id = p_tenant and c.membership_id = m.id) as pin,
        exists (select 1 from public.staff_pos_override_credentials c where c.tenant_id = p_tenant and c.membership_id = m.id
          and c.cleared_at is null and c.verifier_algorithm = 'scrypt-hmac-sha256-v2') as pass
      from public.memberships m join public.user_identities ui on ui.id = m.user_identity_id
      where m.tenant_id = p_tenant and m.status = 'active' and ui.login_username is not null
    ) q where cardinality(q.perms) > 0 and (q.pin or q.pass) order by q.name, q.id;
end $f$;

-- 11. A till sign-in for someone who was added without one. Same rules as creating a person with a sign-in.
create function staff_private.add_pos_login(p_tenant uuid, p_actor uuid, p_key text, p_membership uuid, p_subject text, p_username text,
  p_role uuid, p_scope uuid, p_pos_role text, p_pos_permissions text[], p_salt text, p_hash text, p_n integer, p_r integer, p_p integer, p_key_length integer)
returns jsonb language plpgsql security definer set search_path = '' as $f$
declare v_intent jsonb; v_replay jsonb; v_username text := lower(btrim(coalesce(p_username, ''))); v_identity uuid; v_status text;
  v_caller text[]; v_role_status text; v_scope_status text;
begin
  if p_tenant is null or p_actor is null or p_membership is null or p_role is null or p_scope is null or btrim(coalesce(p_subject, '')) = ''
    or p_salt is null or p_hash is null or v_username !~ '^[a-z0-9][a-z0-9._-]{1,30}$' or coalesce(p_pos_role, '') not in ('admin', 'cashier') then
    raise exception using errcode = '22023', message = 'Invalid add-pos-login command'; end if;
  v_intent := jsonb_build_object('op', 'add_pos_login', 'actor', p_actor, 'membershipId', p_membership, 'username', v_username,
    'roleId', p_role, 'accessScopeId', p_scope, 'posRole', p_pos_role);
  v_replay := staff_private.begin_command(p_tenant, p_key, v_intent);
  if v_replay is not null then return v_replay; end if;
  select m.user_identity_id, m.status into v_identity, v_status from public.memberships m where m.tenant_id = p_tenant and m.id = p_membership for update;
  if not found then raise exception using errcode = 'ST404', message = 'Membership not found'; end if;
  if v_status <> 'active' then raise exception using errcode = 'ST409', message = 'Membership is not active'; end if;
  perform staff_private.assert_covers_target(p_tenant, p_actor, p_membership);
  if exists (select 1 from public.user_identities u where u.id = v_identity and u.login_username is not null)
    or exists (select 1 from public.user_identity_provider_bindings b where b.user_identity_id = v_identity and b.provider = 'pos_pin' and b.unlinked_at is null) then
    raise exception using errcode = 'ST409', message = 'This person already has a sign-in'; end if;
  select status into v_role_status from public.roles where tenant_id = p_tenant and id = p_role;
  if not found then raise exception using errcode = 'ST404', message = 'Role not found'; end if;
  select status into v_scope_status from public.access_scopes where tenant_id = p_tenant and id = p_scope;
  if not found then raise exception using errcode = 'ST404', message = 'Access scope not found'; end if;
  if v_role_status <> 'active' or v_scope_status <> 'active' then raise exception using errcode = 'ST409', message = 'Role or access scope is archived'; end if;
  perform staff_private.assert_may_grant_role(p_tenant, p_actor, p_role);
  v_caller := staff_private.tenant_permission_keys(p_tenant, p_actor);
  if exists (select 1 from public.role_permissions rp join public.permissions p on p.id = rp.permission_id and p.status = 'active'
      where rp.tenant_id = p_tenant and rp.role_id = p_role and not (p.key = any (v_caller))) then
    raise exception using errcode = 'ST403', message = 'Assignment would grant permissions the caller does not hold'; end if;
  update public.user_identities set login_username = v_username where id = v_identity;
  insert into public.user_identity_provider_bindings (user_identity_id, provider, provider_subject) values (v_identity, 'pos_pin', btrim(p_subject));
  if not exists (select 1 from public.membership_role_assignments where tenant_id = p_tenant and membership_id = p_membership
      and role_id = p_role and access_scope_id = p_scope and unassigned_at is null) then
    insert into public.membership_role_assignments (tenant_id, membership_id, role_id, access_scope_id) values (p_tenant, p_membership, p_role, p_scope);
  end if;
  insert into public.staff_pos_pin_credentials (tenant_id, membership_id, salt_base64, hash_base64, scrypt_n, scrypt_r, scrypt_p, key_length,
    pos_role, pos_permissions, set_by_membership_id)
  values (p_tenant, p_membership, p_salt, p_hash, p_n, p_r, p_p, p_key_length, p_pos_role, coalesce(p_pos_permissions, '{}'), p_actor)
  on conflict (tenant_id, membership_id) do update set salt_base64 = excluded.salt_base64, hash_base64 = excluded.hash_base64,
    scrypt_n = excluded.scrypt_n, scrypt_r = excluded.scrypt_r, scrypt_p = excluded.scrypt_p, key_length = excluded.key_length,
    pos_role = excluded.pos_role, pos_permissions = excluded.pos_permissions, set_by_membership_id = excluded.set_by_membership_id, updated_at = now();
  return staff_private.finish_command(p_tenant, p_key, v_intent, staff_private.staff_detail_json(p_tenant, p_membership));
end $f$;
grant create on schema staff_private to staff_writer;
alter function staff_private.pos_approvers(uuid, uuid) owner to staff_writer;
alter function staff_private.add_pos_login(uuid, uuid, text, uuid, text, text, uuid, uuid, text, text[], text, text, integer, integer, integer, integer) owner to staff_writer;
revoke create on schema staff_private from staff_writer;

-- 12. Money alerts (a drawer that does not match, the end-of-day summary) go once, and only to the phones of
-- people who may read reports.
create function online_private.claim_money_alert(p_tenant uuid, p_reference text) returns jsonb
language plpgsql security definer set search_path = '' as $f$
declare v_rows integer;
begin
  insert into public.order_push_alerts (tenant_id, order_reference) values (p_tenant, p_reference) on conflict do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('token', d.token, 'locale', d.locale) order by d.token)
    from public.management_push_devices d join public.memberships m on m.id = d.membership_id and m.status = 'active'
    where d.tenant_id = p_tenant and staff_private.holds_permission_anywhere(p_tenant, d.membership_id, 'reports.read')), '[]'::jsonb);
end $f$;

-- 13. Sizes that have never had stock at a location, so a new product can be found and received there.
grant select on public.variant_barcodes to reporting_reader;
create policy reporting_reader_read on public.variant_barcodes for select to reporting_reader using (true);
create function reporting_private.unstocked_variants(p_tenant uuid, p_location uuid, p_search text, p_limit integer)
returns jsonb language sql stable security definer set search_path = '' as $f$
  select coalesce(jsonb_agg(jsonb_build_object('variantId', x.id, 'productId', x.product_id, 'brandId', x.brand_id, 'productName', x.name,
    'sku', x.sku, 'barcode', x.barcode, 'optionSummary', x.options, 'unitCostMinor', x.unit_cost_minor, 'sellingPriceMinor', x.price)
    order by x.name, x.created_at, x.id), '[]'::jsonb)
  from (
    select v.id, v.product_id, pr.brand_id, pr.name, v.sku, v.unit_cost_minor, v.created_at, b.value barcode,
      coalesce((select string_agg(ov.display_value, ' · ' order by o.position, o.id) from public.variant_option_values vo
        join public.product_options o on o.tenant_id = vo.tenant_id and o.id = vo.option_id
        join public.product_option_values ov on ov.tenant_id = vo.tenant_id and ov.id = vo.option_value_id
        where vo.tenant_id = v.tenant_id and vo.variant_id = v.id), v.display_name) options,
      (select vp.amount_minor from public.variant_prices vp join public.tenants t on t.id = vp.tenant_id
        where vp.tenant_id = v.tenant_id and vp.variant_id = v.id and vp.status = 'active' and vp.currency = t.default_currency limit 1) price
    from public.product_variants v
    join public.products pr on pr.tenant_id = v.tenant_id and pr.id = v.product_id and pr.status <> 'archived'
    left join public.variant_barcodes b on b.tenant_id = v.tenant_id and b.variant_id = v.id and b.is_primary and b.status = 'active'
    where v.tenant_id = p_tenant and v.status = 'active'
      and not exists (select 1 from public.inventory_balances i where i.tenant_id = v.tenant_id and i.variant_id = v.id and i.inventory_location_id = p_location)
      and (coalesce(btrim(p_search), '') = '' or position(lower(btrim(p_search)) in lower(pr.name || ' ' || v.sku || ' ' || coalesce(b.value, ''))) > 0)
    order by pr.name, v.created_at, v.id limit least(greatest(p_limit, 1), 1000)
  ) x
$f$;
grant create on schema reporting_private to reporting_reader;
alter function reporting_private.unstocked_variants(uuid, uuid, text, integer) owner to reporting_reader;
revoke create on schema reporting_private from reporting_reader;

-- End of the shop's day (from 21:00 its own time): one summary per business per day, for owners' phones.
create function online_private.claim_day_summaries(p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = '' as $f$
declare t record; v_result jsonb := '[]'; v_devices jsonb; v_day date; v_orders bigint; v_sales bigint; v_refunds bigint; v_gap bigint;
begin
  for t in select x.id, x.default_timezone tz, x.default_currency cur from public.tenants x where x.status = 'active'
      and exists (select 1 from public.management_push_devices d where d.tenant_id = x.id) loop
    continue when extract(hour from p_at at time zone t.tz) < 21;
    v_day := (p_at at time zone t.tz)::date;
    v_devices := online_private.claim_money_alert(t.id, 'day:' || v_day);
    continue when jsonb_array_length(v_devices) = 0;
    select count(*), coalesce(sum(o.total_minor), 0) into v_orders, v_sales from public.orders o
      where o.tenant_id = t.id and o.status <> 'cancelled' and o.currency = t.cur
        and o.placed_at >= v_day::timestamp at time zone t.tz and o.placed_at < (v_day + 1)::timestamp at time zone t.tz;
    select coalesce(sum(r.amount_minor), 0) into v_refunds from public.refunds r
      where r.tenant_id = t.id and r.currency = t.cur and r.status = 'succeeded'
        and r.settled_at >= v_day::timestamp at time zone t.tz and r.settled_at < (v_day + 1)::timestamp at time zone t.tz;
    select coalesce(sum((cash_drawer_private.shift_json(s.tenant_id, s.id) ->> 'differenceMinor')::bigint), 0) into v_gap from public.pos_cash_shifts s
      where s.tenant_id = t.id and s.closed_at >= v_day::timestamp at time zone t.tz and s.closed_at < (v_day + 1)::timestamp at time zone t.tz;
    v_result := v_result || jsonb_build_object('tenantId', t.id, 'day', v_day, 'currency', t.cur, 'orders', v_orders,
      'salesMinor', v_sales, 'refundsMinor', v_refunds, 'drawerDifferenceMinor', v_gap, 'devices', v_devices);
  end loop;
  return v_result;
end $f$;

-- ---------------------------------------------------------------------------------------------------
-- Entry points the API calls: service_role only.
do $block$
declare f text; r text;
begin
  foreach f in array array[
    'attendance_private.set_compensation(uuid, uuid, bigint, bigint, numeric, text, date)',
    'online_private.record_refused_delivery(uuid, uuid, uuid, text, boolean)',
    'online_private.set_order_shipment(uuid, uuid, uuid, text, text)',
    'online_private.cancel_storefront_order(uuid, uuid, text, text)',
    'staff_private.record_pos_approval(uuid, uuid, text, uuid, uuid, boolean, bigint)',
    'staff_private.use_pos_approval(uuid, uuid, text, text, bigint)',
    'settings_private.record_expense(uuid, uuid, uuid, date, text, bigint, text)',
    'settings_private.void_expense(uuid, uuid, uuid)',
    'settings_private.list_expenses(uuid, date, date)',
    'reporting_private.report_activity(uuid, date, date, boolean, integer, integer)',
    'staff_private.pos_approvers(uuid, uuid)',
    'staff_private.add_pos_login(uuid, uuid, text, uuid, text, text, uuid, uuid, text, text[], text, text, integer, integer, integer, integer)',
    'online_private.claim_money_alert(uuid, text)',
    'online_private.claim_day_summaries(timestamptz)',
    'reporting_private.unstocked_variants(uuid, uuid, text, integer)'
  ] loop
    execute format('revoke all on function %s from public', f);
    foreach r in array array['anon', 'authenticated'] loop
      if exists (select 1 from pg_roles where rolname = r) then execute format('revoke all on function %s from %I', f, r); end if;
    end loop;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
  foreach f in array array['public.customer_debt_credits', 'public.order_shipments', 'public.shop_expenses'] loop
    foreach r in array array['anon', 'authenticated'] loop
      if exists (select 1 from pg_roles where rolname = r) then execute format('revoke all on table %s from %I', f, r); end if;
    end loop;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select on public.customer_debt_credits, public.order_shipments to service_role;
  end if;
end;
$block$;

-- Recording a purchase locks the receiving location (SELECT ... FOR SHARE), which PostgreSQL only
-- allows with UPDATE on at least one column. Without it every purchase failed with "permission denied".
-- No function running as suppliers_writer updates a location; this only permits the row lock.
grant update (id) on public.inventory_locations to suppliers_writer;
drop policy if exists suppliers_writer_lock on public.inventory_locations;
create policy suppliers_writer_lock on public.inventory_locations
  for update to suppliers_writer using (true) with check (true);
-- The purchase records its stock receipt through inventory_private.record_operation. EXECUTE was
-- granted when the function was written, but the schema itself was never opened to this role.
grant usage on schema inventory_private to suppliers_writer;

-- Receiving history reads newest first; it used to come back in the random order of its ids.
CREATE OR REPLACE FUNCTION suppliers_private.supplier_receipts(p_tenant uuid, p_supplier uuid, p_locations uuid[], p_after uuid, p_limit integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if p_limit is null or p_limit not between 1 and 101 then raise exception using errcode='22023',message='Invalid page'; end if;
 return (select coalesce(jsonb_agg(jsonb_build_object(
  'operationId',o.id,'receivedAt',o.occurred_at,'supplierId',o.supplier_id,
  'supplierName',o.supplier_name_snapshot,'supplierCode',o.supplier_code_snapshot,'supplierReference',o.supplier_reference,
  'actorMembershipId',o.actor_membership_id,
  'lines',(select jsonb_agg(jsonb_build_object('variantId',m.variant_id,'sku',v.sku,'productName',p.name,
    'quantity',m.quantity_delta,'inventoryLocationId',m.inventory_location_id,'inventoryLocationName',l.display_name,'branchId',l.branch_id) order by m.line_number)
    from public.inventory_movements m
    join public.product_variants v on v.tenant_id=m.tenant_id and v.id=m.variant_id
    join public.products p on p.tenant_id=v.tenant_id and p.id=v.product_id
    join public.inventory_locations l on l.tenant_id=m.tenant_id and l.id=m.inventory_location_id
    where m.tenant_id=p_tenant and m.operation_id=o.id)
 ) order by o.occurred_at desc,o.id desc),'[]'::jsonb) from (
  select * from public.inventory_operations o where o.tenant_id=p_tenant and o.supplier_id=p_supplier and o.operation_type='receipt'
  and (p_after is null or (o.occurred_at,o.id)<(select c.occurred_at,c.id from public.inventory_operations c where c.tenant_id=p_tenant and c.id=p_after))
  and (p_locations is null or not exists(select 1 from public.inventory_movements m where m.tenant_id=p_tenant and m.operation_id=o.id and not (m.inventory_location_id=any(p_locations))))
  order by o.occurred_at desc,o.id desc limit p_limit
 ) o);
end $function$;
