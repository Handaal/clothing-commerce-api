-- Mixed-brand orders (ADR-024 amendment, 2026-11-28).
--
-- Brand is a per-LINE reporting dimension ("how many items sold per brand"), not an ownership boundary:
-- a store buys stock from many brands and sells it itself, so one sale / one checkout may mix brands.
--
-- * order_lines.brand_id keeps the line's PRODUCT brand (still enforced by the composite FK to
--   products(tenant_id, brand_id, id)); the FK that forced line.brand_id = order.brand_id is dropped
--   and replaced by a plain line -> order FK.
-- * orders.brand_id stays NOT NULL as the order's HOME brand: the storefront brand whose checkout /
--   delivery settings were used (ONLINE) or the first line's brand (POS). Receipts, numbering, order
--   routing/authorization and return requests keep using it unchanged.
-- * Branch brand carriage (branch_brands) is no longer a sale gate: record_sale stops raising PS023
--   and the offline grant catalog includes every brand's products (stock decides what sells).
-- * create_order takes each line's brand from the line JSON; storefront checkout sells any published tenant product; brand-scoped
--   promotions apply when any basket line is of that brand; the brand sales report attributes each
--   line to its own brand and adds itemsSold.
--
-- Append-only: functions are redefined with CREATE OR REPLACE (owners and grants are preserved).

alter table public.order_lines drop constraint if exists order_lines_order_brand_tenant_fk;
do $block$
begin
  if not exists (select 1 from pg_catalog.pg_constraint
    where conrelid = 'public.order_lines'::regclass and conname = 'order_lines_order_tenant_fk') then
    alter table public.order_lines
      add constraint order_lines_order_tenant_fk
        foreign key (tenant_id, order_id) references public.orders (tenant_id, id) on delete restrict;
  end if;
end;
$block$;
create index if not exists order_lines_tenant_brand_idx on public.order_lines (tenant_id, brand_id);

-- create_order: each line carries its own product's brand (line 'brand_id'); p_brand_id is the order's
-- home brand.
CREATE OR REPLACE FUNCTION orders_private.create_order(p_tenant_id uuid, p_channel text, p_currency text, p_brand_id uuid, p_branch_id uuid, p_register_id uuid, p_actor_membership_id uuid, p_idempotency_key text, p_placed_at timestamp with time zone, p_notes text, p_lines jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  bigint_max constant numeric := 9223372036854775807;
  v_norm text := lower(btrim(p_idempotency_key));
  v_fingerprint text;
  v_existing_id uuid;
  v_existing_fingerprint text;
  v_order_id uuid;
  v_order_number text;
  v_next bigint;
  v_element jsonb;
  v_quantity bigint;
  v_unit_price bigint;
  v_line_total numeric;
  v_total numeric := 0;
  v_line_number integer;
begin
  if p_tenant_id is null or p_brand_id is null then
    raise exception using errcode = '22004', message = 'tenant and brand are required';
  end if;
  if p_channel not in ('pos', 'online') then
    raise exception using errcode = '22023', message = 'channel must be pos or online';
  end if;
  if p_currency is null or p_currency !~ '^[A-Z]{3}$' then
    raise exception using errcode = '22023', message = 'currency must be an uppercase ISO 4217 code';
  end if;
  if p_channel = 'pos' and (p_branch_id is null or p_register_id is null) then
    raise exception using errcode = '22023', message = 'pos orders require a branch and a register';
  end if;
  if p_channel = 'online' and (p_branch_id is not null or p_register_id is not null) then
    raise exception using errcode = '22023', message = 'online orders must not carry a branch or register';
  end if;
  if pg_catalog.jsonb_typeof(p_lines) is distinct from 'array'
    or pg_catalog.jsonb_array_length(p_lines) = 0 then
    raise exception using errcode = '22023', message = 'an order must contain at least one line';
  end if;
  if p_idempotency_key is not null and v_norm = '' then
    raise exception using errcode = '22023', message = 'idempotency_key must not be blank';
  end if;

  for v_element in
    select ordered.value
    from pg_catalog.jsonb_array_elements(p_lines) with ordinality as ordered(value, ord)
    order by ordered.ord
  loop
    if (v_element ->> 'variant_id') is null
      or (v_element ->> 'product_id') is null
      or (v_element ->> 'quantity') is null
      or (v_element ->> 'unit_price_minor') is null
      or (v_element ->> 'product_name') is null
      or (v_element ->> 'sku') is null then
      raise exception using errcode = '22023', message = 'each line requires variant, product, quantity, price, name, and sku';
    end if;
    v_quantity := (v_element ->> 'quantity')::bigint;
    v_unit_price := (v_element ->> 'unit_price_minor')::bigint;
    if v_quantity <= 0 then
      raise exception using errcode = '22023', message = 'line quantity must be positive';
    end if;
    if v_unit_price < 0 then
      raise exception using errcode = '22023', message = 'line unit price must be non-negative';
    end if;
    v_line_total := v_quantity::numeric * v_unit_price::numeric;
    if v_line_total > bigint_max then
      raise exception using errcode = '22003', message = 'line total exceeds the supported range';
    end if;
    v_total := v_total + v_line_total;
    if v_total > bigint_max then
      raise exception using errcode = '22003', message = 'order total exceeds the supported range';
    end if;
  end loop;

  v_fingerprint := orders_private.order_intent_fingerprint(
    p_tenant_id, p_channel, p_currency, p_register_id, p_lines
  );

  if p_idempotency_key is not null then
    select o.id, o.payload_fingerprint
    into v_existing_id, v_existing_fingerprint
    from public.orders as o
    where o.tenant_id = p_tenant_id
      and o.normalized_idempotency_key = v_norm;
    if v_existing_id is not null then
      if v_existing_fingerprint is distinct from v_fingerprint then
        raise exception using errcode = 'ID409', message = 'idempotency key reused with a different order intent';
      end if;
      return v_existing_id;
    end if;
  end if;

  begin
    loop
      perform 1 from public.order_channel_number_sequences
        where tenant_id = p_tenant_id and channel = p_channel for update;
      exit when found;
      begin
        insert into public.order_channel_number_sequences (tenant_id, channel, next_value)
          values (p_tenant_id, p_channel, 0);
        exit;
      exception
        when unique_violation then
          null;
      end;
    end loop;

    update public.order_channel_number_sequences
      set next_value = next_value + 1, updated_at = pg_catalog.now()
      where tenant_id = p_tenant_id and channel = p_channel
      returning next_value into v_next;

    -- Channel-prefixed number: online O-1, O-2, ...; POS P-1, P-2, ...
    v_order_number := case p_channel when 'online' then 'O-' else 'P-' end || v_next::text;

    insert into public.orders (
      tenant_id, brand_id, branch_id, register_id, order_number, channel, status, currency,
      total_minor, gross_subtotal_minor, actor_membership_id, idempotency_key, payload_fingerprint,
      notes, placed_at
    )
    values (
      p_tenant_id, p_brand_id, p_branch_id, p_register_id, v_order_number, p_channel, 'placed',
      p_currency, v_total::bigint, v_total::bigint, p_actor_membership_id, p_idempotency_key,
      case when p_idempotency_key is null then null else v_fingerprint end,
      p_notes, coalesce(p_placed_at, pg_catalog.now())
    )
    returning id into v_order_id;

    v_line_number := 0;
    for v_element in
      select ordered.value
      from pg_catalog.jsonb_array_elements(p_lines) with ordinality as ordered(value, ord)
      order by ordered.ord
    loop
      v_line_number := v_line_number + 1;
      v_quantity := (v_element ->> 'quantity')::bigint;
      v_unit_price := (v_element ->> 'unit_price_minor')::bigint;
      insert into public.order_lines (
        tenant_id, order_id, brand_id, product_id, variant_id, line_number, quantity,
        unit_price_minor, line_total_minor, product_name_snapshot, variant_name_snapshot,
        sku_snapshot, option_summary_snapshot
      )
      values (
        p_tenant_id, v_order_id,
        -- The caller supplies the line's product brand (the composite FK to products rejects a wrong
        -- one); legacy callers that omit it fall back to the home brand, i.e. single-brand behaviour.
        coalesce((v_element ->> 'brand_id')::uuid, p_brand_id),
        (v_element ->> 'product_id')::uuid,
        (v_element ->> 'variant_id')::uuid, v_line_number, v_quantity, v_unit_price,
        (v_quantity::numeric * v_unit_price::numeric)::bigint,
        v_element ->> 'product_name', v_element ->> 'variant_name',
        v_element ->> 'sku', v_element ->> 'option_summary'
      );
    end loop;
  exception
    when unique_violation then
      if p_idempotency_key is null then
        raise;
      end if;
      select o.id, o.payload_fingerprint
      into v_existing_id, v_existing_fingerprint
      from public.orders as o
      where o.tenant_id = p_tenant_id
        and o.normalized_idempotency_key = v_norm;
      if v_existing_id is null then
        raise;
      end if;
      if v_existing_fingerprint is distinct from v_fingerprint then
        raise exception using errcode = 'ID409', message = 'idempotency key reused with a different order intent';
      end if;
      return v_existing_id;
  end;

  return v_order_id;
