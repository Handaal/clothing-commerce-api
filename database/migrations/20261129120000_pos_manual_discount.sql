-- POS cashier ("instant") discount.
--
-- Owner request 2026-11-29: at the till the cashier can take a percentage or a fixed amount off the
-- basket, alongside the existing voucher/promotion code. The server stays authoritative:
--
--   basis      = gross subtotal - promotion discount (what is left to pay after the voucher)
--   percentage = floor(basis * value / 10000)   value = basis points 1..10000
--   fixed      = value                          value = minor units, must be <= basis
--
-- The same rule lives in src/pos/manual-discount.ts (used by POST /pos/quote); they must not drift.
--
-- Storage:
--   * public.order_manual_discounts: one immutable row per order (kind, value, basis, amount, reason,
--     actor). Owned by promotions_writer like order_adjustments.
--   * public.order_line_adjustments gains `source` ('promotion' | 'manual'); promotion_id becomes
--     nullable (null exactly for manual rows) and the one-row-per-line rule becomes one row per line
--     per source, so a manual discount can sit on top of a promotion. The manual amount is spread over
--     the lines by their NET value (largest remainder), so returns refund the net paid amount and the
--     sales/insights reports (which already sum line adjustments) stay correct with no change.
--   * orders.discount_total_minor/total_minor go through the sanctioned
--     orders_private.apply_order_discount writer (promotion + manual).
--
-- record_sale gains a trailing p_manual_discount jsonb (default null); the prior 11-arg overload is
-- dropped so named-parameter RPC callers stay unambiguous. Sales without a manual discount keep their
-- byte-identical fingerprint (replays of earlier sales are unaffected). Offline sales do not support a
-- manual discount (the POS hides it while selling offline).

-- ---------------------------------------------------------------------------------------------
-- 1. Line adjustments: allow a manual row next to a promotion row.
-- ---------------------------------------------------------------------------------------------
alter table public.order_line_adjustments
  add column if not exists source text not null default 'promotion';
alter table public.order_line_adjustments alter column promotion_id drop not null;
alter table public.order_line_adjustments
  drop constraint if exists order_line_adjustments_source_check;
alter table public.order_line_adjustments
  add constraint order_line_adjustments_source_check check (
    (source = 'promotion' and promotion_id is not null) or (source = 'manual' and promotion_id is null));
alter table public.order_line_adjustments drop constraint if exists order_line_adjustments_one_per_line;
alter table public.order_line_adjustments
  drop constraint if exists order_line_adjustments_one_per_line_source;
alter table public.order_line_adjustments
  add constraint order_line_adjustments_one_per_line_source unique (tenant_id, order_line_id, source);
comment on column public.order_line_adjustments.source is
  'promotion = allocated promotion/voucher discount (promotion_id set); manual = cashier discount (promotion_id null).';

-- ---------------------------------------------------------------------------------------------
-- 2. Order-level manual discount record.
-- ---------------------------------------------------------------------------------------------
grant create on schema public, promotions_private to promotions_writer;

create table if not exists public.order_manual_discounts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  order_id uuid not null,
  kind text not null,
  value bigint not null,
  basis_minor bigint not null,
  discount_total_minor bigint not null,
  reason text,
  actor_membership_id uuid,
  created_at timestamptz not null default now(),
  constraint order_manual_discounts_tenant_fk foreign key (tenant_id) references public.tenants (id) on delete restrict,
  constraint order_manual_discounts_order_fk foreign key (tenant_id, order_id)
    references public.orders (tenant_id, id) on delete restrict,
  constraint order_manual_discounts_kind check (kind in ('percentage', 'fixed_amount')),
  constraint order_manual_discounts_value check (value > 0 and (kind <> 'percentage' or value <= 10000)),
  constraint order_manual_discounts_amount check (discount_total_minor > 0 and discount_total_minor <= basis_minor),
  constraint order_manual_discounts_reason check (reason is null or char_length(reason) between 1 and 200),
  constraint order_manual_discounts_one_per_order unique (tenant_id, order_id)
);
comment on table public.order_manual_discounts is
  'Immutable cashier (instant) discount on a POS order, applied after any promotion. See migration 20261129120000.';

