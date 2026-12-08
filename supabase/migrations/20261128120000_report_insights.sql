-- Business insights report: one period-bound read that answers the owner's everyday questions in one
-- place — how customers paid, when the shop is busy (hour of day / day of week), which categories sell,
-- estimated gross profit on what was sold, who the best customers are and how many are new, how the
-- website orders are moving, what was cancelled, what the stock on hand is worth, and who owes whom.
--
-- Definitions (all money grouped by currency, never summed across currencies):
--   * Sales lines/orders are orders currently status='placed' with placed_at in the period (same basis
--     as report_summary). Line net = line_total_minor - Σ order_line_adjustments.discount_minor.
--   * Estimated cost of goods uses each item's CURRENT unit cost (there is no historical cost ledger);
--     lines whose item has no recorded unit cost are excluded from the profit figure and counted in
--     unitsWithoutCost / netSalesWithoutCostMinor so the client can say how complete the estimate is.
--   * paymentMethods: captured (or later refunded) payments on those placed orders, by method.
--   * codAwaitingCollectionMinor and the customer/supplier balances are CURRENT obligations (not
--     period-bound), like pendingRefundMinor in report_summary.
--   * newCustomers: identified customers whose first-ever placed order falls in the period; returning
--     customers ordered in the period and had a placed order before it. walkInOrders have no customer.
--   * Stock value / out-of-stock / running-low are current state. Running low = 1..p_low_stock units
--     on hand in total across locations for a non-archived item of a non-archived product.
--
-- Same boundary as the other reports: SECURITY DEFINER owned by reporting_reader, EXECUTE for
-- service_role only, tenant derived from the authorization proof server-side, no writes.

-- reporting_reader is nobypassrls: each RLS-protected table needs a SELECT grant AND a read policy.
do $block$
declare t text;
begin
  foreach t in array array[
    'payments', 'customers', 'categories', 'product_categories', 'fulfillment_lines',
    'customer_sale_debts', 'customer_payments', 'supplier_purchases', 'supplier_payments'
  ] loop
    execute format('grant select on public.%I to reporting_reader', t);
    execute format('create policy reporting_reader_read on public.%I for select to reporting_reader using (true)', t);
  end loop;
end;
$block$;

create function reporting_private.report_insights(p_tenant uuid, p_from date, p_to date, p_low_stock integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $f$
declare
  v_tz text; v_from timestamptz; v_to timestamptz; v_currency text;
  v_sales jsonb; v_payments jsonb; v_hours jsonb; v_weekdays jsonb; v_categories jsonb;
  v_customers jsonb; v_top_customers jsonb; v_online jsonb; v_online_money jsonb;
  v_cancellations jsonb; v_stock jsonb; v_stock_value jsonb; v_balances jsonb;
begin
  if p_low_stock is null or p_low_stock not between 1 and 1000 then
    raise exception using errcode = '22023', message = 'invalid low stock threshold';
  end if;
  select tz, from_ts, to_ts into v_tz, v_from, v_to from reporting_private.resolve_period(p_tenant, p_from, p_to);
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
    select extract(isodow from (placed_at at time zone v_tz))::int d, currency, count(*) cnt,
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
$f$;

grant create on schema reporting_private to reporting_reader;
alter function reporting_private.report_insights(uuid, date, date, integer) owner to reporting_reader;
revoke create on schema reporting_private from reporting_reader;

revoke all on function reporting_private.report_insights(uuid, date, date, integer)
  from public, anon, authenticated, service_role;
do $block$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function reporting_private.report_insights(uuid, date, date, integer) to service_role;
  end if;
end;
$block$;