end;
$function$;

-- record_sale: no single-brand rule (PS024) and no branch-carries-brand rule (PS023).
create or replace function pos_sales_private.record_sale(
  p_tenant_id uuid, p_register_id uuid, p_actor_membership_id uuid, p_idempotency_key text,
  p_expected_total_minor bigint, p_cash_received_minor bigint, p_lines jsonb,
  p_promotion_code text default null, p_tenders jsonb default null, p_customer jsonb default null,
  p_amount_paid_minor bigint default null
) returns uuid language plpgsql security definer set search_path = '' as $function$
declare
  bigint_max constant numeric := 9223372036854775807;
  v_key text := lower(btrim(p_idempotency_key));
  promo_code text := nullif(btrim(p_promotion_code), '');
  v_fingerprint text; v_existing_id uuid; v_existing_fingerprint text;
  v_branch_id uuid; v_location_id uuid; v_currency text; v_status text; v_fulfillment_enabled boolean;
  v_element jsonb; v_variant_id uuid; v_product_id uuid; v_brand_id uuid; v_first_brand_id uuid;
  v_variant_status text; v_price bigint; v_quantity bigint; v_total numeric := 0;
  v_product_name text; v_variant_name text; v_sku text;
  v_order_lines jsonb := '[]'::jsonb; v_fulfillment_lines jsonb := '[]'::jsonb;
  v_order_id uuid; v_payment_id uuid; v_fulfillment_id uuid; v_inventory_operation_id uuid;
  v_sale_id uuid; v_child_suffix text; v_seen uuid[] := array[]::uuid[]; v_order_line record;
  v_promo jsonb; v_net bigint; v_customer_id uuid; v_paid bigint; v_tenders jsonb;