do $block$
begin
  execute 'alter table public.order_manual_discounts enable row level security';
  execute 'revoke all on public.order_manual_discounts from public';
  execute 'alter table public.order_manual_discounts owner to promotions_writer';
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on public.order_manual_discounts from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on public.order_manual_discounts from authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'revoke all on public.order_manual_discounts from service_role';
    execute 'grant select on public.order_manual_discounts to service_role';
  end if;
  if exists (select 1 from pg_roles where rolname = 'reporting_reader') then
    execute 'grant select on public.order_manual_discounts to reporting_reader';
    if not exists (select 1 from pg_policies where tablename = 'order_manual_discounts' and policyname = 'reporting_reader_read') then
      execute 'create policy reporting_reader_read on public.order_manual_discounts for select to reporting_reader using (true)';
    end if;
  end if;
end;
$block$;

drop trigger if exists order_manual_discounts_immutable on public.order_manual_discounts;
create trigger order_manual_discounts_immutable before update or delete on public.order_manual_discounts
  for each row execute function promotions_private.forbid_history_mutation();

-- ---------------------------------------------------------------------------------------------
-- 3. promotions_private.apply_manual_discount: computes, allocates, records, applies the net total.
-- ---------------------------------------------------------------------------------------------
create or replace function promotions_private.apply_manual_discount(
  p_tenant uuid, p_order uuid, p_discount jsonb, p_actor uuid
) returns bigint language plpgsql security definer set search_path = '' as $function$
declare
  v_order public.orders%rowtype;
  v_kind text := p_discount ->> 'kind';
  v_value bigint;
  v_basis bigint;
  v_amount bigint;
  v_net_sum bigint;
  v_base_sum bigint;
  v_alloc_sum bigint;
  v_reason text := nullif(btrim(coalesce(p_discount ->> 'reason', '')), '');
begin
  if p_discount is null or pg_catalog.jsonb_typeof(p_discount) is distinct from 'object'
    or v_kind is null or v_kind not in ('percentage', 'fixed_amount')
    or pg_catalog.jsonb_typeof(p_discount -> 'value') is distinct from 'number' then
    raise exception using errcode = '22023', message = 'invalid manual discount';
  end if;
  v_value := (p_discount ->> 'value')::bigint;
  if v_value <= 0 or (v_kind = 'percentage' and v_value > 10000) then
    raise exception using errcode = 'PS026', message = 'manual discount outside the sale';
  end if;
  if v_reason is not null and char_length(v_reason) > 200 then
    raise exception using errcode = '22023', message = 'manual discount reason too long';
  end if;

  select * into v_order from public.orders where tenant_id = p_tenant and id = p_order;
  if not found or v_order.status <> 'placed' then
    raise exception using errcode = '22023', message = 'order not found';
  end if;
  if exists (select 1 from public.order_manual_discounts where tenant_id = p_tenant and order_id = p_order) then
    raise exception using errcode = '22023', message = 'order already has a manual discount';
  end if;

  v_basis := v_order.gross_subtotal_minor - v_order.discount_total_minor;
  v_amount := case when v_kind = 'percentage'
    then pg_catalog.floor((v_basis::numeric * v_value::numeric) / 10000)::bigint
    else v_value end;
  if v_amount <= 0 or v_amount > v_basis then
    raise exception using errcode = 'PS026', message = 'manual discount outside the sale';
  end if;

  -- Spread over lines by NET value (gross line minus its promotion allocation), largest remainder.
  with l as (
    select ol.id, ol.line_number,
           ol.line_total_minor - coalesce((select sum(a.discount_minor) from public.order_line_adjustments a
             where a.tenant_id = p_tenant and a.order_line_id = ol.id), 0) as net
    from public.order_lines ol where ol.tenant_id = p_tenant and ol.order_id = p_order
  )
  select coalesce(sum(l.net), 0),
         coalesce(sum(pg_catalog.floor((v_amount::numeric * l.net) / v_basis)), 0)::bigint
  into v_net_sum, v_base_sum
  from l;
  if v_net_sum <> v_basis then
    raise exception using errcode = 'PR500', message = 'line net values do not reconcile to the order';
  end if;

  insert into public.order_line_adjustments (tenant_id, order_id, order_line_id, promotion_id, source, discount_minor)
  select p_tenant, p_order, x.id, null, 'manual', x.share
  from (
    select c.id,
           c.base + case when pg_catalog.row_number() over (order by c.rem desc, c.line_number) <= v_amount - v_base_sum
                         then 1 else 0 end as share
    from (
      select l.id, l.line_number,
             pg_catalog.floor((v_amount::numeric * l.net) / v_basis)::bigint as base,
             (v_amount::numeric * l.net) - pg_catalog.floor((v_amount::numeric * l.net) / v_basis) * v_basis as rem
      from (
        select ol.id, ol.line_number,
               ol.line_total_minor - coalesce((select sum(a.discount_minor) from public.order_line_adjustments a
                 where a.tenant_id = p_tenant and a.order_line_id = ol.id), 0) as net
        from public.order_lines ol where ol.tenant_id = p_tenant and ol.order_id = p_order
      ) l
    ) c
  ) x
  where x.share > 0;

  select coalesce(sum(discount_minor), 0) into v_alloc_sum from public.order_line_adjustments
  where tenant_id = p_tenant and order_id = p_order and source = 'manual';
  if v_alloc_sum <> v_amount then
    raise exception using errcode = 'PR500', message = 'manual allocation did not reconcile';
  end if;

  insert into public.order_manual_discounts (
    tenant_id, order_id, kind, value, basis_minor, discount_total_minor, reason, actor_membership_id)
  values (p_tenant, p_order, v_kind, v_value, v_basis, v_amount, v_reason, p_actor);

  perform orders_private.apply_order_discount(p_tenant, p_order, v_order.discount_total_minor + v_amount);
  return v_amount;
