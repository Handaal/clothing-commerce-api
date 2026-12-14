-- Storefront Arabic text for shop data (SDK 0.73): an Arabic name/description for products, categories,
-- collections, brands (vendors) and offers, plus the home hero, edited from Admin Mobile and the POS and
-- shown on the Arabic website. The English website never reads this table.
--
-- One row per (tenant, entity type, entity, locale). `fields` is a flat object of strings whose keys and
-- lengths are the API's Zod contract (src/contracts/storefront/translations.ts); the database keeps the
-- integrity floor: known entity types and locales, an object, a size ceiling, and (on write) that the
-- entity belongs to the tenant. "home" rows use the tenant id as their entity id.
-- Deny-by-default like storefront_site_text: only the security-definer functions below touch it.

create table public.storefront_translations (
  tenant_id uuid not null,
  entity_type text not null,
  entity_id uuid not null,
  locale text not null,
  fields jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint storefront_translations_pk primary key (tenant_id, entity_type, entity_id, locale),
  constraint storefront_translations_tenant_fk foreign key (tenant_id) references public.tenants (id) on delete restrict,
  constraint storefront_translations_entity_type check (
    entity_type in ('product', 'category', 'collection', 'vendor', 'promotion', 'home')),
  constraint storefront_translations_locale check (locale in ('ar')),
  constraint storefront_translations_is_object check (jsonb_typeof(fields) = 'object'),
  constraint storefront_translations_size check (octet_length(fields::text) <= 32768)
);
alter table public.storefront_translations enable row level security;
revoke all on public.storefront_translations from public;
do $b$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on public.storefront_translations from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then revoke all on public.storefront_translations from authenticated; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    revoke all on public.storefront_translations from service_role;
    grant select on public.storefront_translations to service_role;
  end if;
end $b$;

create function catalog_private.storefront_translation_json(t public.storefront_translations)
returns jsonb language sql immutable set search_path = '' as $function$
  select pg_catalog.jsonb_build_object(
    'entityType', t.entity_type,
    'entityId', t.entity_id,
    'locale', t.locale,
    'fields', t.fields,
    'updatedAt', pg_catalog.to_char(t.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
$function$;

-- Management list: every saved translation of one entity type.
create function catalog_private.list_storefront_translations(p_tenant uuid, p_entity_type text)
returns jsonb language sql stable security definer set search_path = '' as $function$
  select pg_catalog.jsonb_build_object('translations', coalesce(pg_catalog.jsonb_agg(
    catalog_private.storefront_translation_json(t) order by t.entity_id), '[]'::jsonb))
  from public.storefront_translations t
  where t.tenant_id = p_tenant and t.entity_type = p_entity_type;
$function$;

-- Save one entity's whole text for a locale; an empty object removes it. Returns the row or null.
create function catalog_private.upsert_storefront_translation(
  p_tenant uuid, p_entity_type text, p_entity_id uuid, p_locale text, p_fields jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $function$
declare
  v_owned boolean;
  v_row public.storefront_translations;
begin
  if p_fields is null or pg_catalog.jsonb_typeof(p_fields) <> 'object' then
    raise exception using errcode = 'SC422', message = 'translation fields must be an object';
  end if;
  v_owned := case p_entity_type
    when 'product' then exists (select 1 from public.products x where x.tenant_id = p_tenant and x.id = p_entity_id)
    when 'category' then exists (select 1 from public.categories x where x.tenant_id = p_tenant and x.id = p_entity_id)
    when 'collection' then exists (select 1 from public.collections x where x.tenant_id = p_tenant and x.id = p_entity_id)
    when 'vendor' then exists (select 1 from public.vendors x where x.tenant_id = p_tenant and x.id = p_entity_id)
    when 'promotion' then exists (select 1 from public.promotions x where x.tenant_id = p_tenant and x.id = p_entity_id)
    when 'home' then p_entity_id = p_tenant and exists (select 1 from public.tenants x where x.id = p_tenant)
    else false
  end;
  if not v_owned then
    raise exception using errcode = 'SC404', message = 'translation target not found';
  end if;

  if p_fields = '{}'::jsonb then
    delete from public.storefront_translations t
    where t.tenant_id = p_tenant and t.entity_type = p_entity_type
      and t.entity_id = p_entity_id and t.locale = p_locale;
    return null;
  end if;

  insert into public.storefront_translations as t (tenant_id, entity_type, entity_id, locale, fields)
  values (p_tenant, p_entity_type, p_entity_id, p_locale, p_fields)
  on conflict (tenant_id, entity_type, entity_id, locale)
    do update set fields = excluded.fields, updated_at = now()
  returning * into v_row;
  return catalog_private.storefront_translation_json(v_row);
end;
$function$;

-- PUBLIC read for the Storefront: one active tenant's texts for a locale, keyed by entity id. Unknown or
-- inactive tenants get empty maps. Rows of deleted entities are harmless (nothing on the site uses them).
create function catalog_private.public_storefront_translations(p_tenant uuid, p_locale text)
returns jsonb language sql stable security definer set search_path = '' as $function$
  with rows as (
    select t.entity_type, t.entity_id, t.fields
    from public.storefront_translations t
    join public.tenants tn on tn.id = t.tenant_id and tn.status = 'active'
    where t.tenant_id = p_tenant and t.locale = p_locale
  ),
  maps as (
    select r.entity_type, pg_catalog.jsonb_object_agg(r.entity_id::text, r.fields) as m
    from rows r where r.entity_type <> 'home' group by r.entity_type
  )
  select pg_catalog.jsonb_build_object(
    'locale', p_locale,
    'products', coalesce((select m from maps where entity_type = 'product'), '{}'::jsonb),
    'categories', coalesce((select m from maps where entity_type = 'category'), '{}'::jsonb),
    'collections', coalesce((select m from maps where entity_type = 'collection'), '{}'::jsonb),
    'vendors', coalesce((select m from maps where entity_type = 'vendor'), '{}'::jsonb),
    'promotions', coalesce((select m from maps where entity_type = 'promotion'), '{}'::jsonb),
    'home', (select r.fields from rows r where r.entity_type = 'home' limit 1));
$function$;

revoke all on function catalog_private.storefront_translation_json(public.storefront_translations) from public;
revoke all on function catalog_private.list_storefront_translations(uuid, text) from public;
revoke all on function catalog_private.upsert_storefront_translation(uuid, text, uuid, text, jsonb) from public;
revoke all on function catalog_private.public_storefront_translations(uuid, text) from public;
do $block$
begin
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
    execute 'grant execute on function catalog_private.storefront_translation_json(public.storefront_translations) to service_role';
    execute 'grant execute on function catalog_private.list_storefront_translations(uuid, text) to service_role';
    execute 'grant execute on function catalog_private.upsert_storefront_translation(uuid, text, uuid, text, jsonb) to service_role';
    execute 'grant execute on function catalog_private.public_storefront_translations(uuid, text) to service_role';
  end if;
end;
$block$;