begin
  if p_tenant_id is null or p_register_id is null or p_actor_membership_id is null
    or p_idempotency_key is null or v_key = '' or p_expected_total_minor is null
    or (p_tenders is null and p_cash_received_minor is null) then
    raise exception using errcode = '22004', message = 'POS sale fields are required';
  end if;
  if p_expected_total_minor < 0 or coalesce(p_cash_received_minor, 0) < 0
    or pg_catalog.jsonb_typeof(p_lines) is distinct from 'array'
    or pg_catalog.jsonb_array_length(p_lines) = 0
    or (p_tenders is not null and pg_catalog.jsonb_typeof(p_tenders) is distinct from 'array')
    or (p_customer is not null and pg_catalog.jsonb_typeof(p_customer) is distinct from 'object')
    or (p_amount_paid_minor is not null and p_amount_paid_minor < 0) then
    raise exception using errcode = '22023', message = 'invalid POS sale input';
  end if;

  v_fingerprint := pos_sales_private.sale_intent_fingerprint(
    p_tenant_id, p_register_id, p_expected_total_minor, p_cash_received_minor, p_lines, promo_code,
    p_tenders);
  -- An installment intent is a distinct sale even with an otherwise-identical basket; fold the deposit
  -- into the fingerprint so full and installment replays never collide (full sales stay byte-identical).
  if p_amount_paid_minor is not null then
    v_fingerprint := pg_catalog.md5(v_fingerprint || E'\n' || p_amount_paid_minor::text);
  end if;
  select s.id, s.payload_fingerprint into v_existing_id, v_existing_fingerprint
  from public.pos_sales s where s.tenant_id = p_tenant_id and s.normalized_idempotency_key = v_key;
  if found then
    if v_existing_fingerprint is distinct from v_fingerprint then
      raise exception using errcode = 'ID409', message = 'POS sale idempotency conflict';
    end if;
    return v_existing_id;
  end if;

  select r.branch_id, r.default_inventory_location_id, r.selling_currency, r.status
  into v_branch_id, v_location_id, v_currency, v_status
  from public.registers r where r.tenant_id = p_tenant_id and r.id = p_register_id;
  if not found then raise exception using errcode = 'PS010', message = 'register not found'; end if;
  if v_status is distinct from 'active' then raise exception using errcode = 'PS011', message = 'register inactive'; end if;
  select b.status into v_status from public.branches b where b.tenant_id = p_tenant_id and b.id = v_branch_id;
  if v_status is distinct from 'active' then raise exception using errcode = 'PS012', message = 'branch inactive'; end if;
  select l.status, l.is_fulfillment_enabled into v_status, v_fulfillment_enabled
  from public.inventory_locations l where l.tenant_id = p_tenant_id and l.id = v_location_id;
  if v_status is distinct from 'active' then raise exception using errcode = 'PS013', message = 'location inactive'; end if;
  if v_fulfillment_enabled is distinct from true then raise exception using errcode = 'PS014', message = 'location cannot fulfill'; end if;

  for v_element in
    select line.value from pg_catalog.jsonb_array_elements(p_lines) with ordinality line(value, ord) order by line.ord
  loop
    if v_element ->> 'variant_id' is null or v_element ->> 'quantity' is null then
      raise exception using errcode = '22023', message = 'each line requires variant and quantity';
    end if;
    v_variant_id := (v_element ->> 'variant_id')::uuid;
    v_quantity := (v_element ->> 'quantity')::bigint;
    if v_quantity <= 0 or v_variant_id = any(v_seen) then
      raise exception using errcode = '22023', message = 'invalid or duplicate POS sale line';
    end if;
    v_seen := v_seen || v_variant_id;
    select pv.product_id, pv.status, pv.display_name, pv.sku, p.brand_id, p.name, vp.amount_minor
    into v_product_id, v_variant_status, v_variant_name, v_sku, v_brand_id, v_product_name, v_price
    from public.product_variants pv
    join public.products p on p.tenant_id = pv.tenant_id and p.id = pv.product_id
    join public.variant_prices vp on vp.tenant_id = pv.tenant_id
      and vp.variant_id = pv.id and vp.currency = v_currency and vp.status = 'active'
    where pv.tenant_id = p_tenant_id and pv.id = v_variant_id;
    if not found then
      if exists (select 1 from public.product_variants pv where pv.tenant_id = p_tenant_id and pv.id = v_variant_id) then
        raise exception using errcode = 'PS022', message = 'active price not found';
      end if;
      raise exception using errcode = 'PS020', message = 'variant not found';
    end if;
    if v_variant_status is distinct from 'active' then raise exception using errcode = 'PS021', message = 'variant inactive'; end if;
    -- Mixed brands are allowed and branch brand carriage is not a sale gate (PS023/PS024 retired):
    -- what a branch can sell is decided by its stock, not by branch_brands.
    if v_first_brand_id is null then v_first_brand_id := v_brand_id; end if;
    v_total := v_total + v_quantity::numeric * v_price::numeric;
    if v_total > bigint_max then raise exception using errcode = '22003', message = 'sale total outside range'; end if;
    v_order_lines := v_order_lines || pg_catalog.jsonb_build_object(
      'variant_id', v_variant_id, 'product_id', v_product_id, 'brand_id', v_brand_id, 'quantity', v_quantity,
      'unit_price_minor', v_price, 'product_name', v_product_name, 'variant_name', v_variant_name,
      'sku', v_sku, 'option_summary', v_element ->> 'option_summary');
  end loop;

  v_child_suffix := pg_catalog.md5(p_tenant_id::text || ':' || v_key);
  v_order_id := orders_private.create_order(
    p_tenant_id, 'pos', v_currency, v_first_brand_id, v_branch_id, p_register_id,
    p_actor_membership_id, 'pos-sale-order:' || v_child_suffix, null, null, v_order_lines);
  v_promo := promotions_private.redeem(p_tenant_id, v_order_id, promo_code);
  if promo_code is not null and (v_promo->>'applied')::boolean is distinct from true then
    raise exception using errcode = 'PS025', message = 'promotion not applicable';
  end if;
  select total_minor into v_net from public.orders where tenant_id = p_tenant_id and id = v_order_id;
  if v_net is distinct from p_expected_total_minor then
    raise exception using errcode = 'PS409', message = 'authoritative price changed', detail = v_net::text;
  end if;

  -- Deposit defaults to the full net (a normal sale). A smaller deposit is an installment sale.
  v_paid := coalesce(p_amount_paid_minor, v_net);
  if v_paid > v_net then
    raise exception using errcode = '22023', message = 'amount paid exceeds total';
  end if;

  if v_paid < v_net then
    -- Installment: a customer and a positive deposit are mandatory (pos_sales.payment_id is NOT NULL).
    if p_customer is null then
      raise exception using errcode = 'PS032', message = 'installment sale requires a customer';
    end if;
    if v_paid <= 0 then
      raise exception using errcode = 'PS033', message = 'installment requires a positive deposit';
    end if;
    if p_tenders is null then
      if p_cash_received_minor < v_paid then
        raise exception using errcode = 'PS030', message = 'cash received below amount paid';
      end if;
      v_tenders := pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
        'method', 'cash', 'amount_minor', v_paid, 'cash_received_minor', p_cash_received_minor));
    else
      v_tenders := p_tenders;
    end if;
    v_payment_id := payments_private.capture_partial_payments(
      p_tenant_id, v_order_id, v_tenders, p_actor_membership_id,
      'pos-sale-payment:' || v_child_suffix, v_paid);
  elsif p_tenders is null then
    -- Cash-only full path, unchanged.
    if p_cash_received_minor < v_net then
      raise exception using errcode = 'PS030', message = 'cash received below total';
    end if;
    v_payment_id := payments_private.capture_cash_payment(
      p_tenant_id, v_order_id, p_cash_received_minor, p_actor_membership_id,
      'pos-sale-payment:' || v_child_suffix);
  else
    -- Split-tender full path, unchanged.
    v_payment_id := payments_private.capture_payments(
      p_tenant_id, v_order_id, p_tenders, p_actor_membership_id,
      'pos-sale-payment:' || v_child_suffix);
  end if;

  for v_order_line in
    select ol.id, ol.quantity from public.order_lines ol
    where ol.tenant_id = p_tenant_id and ol.order_id = v_order_id order by ol.line_number
  loop
    v_fulfillment_lines := v_fulfillment_lines || pg_catalog.jsonb_build_object(
      'order_line_id', v_order_line.id, 'quantity', v_order_line.quantity);
  end loop;
  select f.fulfillment_id, f.inventory_operation_id into v_fulfillment_id, v_inventory_operation_id
  from fulfillments_private.record_fulfillment(
    p_tenant_id, v_order_id, v_location_id, p_actor_membership_id,
    'pos-sale-fulfillment:' || v_child_suffix, null, v_fulfillment_lines) f;

  -- Optional customer capture (required above for installments). Done last so it cannot affect pricing,
  -- promotion redemption, or payment. A bad name/phone fails the whole sale.
  if p_customer is not null then
    v_customer_id := orders_private.upsert_pos_customer(
      p_tenant_id, p_customer ->> 'name', p_customer ->> 'phone');
    perform orders_private.attach_pos_customer(
      p_tenant_id, v_order_id, v_customer_id,
      pg_catalog.jsonb_build_object(
        'name', p_customer ->> 'name', 'email', p_customer ->> 'email', 'phone', p_customer ->> 'phone'));
    -- Record the unpaid remainder as a customer debt.
    if v_paid < v_net then
      perform customers_ar_private.record_sale_debt(
        p_tenant_id, v_order_id, v_customer_id, v_currency, v_net, v_paid, p_actor_membership_id);
    end if;
  end if;

  begin
    insert into public.pos_sales (
      tenant_id, register_id, branch_id, inventory_location_id, order_id, payment_id,
      fulfillment_id, idempotency_key, payload_fingerprint
    ) values (
      p_tenant_id, p_register_id, v_branch_id, v_location_id, v_order_id, v_payment_id,
      v_fulfillment_id, p_idempotency_key, v_fingerprint
    ) returning id into v_sale_id;
  exception when unique_violation then
    select s.id, s.payload_fingerprint into v_existing_id, v_existing_fingerprint
    from public.pos_sales s where s.tenant_id = p_tenant_id and s.normalized_idempotency_key = v_key;
    if v_existing_id is null or v_existing_fingerprint is distinct from v_fingerprint then
      raise exception using errcode = 'ID409', message = 'POS sale idempotency conflict';
    end if;
    return v_existing_id;
  end;
  return v_sale_id;
