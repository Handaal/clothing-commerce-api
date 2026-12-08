-- Product lifecycle report ("حركة المنتج", SDK 0.67): every product in the catalogue, and for one product
-- the full story of what happened to it, newest first:
--   * added to the catalogue, each size/colour added later, every price it was given (old prices are kept
--     archived by the catalogue writer, so the price history is real),
--   * stock: opening stock, receipts (supplier, reference and unit cost when bought on a supplier purchase),
--     adjustments, corrections, transfers between locations and manual stock issues — each with the person
--     who did it, where, and the note they wrote,
--   * sales (till or website, order number, cashier, customer, quantity, unit price, net after discounts),
--     cancellations (who and why), website orders shipped (who, from where), returns (reason, restocked or
--     not, refund amount, who),
--   * put on a sale/offer, published on the website, archived (with the reason).
-- Sale and return stock movements are not listed twice: the order and return events already carry them.
--
-- Money is never summed across currencies. Profit uses each item's CURRENT unit cost, like the other
-- reports; lines without a cost are left out of the profit figure.
--
-- Same boundary as the other reports: SECURITY DEFINER owned by reporting_reader, EXECUTE for
-- service_role only, tenant derived from the authorization proof server-side, no writes.

-- reporting_reader is nobypassrls: each RLS-protected table needs a SELECT grant AND a read policy.
do $block$
declare t text;
begin
  foreach t in array array[
    'fulfillments', 'supplier_purchase_items', 'catalog_sales', 'catalog_sale_products',
    'variant_option_values', 'product_option_values', 'product_options'
  ] loop
    execute format('grant select on public.%I to reporting_reader', t);
    if not exists (
      select 1 from pg_catalog.pg_policies
      where schemaname = 'public' and tablename = t and policyname = 'reporting_reader_read'
    ) then
      execute format('create policy reporting_reader_read on public.%I for select to reporting_reader using (true)', t);
    end if;
  end loop;
end;
$block$;

-- A readable name for a person: the staff name, else the account name, else the username.
create function reporting_private.member_name(p_tenant uuid, p_membership uuid)
returns text language sql stable security definer set search_path = '' as $f$
  select coalesce(nullif(pg_catalog.btrim(m.staff_display_name), ''), nullif(pg_catalog.btrim(u.display_name), ''),
    u.login_username)
  from public.memberships m
  left join public.user_identities u on u.id = m.user_identity_id
  where m.tenant_id = p_tenant and m.id = p_membership
$f$;

-- A readable name for a size/colour: its own name, else its option values ("M / Black"), else the SKU.
create function reporting_private.variant_label(p_tenant uuid, p_variant uuid)
returns text language sql stable security definer set search_path = '' as $f$
  select coalesce(
    nullif(pg_catalog.btrim(v.display_name), ''),
    (select pg_catalog.string_agg(pov.display_value, ' / ' order by po.position, po.name)
       from public.variant_option_values vov
       join public.product_option_values pov on pov.tenant_id = vov.tenant_id and pov.id = vov.option_value_id
       join public.product_options po on po.tenant_id = vov.tenant_id and po.id = vov.option_id
      where vov.tenant_id = p_tenant and vov.variant_id = v.id),
    v.sku)
  from public.product_variants v
  where v.tenant_id = p_tenant and v.id = p_variant
$f$;

