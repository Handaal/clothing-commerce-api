-- Storefront-control audit fixes (2026-12-07). Append-only: functions are redefined with CREATE OR REPLACE,
-- which keeps their owners and grants.
--
-- 1. Item sales never make an item free: a sale whose result would be 0 or less does not apply to that
--    price (a fixed "200 off" leaves cheaper items at their price). New sales are capped below 100%.
-- 2. A brand-scoped offer prices only its own brand's lines in a mixed-brand cart (basis, minimum, buy-X-get-Y
--    and the per-line allocation), instead of discounting the whole cart.
-- 3. When an entered code is real but does not apply, evaluate/quote say why ("codeHint": minimum not met by
--    how much, or no eligible items) so the website can tell the shopper.
-- 4. Home-page content saves accept an optional expectedUpdatedAt and refuse (SC409) a save made from an
--    older copy, so the POS and Admin Mobile cannot silently overwrite each other.
-- 5. The return window starts when an online order was last delivered (fulfilled), not when it was placed.
--    In-store sales are fulfilled at the till, so their window is unchanged.
-- 6. Staff can remove a website sign-up (settings.manage), e.g. on the person's request.

-- 1 ------------------------------------------------------------------------------------------------------
create or replace function catalog_private.effective_unit_price(
  p_tenant uuid, p_product uuid, p_currency text, p_list_price bigint
) returns bigint language sql stable security definer set search_path = '' as $function$
  select least(p_list_price, coalesce((
    select min(x.price) from (
      select case
        when s.benefit_type = 'percentage'
          then p_list_price - floor(p_list_price::numeric * s.benefit_percent_bp::numeric / 10000)::bigint
        else p_list_price - s.benefit_amount_minor
      end as price
      from public.catalog_sales s
      where s.tenant_id = p_tenant
        and (s.benefit_type <> 'fixed_amount' or s.benefit_currency = p_currency)
        and catalog_private.sale_applies(s, p_product)
    ) x
    where x.price > 0
  ), p_list_price));
$function$;

alter table public.catalog_sales
  add constraint catalog_sales_percent_below_full check (benefit_percent_bp is null or benefit_percent_bp < 10000) not valid;

-- 2 + 3 --------------------------------------------------------------------------------------------------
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
  v_lines jsonb;
  v_best_lines jsonb;
  v_scope_gross bigint;
  v_code_hint jsonb := null;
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

    -- A brand-scoped offer prices only that brand's lines (mixed-brand carts, 2026-12-07 audit).
    if v_promo.brand_id is null then
      v_lines := p_lines;
    else
      select coalesce(jsonb_agg(bl.value order by (bl.value->>'ord')::int), '[]'::jsonb) into v_lines
      from jsonb_array_elements(p_lines) as bl(value)
      join public.product_variants as bv on bv.tenant_id = p_tenant and bv.id = (bl.value->>'variantId')::uuid
      join public.products as bp on bp.tenant_id = p_tenant and bp.id = bv.product_id
      where bp.brand_id = v_promo.brand_id;
    end if;
    v_scope_gross := 0;
    for v_line in select value from jsonb_array_elements(v_lines) loop
      v_scope_gross := v_scope_gross + (v_line->>'lineTotalMinor')::bigint;
    end loop;

    if v_promo.target_type = 'order' then
      v_basis := v_scope_gross;
    else
      v_basis := 0;
      for v_line in select value from jsonb_array_elements(v_lines) loop
        if promotions_private.line_matches_targets(
          p_tenant, v_promo.id, (v_line->>'productId')::uuid, (v_line->>'variantId')::uuid
        ) then
          v_basis := v_basis + (v_line->>'lineTotalMinor')::bigint;
        end if;
      end loop;
    end if;

    if v_promo.min_subtotal_minor is not null and v_scope_gross < v_promo.min_subtotal_minor then
      if v_source = 'code' then
        v_code_hint := jsonb_build_object('reason', 'minimum_not_met',
          'minSubtotalMinor', v_promo.min_subtotal_minor, 'shortByMinor', v_promo.min_subtotal_minor - v_scope_gross);
      end if;
      continue;
    end if;
    if v_basis <= 0 then
      if v_source = 'code' then
        v_code_hint := jsonb_build_object('reason', 'no_eligible_items', 'minSubtotalMinor', null, 'shortByMinor', null);
      end if;
      continue;
    end if;

    if v_promo.benefit_type = 'percentage' then
      v_discount := floor(v_basis::numeric * v_promo.benefit_percent_bp::numeric / 10000)::bigint;
    elsif v_promo.benefit_type = 'buy_x_get_y' then
      v_discount := promotions_private.bxgy_discount(
        p_tenant, v_promo.id, v_promo.target_type, v_promo.buy_quantity, v_promo.get_quantity, v_lines);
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
      v_best_lines := v_lines;
      if v_source = 'code' then v_best_code := v_code; end if;
    end if;
  end loop;

  if not v_have_best then
    return jsonb_build_object('applied', false, 'codeStatus', v_code_status,
      'grossSubtotalMinor', v_gross, 'discountTotalMinor', 0, 'eligibleBasisMinor', 0,
      'allocations', '[]'::jsonb, 'codeHint', v_code_hint);
  end if;

  v_allocations := promotions_private.allocate(
    p_tenant, v_best_promo.id, v_best_promo.target_type, v_best_lines, v_best_basis, v_best_discount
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
    'allocations', v_allocations,
    'codeHint', case when v_best_source = 'code' then null else v_code_hint end
  );
  return v_result;