end;
$function$;

-- resolve_line: a storefront checkout (home brand p_brand) may sell any published product of the tenant.
create or replace function online_private.resolve_line(p_tenant uuid,p_brand uuid,p_variant uuid,p_currency text,p_quantity bigint)
returns jsonb language plpgsql security definer set search_path = '' as $function$
declare r record;
begin
  select v.id,v.product_id,p.brand_id,v.sku,v.display_name,v.option_signature,p.name,pr.amount_minor into r
    from public.product_variants v
    join public.products p on p.tenant_id=v.tenant_id and p.id=v.product_id
    join public.variant_prices pr on pr.tenant_id=v.tenant_id and pr.variant_id=v.id
    where v.tenant_id=p_tenant and v.id=p_variant
      and v.status='active' and p.status='active' and p.storefront_status='published'
      and pr.status='active' and pr.currency=p_currency
    for share of p,v,pr;
  if not found then raise exception using errcode='OC002',message='variant not sellable'; end if;
  return jsonb_build_object('variant_id',r.id,'product_id',r.product_id,'brand_id',r.brand_id,'sku',r.sku,
    'variant_name',r.display_name,'option_summary',r.option_signature,'product_name',r.name,
    'unit_price_minor',catalog_private.effective_unit_price(p_tenant,r.product_id,p_currency,r.amount_minor),
    'quantity',p_quantity);
end;
$function$;

-- evaluate: a brand-scoped promotion is eligible when any basket line is of that brand.
create or replace function promotions_private.evaluate(
  p_tenant uuid,
  p_channel text,
  p_currency text,
  p_brand uuid,
  p_branch uuid,
  p_lines jsonb,
  p_code text
) returns jsonb language plpgsql stable security definer set search_path = '' as $function$
declare
  v_now timestamptz := now();
  v_code_norm text := nullif(upper(btrim(coalesce(p_code, ''))), '');
  v_gross bigint := 0;
  v_line jsonb;
  v_code_status text := case when v_code_norm is null then 'none' else 'invalid' end;
  v_best_promo public.promotions%rowtype;
  v_best_code public.promotion_codes%rowtype;
  v_best_source text;
  v_best_discount bigint := 0;
  v_best_basis bigint := 0;
  v_have_best boolean := false;
  v_promo public.promotions%rowtype;
  v_code public.promotion_codes%rowtype;
  v_source text;
  v_basis bigint;
  v_discount bigint;
  v_better boolean;
  v_result jsonb;
  v_allocations jsonb := '[]'::jsonb;
begin
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) = 0 then
    return jsonb_build_object('applied', false, 'codeStatus', v_code_status, 'grossSubtotalMinor', 0,
      'discountTotalMinor', 0, 'eligibleBasisMinor', 0, 'allocations', '[]'::jsonb);
  end if;
  for v_line in select value from jsonb_array_elements(p_lines) loop
    v_gross := v_gross + (v_line->>'lineTotalMinor')::bigint;
  end loop;

  for v_promo in
    select * from public.promotions p
    where p.tenant_id = p_tenant and p.status = 'active' and p.activation_type = 'automatic'
      and (p.starts_at is null or p.starts_at <= v_now)
      and (p.ends_at is null or p.ends_at > v_now)
      and (p.channel is null or p.channel = p_channel)
      and (p.brand_id is null or p.brand_id = p_brand or exists (
        select 1 from jsonb_array_elements(p_lines) as bl(value)
        join public.products as bp on bp.tenant_id = p_tenant and bp.id = (bl.value->>'productId')::uuid
        where bp.brand_id = p.brand_id))
      and (p.branch_id is null or p.branch_id = p_branch)
      and (p.global_redemption_limit is null or p.redemption_count < p.global_redemption_limit)
      and promotions_private.channel_has_capacity(p.tenant_id, p.id, null::uuid, p_channel)
      and (p.benefit_type <> 'fixed_amount' or p.benefit_currency = p_currency)
    union all
    select p.* from public.promotions p
    join public.promotion_codes c on c.tenant_id = p.tenant_id and c.promotion_id = p.id
    where v_code_norm is not null and c.tenant_id = p_tenant and c.normalized_code = v_code_norm
      and c.status = 'active' and p.status = 'active' and p.activation_type = 'code'
      and (p.starts_at is null or p.starts_at <= v_now)
      and (p.ends_at is null or p.ends_at > v_now)
      and (p.channel is null or p.channel = p_channel)
      and (p.brand_id is null or p.brand_id = p_brand or exists (
        select 1 from jsonb_array_elements(p_lines) as bl(value)
        join public.products as bp on bp.tenant_id = p_tenant and bp.id = (bl.value->>'productId')::uuid
        where bp.brand_id = p.brand_id))
      and (p.branch_id is null or p.branch_id = p_branch)
      and (p.global_redemption_limit is null or p.redemption_count < p.global_redemption_limit)
      and (c.max_redemptions is null or c.redemption_count < c.max_redemptions)
      and promotions_private.channel_has_capacity(p.tenant_id, p.id, c.id, p_channel)
      and (p.benefit_type <> 'fixed_amount' or p.benefit_currency = p_currency)
  loop
    v_source := case when v_promo.activation_type = 'code' then 'code' else 'automatic' end;
    if v_source = 'code' then
      select * into v_code from public.promotion_codes c
      where c.tenant_id = p_tenant and c.promotion_id = v_promo.id and c.normalized_code = v_code_norm;
      v_code_status := 'valid';
    end if;

    if v_promo.target_type = 'order' then
      v_basis := v_gross;
    else
      v_basis := 0;
      for v_line in select value from jsonb_array_elements(p_lines) loop
        if promotions_private.line_matches_targets(
          p_tenant, v_promo.id, (v_line->>'productId')::uuid, (v_line->>'variantId')::uuid
        ) then
          v_basis := v_basis + (v_line->>'lineTotalMinor')::bigint;
        end if;
      end loop;
    end if;

    if v_promo.min_subtotal_minor is not null and v_gross < v_promo.min_subtotal_minor then
      continue;
    end if;
    if v_basis <= 0 then
      continue;
    end if;

    if v_promo.benefit_type = 'percentage' then
      v_discount := floor(v_basis::numeric * v_promo.benefit_percent_bp::numeric / 10000)::bigint;
    elsif v_promo.benefit_type = 'buy_x_get_y' then
      v_discount := promotions_private.bxgy_discount(
        p_tenant, v_promo.id, v_promo.target_type, v_promo.buy_quantity, v_promo.get_quantity, p_lines);
    else
      v_discount := least(v_promo.benefit_amount_minor, v_basis);
    end if;
    if v_promo.max_discount_minor is not null then
      v_discount := least(v_discount, v_promo.max_discount_minor);
    end if;
    v_discount := least(v_discount, v_gross, v_basis);
    if v_discount <= 0 then
      continue;
    end if;

    v_better := false;
    if not v_have_best then
      v_better := true;
    elsif v_discount > v_best_discount then
      v_better := true;
    elsif v_discount = v_best_discount then
      if v_source = 'code' and v_best_source = 'automatic' then
        v_better := true;
      elsif v_source = v_best_source then
        if v_promo.created_at < v_best_promo.created_at then
          v_better := true;
        elsif v_promo.created_at = v_best_promo.created_at and v_promo.id < v_best_promo.id then
          v_better := true;
        end if;
      end if;
    end if;

    if v_better then
      v_have_best := true;
      v_best_promo := v_promo;
      v_best_source := v_source;
      v_best_discount := v_discount;
      v_best_basis := v_basis;
      if v_source = 'code' then v_best_code := v_code; end if;
    end if;
  end loop;

  if not v_have_best then
    return jsonb_build_object('applied', false, 'codeStatus', v_code_status,
      'grossSubtotalMinor', v_gross, 'discountTotalMinor', 0, 'eligibleBasisMinor', 0,
      'allocations', '[]'::jsonb);
  end if;

  v_allocations := promotions_private.allocate(
    p_tenant, v_best_promo.id, v_best_promo.target_type, p_lines, v_best_basis, v_best_discount
  );

  v_result := jsonb_build_object(
    'applied', true,
    'codeStatus', case when v_best_source = 'code' then 'valid' else v_code_status end,
    'promotionId', v_best_promo.id,
    'codeId', case when v_best_source = 'code' then v_best_code.id else null end,
    'promotionName', v_best_promo.name,
    'benefitType', v_best_promo.benefit_type,
    'benefitValue', case
      when v_best_promo.benefit_type = 'percentage' then v_best_promo.benefit_percent_bp::bigint
      when v_best_promo.benefit_type = 'buy_x_get_y' then v_best_promo.get_quantity::bigint
      else v_best_promo.benefit_amount_minor end,
    'benefitCurrency', v_best_promo.benefit_currency,
    'codeSnapshot', case when v_best_source = 'code' then v_best_code.normalized_code else null end,
    'targetType', v_best_promo.target_type,
    'grossSubtotalMinor', v_gross,
    'eligibleBasisMinor', v_best_basis,
    'discountTotalMinor', v_best_discount,
    'allocations', v_allocations
  );
  return v_result;
