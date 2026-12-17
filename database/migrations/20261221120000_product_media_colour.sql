-- A photo per colour (owner request 2026-12-17, SDK 0.85). product_media.variant_id has existed since
-- 20260912180000 (the composite FK keeps it inside the same product), but nothing could set it after the
-- upload. The POS and Admin Mobile now tag a photo with a COLOUR; the API stores that as one variant of the
-- colour (any size), and the storefront shows the photo for every size of that colour. A null variant
-- means "every colour" (the previous behaviour, still the default).
--
-- Only a new function; no table or projection change (the public product read already returns variantId).

create function catalog_private.set_product_media_variant(
  p_tenant_id uuid, p_media_id uuid, p_variant_id uuid
)
returns table (media_id uuid, variant_id uuid)
language plpgsql security definer set search_path = '' as $function$
#variable_conflict use_column
declare
  v_product uuid;
begin
  select m.product_id into v_product
  from public.product_media m
  where m.tenant_id = p_tenant_id and m.id = p_media_id and m.status = 'active';
  if v_product is null then
    raise exception using errcode = 'CT005', message = 'product media not found';
  end if;
  if p_variant_id is not null and not exists (
    select 1 from public.product_variants v
    where v.tenant_id = p_tenant_id and v.product_id = v_product and v.id = p_variant_id
  ) then
    raise exception using errcode = 'CT002', message = 'variant not found for this product';
  end if;
  update public.product_media m
  set variant_id = p_variant_id, updated_at = pg_catalog.now()
  where m.tenant_id = p_tenant_id and m.id = p_media_id;
  return query
    select m.id, m.variant_id from public.product_media m
    where m.tenant_id = p_tenant_id and m.id = p_media_id;
end;
$function$;

revoke all on function catalog_private.set_product_media_variant(uuid, uuid, uuid) from public;
do $block$
begin
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
    execute 'grant execute on function catalog_private.set_product_media_variant(uuid, uuid, uuid) to service_role';
  end if;
end;
$block$;