-- ---- The product list ----
-- p_status: 'active' (not archived), 'archived' or 'all'. p_search matches the name, style code or any SKU.
create function reporting_private.report_product_lifecycle_list(
  p_tenant uuid, p_search text, p_status text, p_limit integer, p_offset integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $f$
declare
  v_search text := nullif(pg_catalog.lower(pg_catalog.btrim(coalesce(p_search, ''))), '');
  v_items jsonb; v_more boolean;
begin
  if p_status is null or p_status not in ('active', 'archived', 'all') then
    raise exception using errcode = '22023', message = 'invalid product status filter';
  end if;
  if p_limit is null or p_limit not between 1 and 200 or p_offset is null or p_offset < 0 then
    raise exception using errcode = '22023', message = 'invalid page';
  end if;

  with p as (
    select pr.id, pr.name, pr.style_code, pr.status, pr.archived_at, pr.created_at, b.display_name brand
    from public.products pr
    left join public.brands b on b.tenant_id = pr.tenant_id and b.id = pr.brand_id
    where pr.tenant_id = p_tenant
      and (p_status = 'all'
        or (p_status = 'active' and pr.archived_at is null)
        or (p_status = 'archived' and pr.archived_at is not null))
      and (v_search is null
        or pg_catalog.strpos(pg_catalog.lower(pr.name), v_search) > 0
        or pg_catalog.strpos(pg_catalog.lower(coalesce(pr.style_code, '')), v_search) > 0
        or exists (select 1 from public.product_variants v
          where v.tenant_id = pr.tenant_id and v.product_id = pr.id
            and pg_catalog.strpos(pg_catalog.lower(v.sku), v_search) > 0))
    order by pg_catalog.lower(pr.name), pr.id
    limit p_limit + 1 offset p_offset
  ), rows as (
    select p.*,
      (select count(*) from public.product_variants v where v.tenant_id = p_tenant and v.product_id = p.id) variants,
      (select coalesce(sum(bal.on_hand_quantity), 0) from public.inventory_balances bal
        join public.product_variants v on v.tenant_id = bal.tenant_id and v.id = bal.variant_id
        where bal.tenant_id = p_tenant and v.product_id = p.id) on_hand,
      (select coalesce(sum(ol.quantity), 0) from public.order_lines ol
        join public.orders o on o.tenant_id = ol.tenant_id and o.id = ol.order_id
        where ol.tenant_id = p_tenant and ol.product_id = p.id and o.status = 'placed') sold,
      (select max(o.placed_at) from public.order_lines ol
        join public.orders o on o.tenant_id = ol.tenant_id and o.id = ol.order_id
        where ol.tenant_id = p_tenant and ol.product_id = p.id and o.status = 'placed') last_sold,
      (select max(op.occurred_at) from public.inventory_movements m
        join public.inventory_operations op on op.tenant_id = m.tenant_id and op.id = m.operation_id
        join public.product_variants v on v.tenant_id = m.tenant_id and v.id = m.variant_id
        where m.tenant_id = p_tenant and v.product_id = p.id) last_movement,
      row_number() over () rn
    from p
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'productId', r.id,
      'name', r.name,
      'styleCode', r.style_code,
      'brandName', r.brand,
      'archived', r.archived_at is not null,
      'createdAt', reporting_private.iso(r.created_at),
      'variantCount', r.variants,
      'onHandQuantity', r.on_hand,
      'unitsSold', r.sold,
      'lastSoldAt', reporting_private.iso(r.last_sold),
      'lastActivityAt', reporting_private.iso(greatest(r.created_at, r.last_sold, r.last_movement))
    ) order by r.rn) filter (where r.rn <= p_limit), '[]'::jsonb),
    coalesce(bool_or(r.rn > p_limit), false)
  into v_items, v_more
  from rows r;

  return jsonb_build_object('items', v_items,
    'pageInfo', jsonb_build_object('hasMore', v_more,
      'nextOffset', case when v_more then p_offset + p_limit else null end));
end;
$f$;