end;
$function$;

-- report_sales: the brand view attributes lines (not whole orders) and reports itemsSold.
create or replace function reporting_private.report_sales(p_tenant uuid, p_from date, p_to date, p_view text, p_bucket text)
returns jsonb language plpgsql stable security definer set search_path = '' as $f$
declare v_tz text; v_from timestamptz; v_to timestamptz; v_items jsonb;
begin
  if p_view not in ('trend', 'channel', 'brand', 'pos_branch', 'pos_register', 'pos_operator') then
    raise exception using errcode = '22023', message = 'invalid sales view';
  end if;
  if p_view = 'trend' and coalesce(p_bucket, 'day') not in ('day', 'week', 'month') then
    raise exception using errcode = '22023', message = 'invalid trend bucket';
  end if;
  select tz, from_ts, to_ts into v_tz, v_from, v_to from reporting_private.resolve_period(p_tenant, p_from, p_to);

  if p_view = 'trend' then
    v_items := coalesce((
      select jsonb_agg(jsonb_build_object('bucketStart', bucket, 'currency', currency,
        'grossSalesMinor', gross, 'discountsMinor', disc, 'netSalesMinor', net, 'orderCount', cnt)
        order by bucket, currency)
      from (
        select pg_catalog.to_char(pg_catalog.date_trunc(coalesce(p_bucket, 'day'), (placed_at at time zone v_tz)), 'YYYY-MM-DD') bucket,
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
$f$;

-- record_offline_sale: each synced line passes its own product brand (from the grant catalog snapshot);
-- the last line's brand is no longer forced onto every line.
create or replace function offline_pos_private.record_offline_sale(p_tenant_id uuid,p_credential_id uuid,p_command jsonb,p_canonical text,p_fingerprint text,p_signature text)
returns table(ingestion_id uuid,sync_status text,order_id uuid,payment_id uuid,fulfillment_id uuid,reconciliation_id uuid,received_at timestamptz)
language plpgsql security definer set search_path='' as $function$
declare v_grant public.offline_grants%rowtype; v_existing public.offline_sale_ingestions%rowtype; v_device_status text; v_element jsonb; v_snapshot jsonb;
 v_total numeric:=0; v_quantity bigint; v_variant uuid; v_price bigint; v_price_id uuid; v_order_lines jsonb:='[]'; v_fulfillment_lines jsonb:='[]';
 v_brand uuid; v_order uuid; v_payment uuid; v_fulfillment uuid; v_inventory_operation uuid; v_ingestion uuid; v_reconciliation uuid;
 v_sufficient boolean:=true; v_reason text; v_suffix text; v_received timestamptz:=now(); v_accepted timestamptz; v_sync uuid; v_line record;
 v_paid bigint; v_outstanding bigint; v_installment boolean; v_customer uuid; v_contact jsonb; v_settle bigint;
 v_discount bigint:=0; v_credential text; v_voucher jsonb;
begin
 v_sync := (p_command->>'syncCommandId')::uuid;
 select * into v_existing from public.offline_sale_ingestions where tenant_id=p_tenant_id and sync_command_id=v_sync;
 if found then
   if v_existing.command_fingerprint<>p_fingerprint then raise exception using errcode='ID409',message='offline idempotency conflict'; end if;
   select r.id into v_reconciliation from public.offline_reconciliations r where r.tenant_id=p_tenant_id and r.ingestion_id=v_existing.id;
   return query select v_existing.id,v_existing.sync_status,v_existing.order_id,v_existing.payment_id,v_existing.fulfillment_id,v_reconciliation,v_existing.received_at; return;
 end if;
 select * into v_grant from public.offline_grants where tenant_id=p_tenant_id and id=(p_command->>'grantId')::uuid;
 if not found then raise exception using errcode='OG404',message='grant not found'; end if;
 if (p_command->>'deviceId')::uuid<>v_grant.device_id or (p_command->>'registerId')::uuid<>v_grant.register_id or p_command->>'currency'<>v_grant.currency then raise exception using errcode='OG403',message='grant binding mismatch'; end if;
 if (p_command->>'schemaVersion')::integer<>v_grant.schema_version then raise exception using errcode='OG422',message='schema version unsupported'; end if;
 v_accepted := (p_command->>'acceptedAt')::timestamptz;
 if v_accepted < v_grant.issued_at-interval '5 minutes' or v_accepted>v_grant.accepted_until or v_accepted>v_received+interval '5 minutes' then raise exception using errcode='OG410',message='acceptedAt outside grant authority'; end if;
 select d.status into v_device_status from public.devices d where d.tenant_id=p_tenant_id and d.id=v_grant.device_id;
 perform 1 from public.device_credentials c where c.tenant_id=p_tenant_id and c.id=p_credential_id and c.device_id=v_grant.device_id and c.valid_from<=v_accepted and (c.valid_to is null or c.valid_to>=v_accepted);
 if not found then raise exception using errcode='OS401',message='credential not valid at acceptance'; end if;
 if (p_command->>'offlineSaleOrdinal')::integer>v_grant.max_pending_offline_sales then raise exception using errcode='OL422',message='pending sale limit exceeded'; end if;
 for v_element in select value from pg_catalog.jsonb_array_elements(p_command->'lines') loop
   v_variant:=(v_element->>'variantId')::uuid; v_quantity:=(v_element->>'quantity')::bigint; v_price:=(v_element->>'grantedUnitPriceMinor')::bigint; v_price_id:=(v_element->>'priceId')::uuid;
   if v_quantity<=0 or v_quantity>v_grant.max_quantity_per_line then raise exception using errcode='OL422',message='line quantity limit exceeded'; end if;
   select variant into v_snapshot from (select variants.value variant from pg_catalog.jsonb_array_elements(v_grant.catalog_snapshot) products(value), lateral pg_catalog.jsonb_array_elements(products.value->'variants') variants(value) where variants.value->>'variantId'=v_variant::text) q;
   if v_snapshot is null or (v_snapshot->>'authorizedUnitPriceMinor')::bigint<>v_price or (v_snapshot->>'priceId')::uuid<>v_price_id or not (v_snapshot->>'active')::boolean then raise exception using errcode='OG422',message='line not authorized by grant'; end if;
   select (product.value->>'brandId')::uuid into v_brand from pg_catalog.jsonb_array_elements(v_grant.catalog_snapshot) product(value), lateral pg_catalog.jsonb_array_elements(product.value->'variants') variant(value) where variant.value->>'variantId'=v_variant::text;
   v_total:=v_total+v_quantity::numeric*v_price::numeric;
   v_order_lines:=v_order_lines||pg_catalog.jsonb_build_object('variant_id',v_variant,'brand_id',v_brand,'product_id',(select (product.value->>'productId')::uuid from pg_catalog.jsonb_array_elements(v_grant.catalog_snapshot) product(value), lateral pg_catalog.jsonb_array_elements(product.value->'variants') variant(value) where variant.value->>'variantId'=v_variant::text),'quantity',v_quantity,'unit_price_minor',v_price,'product_name',(select product.value->>'name' from pg_catalog.jsonb_array_elements(v_grant.catalog_snapshot) product(value), lateral pg_catalog.jsonb_array_elements(product.value->'variants') variant(value) where variant.value->>'variantId'=v_variant::text),'variant_name',null,'sku',v_snapshot->>'sku','option_summary',v_snapshot->>'optionSummary');
 end loop;
 -- ADR-042 §5 offline voucher: totalMinor is the NET (gross lines - discount); all limits use the net.
 if p_command ? 'voucher' then
   v_discount:=(p_command->'voucher'->>'discountTotalMinor')::bigint;
   if v_discount is null or v_discount<=0 or v_discount>=v_total then raise exception using errcode='OS422',message='offline voucher discount invalid'; end if;
   v_total:=v_total-v_discount;
 end if;
 if v_total::bigint<>(p_command->>'totalMinor')::bigint then raise exception using errcode='OS422',message='offline monetary totals invalid'; end if;

 -- Deposit defaults to the full total (a normal sale); a smaller deposit is an installment.
 v_paid := coalesce((p_command->>'amountPaidMinor')::bigint, v_total::bigint);
 if v_paid < 0 or v_paid > v_total::bigint then raise exception using errcode='OS422',message='offline amount paid out of range'; end if;
 v_installment := v_paid < v_total::bigint;
 v_outstanding := v_total::bigint - v_paid;
 v_settle := v_paid;
 if v_installment then
   v_customer := nullif(p_command->>'customerId','')::uuid;
   if v_customer is null then raise exception using errcode='OS422',message='offline installment requires a customer'; end if;
   if v_paid < 1 then raise exception using errcode='OS422',message='offline installment requires a positive deposit'; end if;
   if coalesce((p_command->>'outstandingMinor')::bigint, -1) <> v_outstanding then raise exception using errcode='OS422',message='offline outstanding mismatch'; end if;
   if not exists(select 1 from public.customers where tenant_id=p_tenant_id and id=v_customer) then raise exception using errcode='OG404',message='customer not found'; end if;
   if v_outstanding > v_grant.max_offline_credit_exposure_minor then raise exception using errcode='OL422',message='offline credit limit exceeded'; end if;
   if coalesce((select sum((i.price_provenance->>'outstandingMinor')::bigint) from public.offline_sale_ingestions i where i.tenant_id=p_tenant_id and i.grant_id=v_grant.id),0)+v_outstanding>v_grant.max_offline_credit_exposure_minor then raise exception using errcode='OL422',message='offline cumulative credit exceeded'; end if;
 end if;

 -- Tenders/cash settle the amount collected now (deposit for an installment, else the full total).
 if p_command ? 'tenders' then
   if coalesce((select sum((t.value->>'amountMinor')::bigint) from pg_catalog.jsonb_array_elements(p_command->'tenders') t(value)),0)<>v_settle then raise exception using errcode='OS422',message='offline tenders do not sum to the amount settled'; end if;
 else
   if (p_command->>'cashReceivedMinor')::bigint-v_settle<>(p_command->>'changeMinor')::bigint or (p_command->>'cashReceivedMinor')::bigint<v_settle then raise exception using errcode='OS422',message='offline monetary totals invalid'; end if;
 end if;
 if v_total>v_grant.max_sale_amount_minor or (p_command->>'cumulativeExposureMinor')::bigint>v_grant.max_cumulative_exposure_minor or (p_command->>'cumulativeExposureMinor')::bigint<v_total then raise exception using errcode='OL422',message='offline exposure limit exceeded'; end if;
 if coalesce((select sum((i.price_provenance->>'totalMinor')::bigint) from public.offline_sale_ingestions i where i.tenant_id=p_tenant_id and i.grant_id=v_grant.id),0)+v_total>v_grant.max_cumulative_exposure_minor then raise exception using errcode='OL422',message='cumulative exposure exceeded'; end if;
 v_suffix:=pg_catalog.md5(p_tenant_id::text||':'||v_sync::text);
 v_order:=orders_private.create_order(p_tenant_id,'pos',v_grant.currency,v_brand,v_grant.branch_id,v_grant.register_id,v_grant.operator_membership_id,'offline-order:'||v_suffix,v_accepted,'Accepted offline; synchronized later.',v_order_lines);
 -- ADR-042 §5/§6: redeem the offline voucher (or record a D-2 exception) before capture, so the order total
 -- equals the amount collected. The admin assertion is checked and consumed here (single use).
 if p_command ? 'voucher' then
   if p_command->'voucher' ? 'policyIssuanceId' then
     -- ADR-042 §13.6 cached policy (no reservation). Credential-gated vouchers are never issued for offline use,
     -- so no admin assertion is consumed on this path. The sale stands at the cashier-recorded price either way.
     v_voucher:=promotions_private.redeem_offline_voucher_cached(p_tenant_id,v_order,v_grant.id,v_sync,p_command->'voucher',v_accepted,pg_catalog.jsonb_build_object('registerId',v_grant.register_id,'deviceId',v_grant.device_id,'localSaleId',p_command->>'localSaleId'));
   else
     -- Superseded reserved-grant voucher (older till). No grant is issued any more, so this resolves to a
     -- deterministic VX_GRANT_INVALID exception; kept so an older till's queued sale is never lost.
     v_credential:=offline_pos_private.consume_admin_assertion(p_tenant_id,v_grant.id,v_sync,p_command->'voucher'->'adminAssertion','promotions.manage');
     v_voucher:=promotions_private.redeem_offline_voucher(p_tenant_id,v_order,v_grant.id,v_sync,p_command->'voucher',v_credential);
   end if;
 end if;
 -- Capture the amount collected now (deposit for an installment, else the full total). Done BEFORE
 -- fulfillment, exactly as the connected path captures before fulfilling.
 if v_installment then
   if p_command ? 'tenders' then
     v_payment:=payments_private.capture_partial_payments(p_tenant_id,v_order,(select jsonb_agg(pg_catalog.jsonb_build_object('method',elem.value->>'method','amount_minor',(elem.value->>'amountMinor')::bigint) || case when elem.value->>'cashReceivedMinor' is not null then pg_catalog.jsonb_build_object('cash_received_minor',(elem.value->>'cashReceivedMinor')::bigint) else '{}'::jsonb end order by elem.ord) from pg_catalog.jsonb_array_elements(p_command->'tenders') with ordinality elem(value,ord)),v_grant.operator_membership_id,'offline-payment:'||v_suffix,v_paid);
   else
     v_payment:=payments_private.capture_partial_payments(p_tenant_id,v_order,pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('method','cash','amount_minor',v_paid,'cash_received_minor',(p_command->>'cashReceivedMinor')::bigint)),v_grant.operator_membership_id,'offline-payment:'||v_suffix,v_paid);
   end if;
 elsif p_command ? 'tenders' then
   v_payment:=payments_private.capture_payments(p_tenant_id,v_order,(select jsonb_agg(pg_catalog.jsonb_build_object('method',elem.value->>'method','amount_minor',(elem.value->>'amountMinor')::bigint) || case when elem.value->>'cashReceivedMinor' is not null then pg_catalog.jsonb_build_object('cash_received_minor',(elem.value->>'cashReceivedMinor')::bigint) else '{}'::jsonb end order by elem.ord) from pg_catalog.jsonb_array_elements(p_command->'tenders') with ordinality elem(value,ord)),v_grant.operator_membership_id,'offline-payment:'||v_suffix);
 else
   v_payment:=payments_private.capture_cash_payment(p_tenant_id,v_order,(p_command->>'cashReceivedMinor')::bigint,v_grant.operator_membership_id,'offline-payment:'||v_suffix);
 end if;
 if v_device_status='revoked' then v_sufficient:=false; v_reason:='device_revoked_at_ingestion';
 else
   for v_element in select value from pg_catalog.jsonb_array_elements(p_command->'lines') loop
     v_quantity:=inventory_private.lock_balance_for_offline_sale(p_tenant_id,(v_element->>'variantId')::uuid,v_grant.inventory_location_id);
     -- AVAILABLE, not on-hand: units held by active Website reservations are not sellable by a stale offline sale.
     if coalesce(v_quantity,0)-online_private.offline_committed_quantity(p_tenant_id,(v_element->>'variantId')::uuid,v_grant.inventory_location_id)<(v_element->>'quantity')::bigint then v_sufficient:=false; end if;
   end loop;
   if not v_sufficient then v_reason:='insufficient_stock_at_ingestion'; end if;
 end if;
 -- ADR-042 §4 stock-grant hook (20261114160000). No-op at legacy locations.
 if v_sufficient then
   v_reason:=inventory_private.consume_offline_stock_grant(p_tenant_id,v_grant.id,v_grant.inventory_location_id,p_command->'lines',v_sync);
   if v_reason is not null then v_sufficient:=false; end if;
 end if;
 if v_sufficient then
   for v_line in select l.id,l.quantity from public.order_lines l where l.tenant_id=p_tenant_id and l.order_id=v_order order by l.line_number loop v_fulfillment_lines:=v_fulfillment_lines||pg_catalog.jsonb_build_object('order_line_id',v_line.id,'quantity',v_line.quantity); end loop;
   select f.fulfillment_id,f.inventory_operation_id into v_fulfillment,v_inventory_operation from fulfillments_private.record_fulfillment(p_tenant_id,v_order,v_grant.inventory_location_id,v_grant.operator_membership_id,'offline-fulfillment:'||v_suffix,v_received,v_fulfillment_lines) f;
 end if;
 -- Installment customer attach + debt recording run AFTER fulfillment (mirroring the connected record_sale
 -- ordering) so online_private.consume_reservations, gated on customer_id, treats this POS order as
 -- reservation-free and does not demand a non-existent stock reservation. Still unconditional within the
 -- transaction, so a needs_reconciliation installment also records the customer debt.
 if v_installment then
   select pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object('name',c.name,'email',c.email,'phone',c.phone)) into v_contact from public.customers c where c.tenant_id=p_tenant_id and c.id=v_customer;
   perform orders_private.attach_pos_customer(p_tenant_id,v_order,v_customer,v_contact);
   perform customers_ar_private.record_sale_debt(p_tenant_id,v_order,v_customer,v_grant.currency,v_total::bigint,v_paid,v_grant.operator_membership_id);
 end if;
 insert into public.offline_sale_ingestions(tenant_id,grant_id,device_id,credential_id,register_id,branch_id,inventory_location_id,local_sale_id,sync_command_id,command_fingerprint,canonical_command,device_signature_base64,accepted_at,received_at,order_id,payment_id,fulfillment_id,sync_status,price_provenance)
 values(p_tenant_id,v_grant.id,v_grant.device_id,p_credential_id,v_grant.register_id,v_grant.branch_id,v_grant.inventory_location_id,p_command->>'localSaleId',v_sync,p_fingerprint,p_canonical,p_signature,v_accepted,v_received,v_order,v_payment,v_fulfillment,case when v_sufficient then 'synced' else 'needs_reconciliation' end,pg_catalog.jsonb_build_object('grantId',v_grant.id,'snapshotId',v_grant.snapshot_id,'lines',p_command->'lines','totalMinor',v_total::bigint,'amountPaidMinor',v_paid,'outstandingMinor',v_outstanding,'discountTotalMinor',v_discount,'voucher',v_voucher)) returning id into v_ingestion;
 if not v_sufficient then
   insert into public.offline_reconciliations(tenant_id,ingestion_id,local_sale_id,order_id,payment_id,reason) values(p_tenant_id,v_ingestion,p_command->>'localSaleId',v_order,v_payment,v_reason) returning id into v_reconciliation;
   insert into public.offline_reconciliation_events(tenant_id,reconciliation_id,reason) values(p_tenant_id,v_reconciliation,v_reason);
 end if;
 return query select v_ingestion,case when v_sufficient then 'synced' else 'needs_reconciliation' end,v_order,v_payment,v_fulfillment,v_reconciliation,v_received;
exception when unique_violation then
 select * into v_existing from public.offline_sale_ingestions where tenant_id=p_tenant_id and sync_command_id=v_sync;
 if not found or v_existing.command_fingerprint<>p_fingerprint then raise exception using errcode='ID409',message='offline idempotency conflict'; end if;
 select id into v_reconciliation from public.offline_reconciliations where tenant_id=p_tenant_id and ingestion_id=v_existing.id;
 return query select v_existing.id,v_existing.sync_status,v_existing.order_id,v_existing.payment_id,v_existing.fulfillment_id,v_reconciliation,v_existing.received_at;
end;
$function$;

-- issue_grant: the offline catalog snapshot no longer filters products by branch_brands.
create or replace function offline_pos_private.issue_grant(p_tenant_id uuid,p_device_id uuid,p_register_id uuid,p_operator_membership_id uuid,p_idempotency_key text)
returns setof public.offline_grants language plpgsql security definer set search_path='' as $function$
declare v_policy public.offline_pos_policies%rowtype; v_branch uuid; v_location uuid; v_currency text; v_grant public.offline_grants%rowtype; v_now timestamptz:=now(); v_catalog jsonb; v_customers jsonb; v_fingerprint text:=pg_catalog.md5(p_device_id::text||E'\n'||p_register_id::text||E'\n'||p_operator_membership_id::text);
begin
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_tenant_id::text||':'||lower(btrim(p_idempotency_key)),0));
 select * into v_grant from public.offline_grants where tenant_id=p_tenant_id and normalized_issuance_idempotency_key=lower(btrim(p_idempotency_key));
 if found then
  if v_grant.issuance_fingerprint<>v_fingerprint then raise exception using errcode='ID409',message='grant issuance idempotency conflict'; end if;
  return next v_grant; return;
 end if;
 select branch_id,default_inventory_location_id,selling_currency into v_branch,v_location,v_currency from public.registers where tenant_id=p_tenant_id and id=p_register_id and status='active';
 if not found then raise exception using errcode='OD404',message='register not found'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_tenant_id::text||':'||v_location::text,0));
 select * into v_policy from public.offline_pos_policies where tenant_id=p_tenant_id and register_id=p_register_id;
 if not found or not v_policy.enabled then raise exception using errcode='OP403',message='offline selling disabled'; end if;
 perform 1 from public.devices d join public.register_device_assignments a on a.tenant_id=d.tenant_id and a.device_id=d.id and a.unassigned_at is null
 where d.tenant_id=p_tenant_id and d.id=p_device_id and d.status='active' and a.register_id=p_register_id;
 if not found then raise exception using errcode='OD410',message='device unavailable'; end if;
 if exists(select 1 from public.offline_grants g join public.devices d on d.tenant_id=g.tenant_id and d.id=g.device_id and d.status='active' where g.tenant_id=p_tenant_id and g.inventory_location_id=v_location and g.device_id<>p_device_id and g.accepted_until>v_now) then
   raise exception using errcode='OL409',message='location already has active offline authority';
 end if;
 select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
   'productId',p.id,'brandId',p.brand_id,'name',p.name,'active',p.status='active',
   'brandName',b.display_name,
   'categories',(select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id',c.id,'name',c.name) order by c.name,c.id),'[]'::jsonb)
      from public.product_collections pc
      join public.collections c on c.tenant_id=p_tenant_id and c.id=pc.collection_id and c.status<>'archived'
      where pc.tenant_id=p_tenant_id and pc.product_id=p.id),
   'variants',(select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'variantId',pv.id,'sku',pv.sku,'optionSummary',pv.display_name,
      'active',(p.status='active' and pv.status='active'),
      'authorizedUnitPriceMinor',vp.amount_minor,'priceId',vp.id,'priceVersion',vp.updated_at,
      'advisoryInventory',pg_catalog.jsonb_build_object('onHandQuantity',coalesce(ib.on_hand_quantity,0),'version',coalesce(ib.version,0),'asOf',coalesce(ib.updated_at,v_now))
    ) order by pv.sku,pv.id),'[]'::jsonb)
    from public.product_variants pv
    join public.variant_prices vp on vp.tenant_id=pv.tenant_id and vp.variant_id=pv.id and vp.currency=v_currency and vp.status='active'
    left join public.inventory_balances ib on ib.tenant_id=pv.tenant_id and ib.variant_id=pv.id and ib.inventory_location_id=v_location
    where pv.tenant_id=p_tenant_id and pv.product_id=p.id)
  ) order by p.name,p.id),'[]'::jsonb) into v_catalog
 from public.products p
 left join public.brands b on b.tenant_id=p_tenant_id and b.id=p.brand_id
 where p.tenant_id=p_tenant_id
   and exists(select 1 from public.product_variants pv join public.variant_prices vp on vp.tenant_id=pv.tenant_id and vp.variant_id=pv.id and vp.currency=v_currency and vp.status='active' where pv.tenant_id=p_tenant_id and pv.product_id=p.id);
 v_customers := customers_ar_private.offline_customer_snapshot(p_tenant_id);
 insert into public.offline_grants(tenant_id,device_id,register_id,branch_id,inventory_location_id,operator_membership_id,currency,
   operator_expires_at,catalog_valid_until,accepted_until,max_sale_amount_minor,max_cumulative_exposure_minor,max_quantity_per_line,max_pending_offline_sales,max_offline_credit_exposure_minor,catalog_snapshot,customers_snapshot,issuance_idempotency_key,issuance_fingerprint)
 values(p_tenant_id,p_device_id,p_register_id,v_branch,v_location,p_operator_membership_id,v_currency,
   v_now+pg_catalog.make_interval(secs=>v_policy.operator_lease_seconds),v_now+pg_catalog.make_interval(secs=>v_policy.catalog_grant_seconds),
   least(v_now+pg_catalog.make_interval(secs=>v_policy.operator_lease_seconds),v_now+pg_catalog.make_interval(secs=>v_policy.catalog_grant_seconds)),
   v_policy.max_sale_amount_minor,v_policy.max_cumulative_exposure_minor,v_policy.max_quantity_per_line,v_policy.max_pending_offline_sales,v_policy.max_offline_credit_exposure_minor,v_catalog,v_customers,p_idempotency_key,v_fingerprint) returning * into v_grant;
 return next v_grant;
end;
$function$;
