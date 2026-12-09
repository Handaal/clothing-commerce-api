-- Daily sales report (SDK 0.59): one row per tenant-local calendar day in the period, with the context
-- an owner wants when looking at a single day: how many orders (till vs website), how many pieces left
-- the shop, gross / discounts / net, average basket, items per order, estimated gross profit, returns
-- booked that day, distinct customers, the busiest hour, how customers paid, and the day's top 5 items.
--
-- Definitions follow report_insights (money grouped by currency, never summed across currencies):
--   * Sales = orders currently status='placed' with placed_at on that local day.
--   * Line net = line_total_minor - sum(order_line_adjustments.discount_minor) (promotions + cashier
--     discounts, migration 20261129120000). Delivery fees are reported separately, never as sales.
--   * Estimated profit uses each item's CURRENT unit cost; lines without a cost are excluded from the
--     profit figure (unitsWithoutCost says how complete it is).
--   * Returns are counted on the day the return was recorded (returns.created_at), refunds = returns
--     amount on that day.
--   * Every day in the period is present: a day with no sales is a zero row in the tenant's default
--     currency, so charts never skip days. The period is capped at 366 days.
--
-- Same boundary as the other reports: SECURITY DEFINER owned by reporting_reader, EXECUTE for
-- service_role only, tenant derived from the authorization proof server-side, no writes.

create or replace function reporting_private.report_daily_sales(p_tenant uuid, p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = '' as $f$
declare
  v_tz text; v_from timestamptz; v_to timestamptz; v_currency text; v_days jsonb;
begin
  if p_to - p_from > 365 then
    raise exception using errcode = '22023', message = 'daily report period too long';
  end if;
  select tz, from_ts, to_ts into v_tz, v_from, v_to from reporting_private.resolve_period(p_tenant, p_from, p_to);
  select default_currency into v_currency from public.tenants where id = p_tenant;

  with o as (
    select id, currency, channel, customer_id, (placed_at at time zone v_tz) local_ts,
      (placed_at at time zone v_tz)::date d, total_minor - delivery_fee_minor net, delivery_fee_minor fee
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
    select (r.created_at at time zone v_tz)::date d, r.currency,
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
$f$;

grant create on schema reporting_private to reporting_reader;
alter function reporting_private.report_daily_sales(uuid, date, date) owner to reporting_reader;
revoke create on schema reporting_private from reporting_reader;

revoke all on function reporting_private.report_daily_sales(uuid, date, date) from public;
do $block$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function reporting_private.report_daily_sales(uuid, date, date) from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on function reporting_private.report_daily_sales(uuid, date, date) from authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function reporting_private.report_daily_sales(uuid, date, date) to service_role;
  end if;
end;
$block$;