-- ---- One product's story ----
-- Returns null when the product does not belong to the tenant. p_limit caps the events (newest kept).
create function reporting_private.report_product_lifecycle(p_tenant uuid, p_product uuid, p_limit integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $f$
declare
  v_product jsonb; v_variants jsonb; v_summary jsonb; v_sales jsonb; v_events jsonb; v_total integer;
begin
  if p_limit is null or p_limit not between 1 and 1000 then
    raise exception using errcode = '22023', message = 'invalid event limit';
  end if;
  if not exists (select 1 from public.products where tenant_id = p_tenant and id = p_product) then
    return null;
  end if;

  select jsonb_build_object(
      'productId', pr.id,
      'name', pr.name,
      'styleCode', pr.style_code,
      'brandName', b.display_name,
      'categoryNames', coalesce((select jsonb_agg(c.name order by c.name)
        from public.product_categories pc
        join public.categories c on c.tenant_id = pc.tenant_id and c.id = pc.category_id
        where pc.tenant_id = p_tenant and pc.product_id = pr.id), '[]'::jsonb),
      'archived', pr.archived_at is not null,
      'archivedAt', reporting_private.iso(pr.archived_at),
      'archiveReason', pr.archive_reason,
      'onWebsite', pr.storefront_status = 'published',
      'publishedAt', reporting_private.iso(pr.storefront_published_at),
      'createdAt', reporting_private.iso(pr.created_at))
  into v_product
  from public.products pr
  left join public.brands b on b.tenant_id = pr.tenant_id and b.id = pr.brand_id
  where pr.tenant_id = p_tenant and pr.id = p_product;

  select coalesce(jsonb_agg(jsonb_build_object(
      'variantId', v.id,
      'label', reporting_private.variant_label(p_tenant, v.id),
      'sku', v.sku,
      'archived', v.archived_at is not null,
      'priceMinor', price.amount_minor,
      'currency', price.currency,
      'unitCostMinor', v.unit_cost_minor,
      'onHandQuantity', coalesce((select sum(bal.on_hand_quantity) from public.inventory_balances bal
        where bal.tenant_id = p_tenant and bal.variant_id = v.id), 0),
      'unitsSold', coalesce((select sum(ol.quantity) from public.order_lines ol
        join public.orders o on o.tenant_id = ol.tenant_id and o.id = ol.order_id
        where ol.tenant_id = p_tenant and ol.variant_id = v.id and o.status = 'placed'), 0),
      'createdAt', reporting_private.iso(v.created_at)
    ) order by v.created_at, v.sku), '[]'::jsonb)
  into v_variants
  from public.product_variants v
  left join lateral (
    select vp.amount_minor, vp.currency from public.variant_prices vp
    where vp.tenant_id = p_tenant and vp.variant_id = v.id and vp.status = 'active'
    order by vp.created_at desc limit 1
  ) price on true
  where v.tenant_id = p_tenant and v.product_id = p_product;

  -- Sales per currency (placed orders only), net of line discounts, with estimated profit.
  with l as (
    select o.currency, o.id order_id, ol.quantity qty, v.unit_cost_minor cost,
      ol.line_total_minor - coalesce((select sum(a.discount_minor) from public.order_line_adjustments a
        where a.tenant_id = ol.tenant_id and a.order_line_id = ol.id), 0) net
    from public.order_lines ol
    join public.orders o on o.tenant_id = ol.tenant_id and o.id = ol.order_id
    left join public.product_variants v on v.tenant_id = ol.tenant_id and v.id = ol.variant_id
    where ol.tenant_id = p_tenant and ol.product_id = p_product and o.status = 'placed'
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'currency', s.currency, 'orderCount', s.orders, 'unitsSold', s.units, 'netSalesMinor', s.net,
      'estimatedProfitMinor', case when s.units_with_cost = 0 then null else s.net_with_cost - s.cogs end,
      'unitsWithoutCost', s.units - s.units_with_cost
    ) order by s.currency), '[]'::jsonb)
  into v_sales
  from (
    select currency, count(distinct order_id) orders, sum(qty) units, sum(net) net,
      coalesce(sum(qty) filter (where cost is not null), 0) units_with_cost,
      coalesce(sum(net) filter (where cost is not null), 0) net_with_cost,
      coalesce(sum(qty * cost) filter (where cost is not null), 0) cogs
    from l group by currency
  ) s;

  select jsonb_build_object(
      'onHandQuantity', coalesce((select sum(bal.on_hand_quantity) from public.inventory_balances bal
        join public.product_variants v on v.tenant_id = bal.tenant_id and v.id = bal.variant_id
        where bal.tenant_id = p_tenant and v.product_id = p_product), 0),
      'unitsReceived', coalesce((select sum(m.quantity_delta) from public.inventory_movements m
        join public.inventory_operations op on op.tenant_id = m.tenant_id and op.id = m.operation_id
        join public.product_variants v on v.tenant_id = m.tenant_id and v.id = m.variant_id
        where m.tenant_id = p_tenant and v.product_id = p_product
          and op.operation_type in ('opening', 'receipt') and m.quantity_delta > 0), 0),
      'unitsSold', coalesce((select sum(ol.quantity) from public.order_lines ol
        join public.orders o on o.tenant_id = ol.tenant_id and o.id = ol.order_id
        where ol.tenant_id = p_tenant and ol.product_id = p_product and o.status = 'placed'), 0),
      'unitsReturned', coalesce((select sum(rl.quantity) from public.return_lines rl
        join public.product_variants v on v.tenant_id = rl.tenant_id and v.id = rl.variant_id
        where rl.tenant_id = p_tenant and v.product_id = p_product), 0),
      'firstSoldAt', reporting_private.iso((select min(o.placed_at) from public.order_lines ol
        join public.orders o on o.tenant_id = ol.tenant_id and o.id = ol.order_id
        where ol.tenant_id = p_tenant and ol.product_id = p_product and o.status = 'placed')),
      'lastSoldAt', reporting_private.iso((select max(o.placed_at) from public.order_lines ol
        join public.orders o on o.tenant_id = ol.tenant_id and o.id = ol.order_id
        where ol.tenant_id = p_tenant and ol.product_id = p_product and o.status = 'placed')),
      'lastReceivedAt', reporting_private.iso((select max(op.occurred_at) from public.inventory_movements m
        join public.inventory_operations op on op.tenant_id = m.tenant_id and op.id = m.operation_id
        join public.product_variants v on v.tenant_id = m.tenant_id and v.id = m.variant_id
        where m.tenant_id = p_tenant and v.product_id = p_product
          and op.operation_type in ('opening', 'receipt') and m.quantity_delta > 0)),
      'salesByCurrency', v_sales)
  into v_summary;

  -- Every event, one row each, then the newest p_limit of them.
  with pv as (
    select v.id, v.created_at, v.archived_at, v.archive_reason from public.product_variants v
    where v.tenant_id = p_tenant and v.product_id = p_product
  ), pr as (
    select * from public.products where tenant_id = p_tenant and id = p_product
  ), shipped_ops as (
    select f.inventory_operation_id id from public.fulfillments f
    where f.tenant_id = p_tenant and f.inventory_operation_id is not null
  ), stock as (
    -- One row per stock operation and size: net change, units in/out, from/to locations.
    select op.id op_id, op.operation_type, op.occurred_at, op.actor_membership_id, op.notes,
      op.supplier_name_snapshot, op.supplier_reference, m.variant_id,
      sum(m.quantity_delta) net,
      sum(greatest(m.quantity_delta, 0)) units_in,
      pg_catalog.string_agg(distinct loc.display_name, ', ') filter (where m.quantity_delta < 0) from_loc,
      pg_catalog.string_agg(distinct loc.display_name, ', ') filter (where m.quantity_delta > 0) to_loc
    from public.inventory_movements m
    join pv on pv.id = m.variant_id
    join public.inventory_operations op on op.tenant_id = m.tenant_id and op.id = m.operation_id
    left join public.inventory_locations loc on loc.tenant_id = m.tenant_id and loc.id = m.inventory_location_id
    where m.tenant_id = p_tenant
      and op.operation_type not in ('sale', 'return')
      and op.id not in (select id from shipped_ops)
    group by op.id, op.operation_type, op.occurred_at, op.actor_membership_id, op.notes,
      op.supplier_name_snapshot, op.supplier_reference, m.variant_id
  ), ev as (
    select pr.created_at at, jsonb_build_object('kind', 'product_created') body from pr
    union all
    -- Sizes added after the product itself (those created with it are part of "added").
    select pv.created_at, jsonb_build_object('kind', 'variant_added', 'variantId', pv.id)
    from pv, pr where pv.created_at > pr.created_at + interval '2 minutes'
    union all
    select vp.created_at, jsonb_build_object('kind', 'price_set', 'variantId', vp.variant_id,
      'amountMinor', vp.amount_minor, 'currency', vp.currency)
    from public.variant_prices vp join pv on pv.id = vp.variant_id
    where vp.tenant_id = p_tenant
    union all
    select s.occurred_at, jsonb_build_object(
      'kind', case s.operation_type
        when 'opening' then 'opening_stock' when 'receipt' then 'stock_received'
        when 'adjustment' then 'stock_adjusted' when 'correction' then 'stock_corrected'
        when 'transfer' then 'stock_transferred' else 'stock_issued' end,
      'variantId', s.variant_id,
      'quantity', case when s.operation_type = 'transfer' then s.units_in else s.net end,
      'fromLocation', s.from_loc, 'toLocation', s.to_loc,
      'actorName', reporting_private.member_name(p_tenant, s.actor_membership_id),
      'note', s.notes,
      'supplierName', coalesce(sp.supplier_name_snapshot, s.supplier_name_snapshot),
      'reference', coalesce(sp.supplier_reference, s.supplier_reference),
      'unitCostMinor', spi.unit_cost_minor, 'currency', sp.currency)
    from stock s
    left join public.supplier_purchases sp on sp.tenant_id = p_tenant and sp.inventory_operation_id = s.op_id
    left join lateral (
      select i.unit_cost_minor from public.supplier_purchase_items i
      where i.tenant_id = p_tenant and i.purchase_id = sp.id and i.variant_id = s.variant_id
      order by i.line_number limit 1
    ) spi on true
    where s.net <> 0 or s.operation_type = 'transfer'
    union all
    -- Sales (every order ever placed, including ones cancelled later).
    select o.placed_at, jsonb_build_object('kind', 'sold', 'variantId', ol.variant_id,
      'quantity', ol.quantity, 'unitPriceMinor', ol.unit_price_minor,
      'amountMinor', ol.line_total_minor - coalesce((select sum(a.discount_minor)
        from public.order_line_adjustments a where a.tenant_id = ol.tenant_id and a.order_line_id = ol.id), 0),
      'currency', o.currency, 'orderNumber', o.order_number, 'channel', o.channel,
      'actorName', reporting_private.member_name(p_tenant, o.actor_membership_id),
      'customerName', coalesce(nullif(pg_catalog.btrim(o.customer_snapshot->>'name'), ''), c.name),
      'cancelledLater', o.status = 'cancelled')
    from public.order_lines ol
    join public.orders o on o.tenant_id = ol.tenant_id and o.id = ol.order_id
    left join public.customers c on c.tenant_id = o.tenant_id and c.id = o.customer_id
    where ol.tenant_id = p_tenant and ol.product_id = p_product and o.placed_at is not null
    union all
    select o.cancelled_at, jsonb_build_object('kind', 'sale_cancelled', 'variantId', ol.variant_id,
      'quantity', ol.quantity, 'orderNumber', o.order_number, 'channel', o.channel,
      'actorName', reporting_private.member_name(p_tenant, o.cancelled_by_membership_id),
      'reason', o.cancellation_reason)
    from public.order_lines ol
    join public.orders o on o.tenant_id = ol.tenant_id and o.id = ol.order_id
    where ol.tenant_id = p_tenant and ol.product_id = p_product and o.status = 'cancelled'
    union all
    select f.fulfilled_at, jsonb_build_object('kind', 'order_shipped', 'variantId', fl.variant_id,
      'quantity', fl.quantity, 'orderNumber', o.order_number, 'channel', o.channel,
      'actorName', reporting_private.member_name(p_tenant, f.actor_membership_id),
      'fromLocation', loc.display_name)
    from public.fulfillment_lines fl
    join pv on pv.id = fl.variant_id
    join public.fulfillments f on f.tenant_id = fl.tenant_id and f.id = fl.fulfillment_id
    join public.orders o on o.tenant_id = fl.tenant_id and o.id = fl.order_id
    left join public.inventory_locations loc on loc.tenant_id = f.tenant_id and loc.id = f.inventory_location_id
    where fl.tenant_id = p_tenant
    union all
    select r.created_at, jsonb_build_object('kind', 'returned', 'variantId', rl.variant_id,
      'quantity', rl.quantity, 'amountMinor', rl.amount_minor, 'currency', r.currency,
      'orderNumber', o.order_number, 'channel', r.channel,
      'actorName', reporting_private.member_name(p_tenant, r.actor_membership_id),
      'reason', rl.reason, 'restocked', rl.disposition = 'restock', 'toLocation', loc.display_name)
    from public.return_lines rl
    join pv on pv.id = rl.variant_id
    join public.returns r on r.tenant_id = rl.tenant_id and r.id = rl.return_id
    left join public.orders o on o.tenant_id = r.tenant_id and o.id = r.order_id
    left join public.inventory_locations loc on loc.tenant_id = r.tenant_id and loc.id = r.inventory_location_id
    where rl.tenant_id = p_tenant
    union all
    select csp.created_at, jsonb_build_object('kind', 'added_to_sale', 'saleName', cs.name,
      'percentBp', cs.benefit_percent_bp, 'amountMinor', cs.benefit_amount_minor, 'currency', cs.benefit_currency,
      'startsAt', reporting_private.iso(cs.starts_at), 'endsAt', reporting_private.iso(cs.ends_at))
    from public.catalog_sale_products csp
    join public.catalog_sales cs on cs.tenant_id = csp.tenant_id and cs.id = csp.sale_id
    where csp.tenant_id = p_tenant and csp.product_id = p_product
    union all
    select pr.storefront_published_at, jsonb_build_object('kind', 'published_online')
    from pr where pr.storefront_published_at is not null
    union all
    select pr.archived_at, jsonb_build_object('kind', 'archived', 'reason', pr.archive_reason)
    from pr where pr.archived_at is not null
    union all
    select pv.archived_at, jsonb_build_object('kind', 'variant_archived', 'variantId', pv.id, 'reason', pv.archive_reason)
    from pv, pr where pv.archived_at is not null and pr.archived_at is distinct from pv.archived_at
  ), ranked as (
    select at, body, row_number() over (order by at desc, body->>'kind') rn, count(*) over () total
    from ev where at is not null
  )
  select coalesce(jsonb_agg(
      ranked.body
        || jsonb_build_object('at', reporting_private.iso(ranked.at))
        || case when ranked.body ? 'variantId'
             then jsonb_build_object('variantLabel',
               reporting_private.variant_label(p_tenant, (ranked.body->>'variantId')::uuid))
             else '{}'::jsonb end
      order by ranked.rn) filter (where ranked.rn <= p_limit), '[]'::jsonb),
    coalesce(max(ranked.total), 0)
  into v_events, v_total
  from ranked;

  return jsonb_build_object(
    'product', v_product,
    'variants', v_variants,
    'summary', v_summary,
    'events', v_events,
    'eventCount', v_total,
    'truncated', v_total > p_limit);
end;
$f$;

grant create on schema reporting_private to reporting_reader;
alter function reporting_private.member_name(uuid, uuid) owner to reporting_reader;
alter function reporting_private.variant_label(uuid, uuid) owner to reporting_reader;
alter function reporting_private.report_product_lifecycle_list(uuid, text, text, integer, integer) owner to reporting_reader;
alter function reporting_private.report_product_lifecycle(uuid, uuid, integer) owner to reporting_reader;
revoke create on schema reporting_private from reporting_reader;

do $block$
declare f text;
begin
  foreach f in array array[
    'reporting_private.member_name(uuid, uuid)',
    'reporting_private.variant_label(uuid, uuid)',
    'reporting_private.report_product_lifecycle_list(uuid, text, text, integer, integer)',
    'reporting_private.report_product_lifecycle(uuid, uuid, integer)'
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