end;
$function$;

create or replace function online_private.quote_checkout(p_intent jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $function$
declare
  t uuid := (p_intent->>'tenantId')::uuid;
  b uuid := (p_intent->>'brandId')::uuid;
  promo_code text := nullif(btrim(p_intent->>'promotionCode'), '');
  c public.storefront_checkout_settings;
  line jsonb; resolved jsonb := '[]'; ord int := 0; gross numeric := 0; v_eval jsonb;
  v_discount bigint; v_net bigint; v_delivery jsonb;
begin
  if t is null or b is null or jsonb_typeof(p_intent->'lines') is distinct from 'array'
    or jsonb_array_length(p_intent->'lines') not between 1 and 100 then
    raise exception using errcode='22023',message='invalid quote';
  end if;
  c := online_private.resolve_context(t,b);
  if (select count(*) <> count(distinct value->>'variantId') from jsonb_array_elements(p_intent->'lines')) then
    raise exception using errcode='22023',message='duplicate variant';
  end if;
  for line in select value from jsonb_array_elements(p_intent->'lines') order by value->>'variantId' loop
    if (line->>'quantity')::numeric not between 1 and 10000 or (line->>'quantity')::numeric <> trunc((line->>'quantity')::numeric) then
      raise exception using errcode='22023',message='invalid quantity';
    end if;
    ord := ord + 1;
    line := online_private.resolve_line(t,b,(line->>'variantId')::uuid,c.currency,(line->>'quantity')::bigint);
    resolved := resolved || jsonb_build_array(jsonb_build_object('ord',ord,'variantId',line->>'variant_id',
      'productId',line->>'product_id','quantity',(line->>'quantity')::bigint,
      'lineTotalMinor',(line->>'unit_price_minor')::bigint*(line->>'quantity')::bigint));
    gross := gross + (line->>'unit_price_minor')::numeric * (line->>'quantity')::numeric;
  end loop;
  v_eval := promotions_private.evaluate(t,'online',c.currency,b,null,resolved,promo_code);
  v_discount := coalesce((v_eval->>'discountTotalMinor')::bigint,0);
  v_net := gross::bigint - v_discount;
  v_delivery := online_private.delivery_charge(t, b, c.free_delivery_threshold_minor,
    p_intent->>'zoneCode', v_net);
  return jsonb_build_object('currency',c.currency,'grossSubtotalMinor',gross::bigint,
    'discountTotalMinor',v_discount,
    'totalMinor',v_net + coalesce((v_delivery->>'feeMinor')::bigint, 0),
    'codeStatus',v_eval->>'codeStatus',
    'codeHint',case when jsonb_typeof(v_eval->'codeHint') = 'object' then v_eval->'codeHint' else null end,
    'promotion',case when (v_eval->>'applied')::boolean then jsonb_build_object(
      'promotionId',v_eval->>'promotionId','name',v_eval->>'promotionName','benefitType',v_eval->>'benefitType',
      'activation',case when nullif(v_eval->>'codeId','') is not null then 'code' else 'automatic' end,
      'code',v_eval->>'codeSnapshot','discountTotalMinor',(v_eval->>'discountTotalMinor')::bigint) else null end,
    'delivery', jsonb_build_object(
      'required', (v_delivery->>'required')::boolean,
      'feeMinor', v_delivery->'feeMinor',
      'zone', v_delivery->'zone',
      'freeDeliveryThresholdMinor', v_delivery->'freeDeliveryThresholdMinor',
      'freeApplied', (v_delivery->>'freeApplied')::boolean));
end;
$function$;

-- 4 ------------------------------------------------------------------------------------------------------
create or replace function catalog_private.upsert_storefront_content(p_tenant uuid, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $function$
declare
  v_products uuid[] := coalesce((select array_agg((value #>> '{}')::uuid order by ord)
    from jsonb_array_elements(coalesce(p_payload->'featuredProductIds', '[]'::jsonb)) with ordinality as e(value, ord)), '{}');
  v_collections uuid[] := coalesce((select array_agg((value #>> '{}')::uuid order by ord)
    from jsonb_array_elements(coalesce(p_payload->'featuredCollectionIds', '[]'::jsonb)) with ordinality as e(value, ord)), '{}');
  v_hero jsonb := coalesce(p_payload->'hero', '{}'::jsonb);
  v_image jsonb := v_hero->'image';
  v_mobile jsonb := v_hero->'mobileImage';
  v_existing public.storefront_content%rowtype;
  v_layout text;
  v_mobile_bucket text; v_mobile_path text; v_mobile_alt text;
  v_feat_product uuid; v_feat_media uuid; v_feat_label text; v_feat_price boolean;
begin
  if cardinality(v_products) <> (select count(distinct x) from unnest(v_products) x)
    or cardinality(v_collections) <> (select count(distinct x) from unnest(v_collections) x) then
    raise exception using errcode = 'SC422', message = 'featured ids must be unique';
  end if;
  if exists (select 1 from unnest(v_products) x
    where not exists (select 1 from public.products p where p.tenant_id = p_tenant and p.id = x)) then
    raise exception using errcode = 'SC422', message = 'featured product not found';
  end if;
  if exists (select 1 from unnest(v_collections) x
    where not exists (select 1 from public.collections c where c.tenant_id = p_tenant and c.id = x)) then
    raise exception using errcode = 'SC422', message = 'featured collection not found';
  end if;

  select * into v_existing from public.storefront_content where tenant_id = p_tenant for update;
  -- Optimistic check (SDK 0.68): an editor that loaded an older copy must reload instead of overwriting
  -- what another app saved meanwhile. null = "I loaded a store that was never saved".
  if p_payload ? 'expectedUpdatedAt' then
    if (jsonb_typeof(p_payload->'expectedUpdatedAt') = 'null' and v_existing.tenant_id is not null)
      or (jsonb_typeof(p_payload->'expectedUpdatedAt') = 'string' and (v_existing.tenant_id is null
        or to_char(v_existing.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
          <> p_payload->>'expectedUpdatedAt')) then
      raise exception using errcode = 'SC409', message = 'content changed since it was loaded';
    end if;
  end if;
  v_layout := coalesce(nullif(btrim(v_hero->>'layout'), ''), v_existing.hero_layout, 'split');
  if v_layout not in ('split', 'full_image') then
    raise exception using errcode = 'SC422', message = 'unknown hero layout';
  end if;
  if v_hero ? 'mobileImage' then
    if jsonb_typeof(v_mobile) = 'object' then
      v_mobile_bucket := v_mobile->>'bucket';
      v_mobile_path := v_mobile->>'path';
      v_mobile_alt := nullif(btrim(v_mobile->>'altText'), '');
    end if;
  else
    v_mobile_bucket := v_existing.hero_mobile_image_bucket;
    v_mobile_path := v_existing.hero_mobile_image_path;
    v_mobile_alt := v_existing.hero_mobile_image_alt;
  end if;

  -- Featured product (SDK 0.60): each key omitted = keep the saved value.
  v_feat_product := case when v_hero ? 'featuredProductId'
    then nullif(v_hero->>'featuredProductId', '')::uuid else v_existing.hero_featured_product_id end;
  v_feat_media := case when v_hero ? 'featuredMediaId'
    then nullif(v_hero->>'featuredMediaId', '')::uuid else v_existing.hero_featured_media_id end;
  v_feat_label := case when v_hero ? 'featuredLabel'
    then nullif(btrim(v_hero->>'featuredLabel'), '') else v_existing.hero_featured_label end;
  v_feat_price := case when v_hero ? 'featuredShowPrice' and jsonb_typeof(v_hero->'featuredShowPrice') = 'boolean'
    then (v_hero->>'featuredShowPrice')::boolean else coalesce(v_existing.hero_featured_show_price, true) end;
  if v_feat_product is not null and not exists (select 1 from public.products p
      where p.tenant_id = p_tenant and p.id = v_feat_product) then
    raise exception using errcode = 'SC422', message = 'hero product not found';
  end if;
  if v_feat_product is null then
    v_feat_media := null;
  elsif v_feat_media is not null and not exists (select 1 from public.product_media m
      where m.tenant_id = p_tenant and m.product_id = v_feat_product and m.id = v_feat_media
        and m.status = 'active') then
    -- A photo from another product (e.g. the product was just changed): fall back to the main photo.
    v_feat_media := null;
  end if;

  insert into public.storefront_content as sc (tenant_id, hero_layout, hero_eyebrow, hero_title, hero_subtitle,
    hero_cta_label, hero_cta_href, hero_image_bucket, hero_image_path, hero_image_alt,
    hero_mobile_image_bucket, hero_mobile_image_path, hero_mobile_image_alt, featured_heading,
    featured_product_ids, featured_collection_ids, hero_featured_product_id, hero_featured_media_id,
    hero_featured_label, hero_featured_show_price)
  values (p_tenant, v_layout, nullif(btrim(v_hero->>'eyebrow'), ''), nullif(btrim(v_hero->>'title'), ''),
    nullif(btrim(v_hero->>'subtitle'), ''), nullif(btrim(v_hero->>'ctaLabel'), ''),
    nullif(btrim(v_hero->>'ctaHref'), ''),
    case when jsonb_typeof(v_image) = 'object' then v_image->>'bucket' end,
    case when jsonb_typeof(v_image) = 'object' then v_image->>'path' end,
    case when jsonb_typeof(v_image) = 'object' then nullif(btrim(v_image->>'altText'), '') end,
    v_mobile_bucket, v_mobile_path, v_mobile_alt,
    nullif(btrim(p_payload->>'featuredHeading'), ''), v_products, v_collections,
    v_feat_product, v_feat_media, v_feat_label, v_feat_price)
  on conflict (tenant_id) do update set
    hero_layout = excluded.hero_layout,
    hero_eyebrow = excluded.hero_eyebrow, hero_title = excluded.hero_title,
    hero_subtitle = excluded.hero_subtitle, hero_cta_label = excluded.hero_cta_label,
    hero_cta_href = excluded.hero_cta_href, hero_image_bucket = excluded.hero_image_bucket,
    hero_image_path = excluded.hero_image_path, hero_image_alt = excluded.hero_image_alt,
    hero_mobile_image_bucket = excluded.hero_mobile_image_bucket,
    hero_mobile_image_path = excluded.hero_mobile_image_path,
    hero_mobile_image_alt = excluded.hero_mobile_image_alt,
    featured_heading = excluded.featured_heading,
    featured_product_ids = excluded.featured_product_ids,
    featured_collection_ids = excluded.featured_collection_ids,
    hero_featured_product_id = excluded.hero_featured_product_id,
    hero_featured_media_id = excluded.hero_featured_media_id,
    hero_featured_label = excluded.hero_featured_label,
    hero_featured_show_price = excluded.hero_featured_show_price,
    updated_at = greatest(now(), sc.updated_at + interval '1 millisecond');
  return catalog_private.storefront_content_detail(p_tenant);
end;
$function$;

-- 5 ------------------------------------------------------------------------------------------------------
create or replace function returns_private.return_eligibility(p_tenant uuid,p_order uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $f$
declare o public.orders; p public.payments; s public.return_settings; reason text; ceiling bigint;
begin
 select * into o from public.orders where tenant_id=p_tenant and id=p_order;
 if not found then raise exception using errcode='RT404',message='order not found'; end if;
 select * into s from public.return_settings where tenant_id=p_tenant;
 select * into p from public.payments where tenant_id=p_tenant and order_id=p_order;
 reason:=case when s.enabled is distinct from true then 'RETURNS_DISABLED'
 when o.status<>'placed' then 'ORDER_NOT_RETURNABLE'
 when p.status is distinct from 'captured' then 'PAYMENT_NOT_CAPTURED'
 when s.window_days is not null and now()>coalesce((select max(f.fulfilled_at) from public.fulfillments f where f.tenant_id=p_tenant and f.order_id=o.id),o.placed_at)+make_interval(days=>s.window_days) then 'RETURN_WINDOW_EXPIRED' else null end;
 if reason is null and not exists(
  select 1 from public.order_lines l where l.tenant_id=p_tenant and l.order_id=p_order
  and least(l.quantity,coalesce((select sum(fl.quantity) from public.fulfillment_lines fl where fl.tenant_id=p_tenant and fl.order_line_id=l.id),0))>
  coalesce((select sum(rl.quantity) from public.return_lines rl where rl.tenant_id=p_tenant and rl.order_line_id=l.id),0)
 ) then reason:='RETURN_QUANTITY_EXCEEDED'; end if;
 ceiling:=greatest(0,least(coalesce(p.amount_minor,0),o.total_minor)-coalesce((select sum(amount_minor) from public.refunds where tenant_id=p_tenant and payment_id=p.id),0));
 return jsonb_build_object('orderId',o.id,'currency',o.currency,'eligible',reason is null,'reason',reason,
 'maxRefundableMinor',case when reason is null then ceiling else 0 end,
 'policy',jsonb_build_object('windowDays',s.window_days,'allowedReasons',s.allowed_reasons,'manualRefundsEnabled',coalesce(s.manual_refunds_enabled,false),'maxManualRefundMinor',s.max_manual_refund_minor),
 'lines',(select jsonb_agg(jsonb_build_object('orderLineId',l.id,'lineNumber',l.line_number,'variantId',l.variant_id,
 'purchasedQuantity',l.quantity,'fulfilledQuantity',coalesce((select sum(fl.quantity) from public.fulfillment_lines fl where fl.tenant_id=p_tenant and fl.order_line_id=l.id),0),
 'returnedQuantity',coalesce((select sum(rl.quantity) from public.return_lines rl where rl.tenant_id=p_tenant and rl.order_line_id=l.id),0),
 'eligibleQuantity',case when reason is null then greatest(0,least(l.quantity,coalesce((select sum(fl.quantity) from public.fulfillment_lines fl where fl.tenant_id=p_tenant and fl.order_line_id=l.id),0))-coalesce((select sum(rl.quantity) from public.return_lines rl where rl.tenant_id=p_tenant and rl.order_line_id=l.id),0)) else 0 end,
 'unitPriceMinor',l.unit_price_minor) order by l.line_number) from public.order_lines l where l.tenant_id=p_tenant and l.order_id=p_order));
end $f$;

create or replace function online_private.return_request_refusal(p_tenant uuid, p_order uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  o public.orders;
  s public.return_settings;
begin
  select * into o from public.orders where tenant_id = p_tenant and id = p_order;
  select * into s from public.return_settings where tenant_id = p_tenant;
  if s.enabled is distinct from true then return 'RETURNS_DISABLED'; end if;
  if o.status <> 'placed' then return 'ORDER_CANCELLED'; end if;
  if s.window_days is not null and pg_catalog.now() > coalesce((select pg_catalog.max(f.fulfilled_at) from public.fulfillments f where f.tenant_id = p_tenant and f.order_id = o.id), o.placed_at) + pg_catalog.make_interval(days => s.window_days) then
    return 'RETURN_WINDOW_EXPIRED';
  end if;
  if not exists (
    select 1 from online_private.order_line_return_state(p_tenant, p_order) x where x.fulfilled > 0
  ) then
    return 'NOT_YET_DELIVERED';
  end if;
  if not exists (
    select 1 from online_private.order_line_return_state(p_tenant, p_order) x
    where x.fulfilled - x.returned - x.requested > 0
  ) then
    return 'NOTHING_TO_RETURN';
  end if;
  return null;
end;
$function$;

create or replace function online_private.track_storefront_order(
  p_tenant uuid,
  p_brand uuid,
  p_reference text,
  p_phone text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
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
$function$;

-- 6 ------------------------------------------------------------------------------------------------------
create function online_private.remove_storefront_subscriber(p_tenant uuid, p_subscriber uuid)
returns boolean language plpgsql security definer set search_path = '' as $function$
begin
  delete from public.storefront_subscribers where tenant_id = p_tenant and id = p_subscriber;
  if not found then
    raise exception using errcode = 'MK404', message = 'subscriber not found';
  end if;
  return true;
end;
$function$;
revoke all on function online_private.remove_storefront_subscriber(uuid, uuid) from public;
do $block$
begin
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'anon') then
    revoke all on function online_private.remove_storefront_subscriber(uuid, uuid) from anon;
  end if;
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'authenticated') then
    revoke all on function online_private.remove_storefront_subscriber(uuid, uuid) from authenticated;
  end if;
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
    grant execute on function online_private.remove_storefront_subscriber(uuid, uuid) to service_role;
  end if;
end;
$block$;

-- 7 ------------------------------------------------------------------------------------------------------
-- The apps edit checkout/delivery per brand, but the website uses ONE brand (the shop-setup site link).
-- Each brand's settings now say whether they are the website's, so the editors open on it and label it.
create or replace function settings_private.storefront_json(s public.storefront_checkout_settings) returns jsonb
language sql stable set search_path = '' as $f$
  select jsonb_build_object('tenantId', s.tenant_id, 'brandId', s.brand_id,
    'inventoryLocationId', s.inventory_location_id, 'currency', s.currency, 'codEnabled', s.cod_enabled,
    'isWebsiteBrand', exists (select 1 from settings_private.storefront_site w
      where w.tenant_id = s.tenant_id and w.brand_id = s.brand_id))
$f$;
