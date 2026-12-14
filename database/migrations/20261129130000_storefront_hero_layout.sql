-- Storefront hero layout (SDK 0.59).
--
-- Owner request 2026-11-29: the admin chooses between two home-hero layouts and edits either:
--   * 'split'      : the original design, copy + a featured product beside it (default, unchanged).
--   * 'full_image' : one edge-to-edge image filling the first screen, with the copy and button laid over
--                    it (the look of fashion sites such as or-egypt.com / woke-eg.com).
-- A full-screen hero needs a portrait crop on phones, so an optional hero_mobile_image is added (the
-- main image is used on phones when it is absent). Both images live under "<tenant>/storefront/" like
-- the existing hero image.
--
-- upsert_storefront_content stays a full replacement EXCEPT for the two new fields: an older client that
-- does not send `layout` / `mobileImage` keeps the saved values instead of silently resetting them.
-- Function signatures are unchanged, so existing grants persist.

alter table public.storefront_content
  add column if not exists hero_layout text not null default 'split',
  add column if not exists hero_mobile_image_bucket text,
  add column if not exists hero_mobile_image_path text,
  add column if not exists hero_mobile_image_alt text;

alter table public.storefront_content drop constraint if exists storefront_content_hero_layout;
alter table public.storefront_content
  add constraint storefront_content_hero_layout check (hero_layout in ('split', 'full_image'));
alter table public.storefront_content drop constraint if exists storefront_content_mobile_image_pair;
alter table public.storefront_content
  add constraint storefront_content_mobile_image_pair
    check ((hero_mobile_image_bucket is null) = (hero_mobile_image_path is null));
alter table public.storefront_content drop constraint if exists storefront_content_mobile_image_scoped;
alter table public.storefront_content
  add constraint storefront_content_mobile_image_scoped check (hero_mobile_image_path is null
    or (hero_mobile_image_path like tenant_id::text || '/storefront/%' and hero_mobile_image_path !~ '\.\.'));
alter table public.storefront_content drop constraint if exists storefront_content_mobile_image_alt_len;
alter table public.storefront_content
  add constraint storefront_content_mobile_image_alt_len
    check (hero_mobile_image_alt is null or length(hero_mobile_image_alt) <= 300);

create or replace function catalog_private.storefront_content_detail(p_tenant uuid)
returns jsonb language sql stable security definer set search_path = '' as $function$
  select jsonb_build_object(
    'hero', jsonb_build_object(
      'layout', coalesce(c.hero_layout, 'split'),
      'eyebrow', c.hero_eyebrow, 'title', c.hero_title, 'subtitle', c.hero_subtitle,
      'ctaLabel', c.hero_cta_label, 'ctaHref', c.hero_cta_href,
      'image', case when c.hero_image_path is null then null else jsonb_build_object(
        'bucket', c.hero_image_bucket, 'path', c.hero_image_path, 'altText', c.hero_image_alt) end,
      'mobileImage', case when c.hero_mobile_image_path is null then null else jsonb_build_object(
        'bucket', c.hero_mobile_image_bucket, 'path', c.hero_mobile_image_path,
        'altText', c.hero_mobile_image_alt) end),
    'featuredHeading', c.featured_heading,
    'featuredProductIds', to_jsonb(c.featured_product_ids),
    'featuredCollectionIds', to_jsonb(c.featured_collection_ids),
    'updatedAt', case when c.tenant_id is null then null
      else to_char(c.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') end)
  from (select 1) one
  left join public.storefront_content c on c.tenant_id = p_tenant;
$function$;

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

  select * into v_existing from public.storefront_content where tenant_id = p_tenant;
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

  insert into public.storefront_content as sc (tenant_id, hero_layout, hero_eyebrow, hero_title, hero_subtitle,
    hero_cta_label, hero_cta_href, hero_image_bucket, hero_image_path, hero_image_alt,
    hero_mobile_image_bucket, hero_mobile_image_path, hero_mobile_image_alt, featured_heading,
    featured_product_ids, featured_collection_ids)
  values (p_tenant, v_layout, nullif(btrim(v_hero->>'eyebrow'), ''), nullif(btrim(v_hero->>'title'), ''),
    nullif(btrim(v_hero->>'subtitle'), ''), nullif(btrim(v_hero->>'ctaLabel'), ''),
    nullif(btrim(v_hero->>'ctaHref'), ''),
    case when jsonb_typeof(v_image) = 'object' then v_image->>'bucket' end,
    case when jsonb_typeof(v_image) = 'object' then v_image->>'path' end,
    case when jsonb_typeof(v_image) = 'object' then nullif(btrim(v_image->>'altText'), '') end,
    v_mobile_bucket, v_mobile_path, v_mobile_alt,
    nullif(btrim(p_payload->>'featuredHeading'), ''), v_products, v_collections)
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
    updated_at = now();
  return catalog_private.storefront_content_detail(p_tenant);
end;
$function$;

create or replace function catalog_public.get_storefront_content(p_tenant_id uuid, p_brand_id uuid default null)
returns jsonb language sql stable security definer set search_path = '' as $function$
  select jsonb_build_object(
    'hero', case when c.tenant_id is null then null else jsonb_build_object(
      'layout', c.hero_layout,
      'eyebrow', c.hero_eyebrow, 'title', c.hero_title, 'subtitle', c.hero_subtitle,
      'ctaLabel', c.hero_cta_label, 'ctaHref', c.hero_cta_href,
      'image', case when c.hero_image_path is null then null else jsonb_build_object(
        'bucket', c.hero_image_bucket, 'path', c.hero_image_path, 'altText', c.hero_image_alt) end,
      'mobileImage', case when c.hero_mobile_image_path is null then null else jsonb_build_object(
        'bucket', c.hero_mobile_image_bucket, 'path', c.hero_mobile_image_path,
        'altText', c.hero_mobile_image_alt) end) end,
    'featuredHeading', c.featured_heading,
    'featuredProducts', coalesce((
      select jsonb_agg(catalog_public.build_published_product(p) order by f.ord)
      from unnest(c.featured_product_ids) with ordinality as f(id, ord)
      join public.products p on p.tenant_id = c.tenant_id and p.id = f.id
      where (p_brand_id is null or p.brand_id = p_brand_id)
        and catalog_public.is_publicly_visible(p)), '[]'::jsonb),
    'featuredCollections', coalesce((
      select jsonb_agg(catalog_public.build_collection_summary(col) order by f.ord)
      from unnest(c.featured_collection_ids) with ordinality as f(id, ord)
      join public.collections col on col.tenant_id = c.tenant_id and col.id = f.id
      where catalog_public.is_collection_publicly_visible(col)), '[]'::jsonb))
  from (select 1) one
  left join public.storefront_content c on c.tenant_id = p_tenant_id;
$function$;