end;
$function$;

alter function promotions_private.apply_manual_discount(uuid, uuid, jsonb, uuid) owner to promotions_writer;
revoke all on function promotions_private.apply_manual_discount(uuid, uuid, jsonb, uuid) from public;
grant execute on function promotions_private.apply_manual_discount(uuid, uuid, jsonb, uuid) to pos_sales_writer;
do $block$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function promotions_private.apply_manual_discount(uuid, uuid, jsonb, uuid) from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on function promotions_private.apply_manual_discount(uuid, uuid, jsonb, uuid) from authenticated';
  end if;
end;
$block$;
revoke create on schema public, promotions_private from promotions_writer;

-- ---------------------------------------------------------------------------------------------
-- 4. Fingerprint fold + record_sale / resolve_replay_target.
-- ---------------------------------------------------------------------------------------------
grant create on schema pos_sales_private to pos_sales_writer;

create or replace function pos_sales_private.fold_manual_discount_fingerprint(
  p_fingerprint text, p_discount jsonb
) returns text language sql immutable set search_path = '' as $function$
  select pg_catalog.md5(p_fingerprint || E'\nmanual:' || coalesce(p_discount ->> 'kind', '') || ':'
    || coalesce(p_discount ->> 'value', '') || ':' || coalesce(p_discount ->> 'reason', ''));
$function$;
alter function pos_sales_private.fold_manual_discount_fingerprint(text, jsonb) owner to pos_sales_writer;
revoke all on function pos_sales_private.fold_manual_discount_fingerprint(text, jsonb) from public;

drop function if exists pos_sales_private.record_sale(uuid, uuid, uuid, text, bigint, bigint, jsonb, text, jsonb, jsonb, bigint);

create function pos_sales_private.record_sale(
  p_tenant_id uuid, p_register_id uuid, p_actor_membership_id uuid, p_idempotency_key text,
  p_expected_total_minor bigint, p_cash_received_minor bigint, p_lines jsonb,
  p_promotion_code text default null, p_tenders jsonb default null, p_customer jsonb default null,
  p_amount_paid_minor bigint default null, p_manual_discount jsonb default null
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
  -- A cashier discount is part of the intent too (sales without one keep their exact fingerprint).
  if p_manual_discount is not null then
    v_fingerprint := pos_sales_private.fold_manual_discount_fingerprint(v_fingerprint, p_manual_discount);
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
  -- Cashier ("instant") discount, applied after the promotion on what is left to pay.
  if p_manual_discount is not null then
    perform promotions_private.apply_manual_discount(
      p_tenant_id, v_order_id, p_manual_discount, p_actor_membership_id);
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

alter function pos_sales_private.record_sale(uuid, uuid, uuid, text, bigint, bigint, jsonb, text, jsonb, jsonb, bigint, jsonb) owner to pos_sales_writer;
revoke all on function pos_sales_private.record_sale(uuid, uuid, uuid, text, bigint, bigint, jsonb, text, jsonb, jsonb, bigint, jsonb) from public;
grant execute on function pos_sales_private.record_sale(uuid, uuid, uuid, text, bigint, bigint, jsonb, text, jsonb, jsonb, bigint, jsonb) to pos_sales_writer;

create or replace function pos_sales_private.resolve_replay_target(
  p_tenant_id uuid, p_normalized_key text, p_intent jsonb
) returns table (fingerprint_matches boolean, sale_id uuid, branch_id uuid, inventory_location_id uuid)
language plpgsql security definer set search_path = '' as $function$
declare v_key text := lower(btrim(p_normalized_key)); v_fingerprint text; v_sale public.pos_sales%rowtype;
begin
  if p_tenant_id is null or p_normalized_key is null or v_key = '' then return; end if;
  v_fingerprint := pos_sales_private.sale_intent_fingerprint(
    p_tenant_id, nullif(p_intent ->> 'register_id', '')::uuid,
    (p_intent ->> 'expected_total_minor')::bigint, (p_intent ->> 'cash_received_minor')::bigint,
    coalesce(p_intent -> 'lines', '[]'::jsonb), nullif(p_intent ->> 'promotion_code', ''),
    p_intent -> 'tenders');
  if p_intent ? 'amount_paid_minor' then
    v_fingerprint := pg_catalog.md5(v_fingerprint || E'\n' || (p_intent ->> 'amount_paid_minor'));
  end if;
  if p_intent ? 'manual_discount' then
    v_fingerprint := pos_sales_private.fold_manual_discount_fingerprint(v_fingerprint, p_intent -> 'manual_discount');
  end if;
  select * into v_sale from public.pos_sales s where s.tenant_id = p_tenant_id and s.normalized_idempotency_key = v_key;
  if not found then return; end if;
  if v_sale.payload_fingerprint is distinct from v_fingerprint then
    return query select false, null::uuid, v_sale.branch_id, v_sale.inventory_location_id;
  else
    return query select true, v_sale.id, v_sale.branch_id, v_sale.inventory_location_id;
  end if;
end;
$function$;

revoke create on schema pos_sales_private from pos_sales_writer;

do $block$
begin
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'anon') then
    execute 'revoke all on function pos_sales_private.record_sale(uuid, uuid, uuid, text, bigint, bigint, jsonb, text, jsonb, jsonb, bigint, jsonb) from anon';
    execute 'revoke all on function pos_sales_private.fold_manual_discount_fingerprint(text, jsonb) from anon';
  end if;
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'authenticated') then
    execute 'revoke all on function pos_sales_private.record_sale(uuid, uuid, uuid, text, bigint, bigint, jsonb, text, jsonb, jsonb, bigint, jsonb) from authenticated';
    execute 'revoke all on function pos_sales_private.fold_manual_discount_fingerprint(text, jsonb) from authenticated';
  end if;
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
    execute 'grant execute on function pos_sales_private.record_sale(uuid, uuid, uuid, text, bigint, bigint, jsonb, text, jsonb, jsonb, bigint, jsonb) to service_role';
  end if;
end;
$block$;
