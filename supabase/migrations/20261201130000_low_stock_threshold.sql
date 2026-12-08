-- Low-stock threshold: one tenant-wide number an owner/manager sets (settings.manage) that decides when an
-- item is "running low". An item (variant) is running low when 1 <= on hand <= low_stock_threshold, and out
-- of stock at 0. The same number drives:
--   * the POS Inventory screen row highlighting (returned alongside GET /api/v1/inventory), and
--   * the insights report's runningLowItems when the caller does not pass ?lowStockThreshold.
-- There is no per-variant override: one threshold per business keeps it simple to explain.
--
-- Edited through the existing business settings boundary (GET/PATCH /api/v1/settings/business), so it
-- inherits that write path's idempotency ledger and settings.manage gate. Both settings_private functions
-- below are replaced in place (create or replace keeps their settings_writer owner and service_role grant).

alter table public.tenants
  add column low_stock_threshold integer not null default 5,
  add constraint tenants_low_stock_threshold_range check (low_stock_threshold between 1 and 1000);
comment on column public.tenants.low_stock_threshold is
  'Tenant-wide running-low threshold in units on hand: 1..threshold is low, 0 is out of stock. Default 5.';

create or replace function settings_private.business_json(t public.tenants) returns jsonb
language sql stable set search_path = '' as $f$
  select jsonb_build_object('id', t.id, 'slug', t.slug, 'normalizedSlug', t.normalized_slug,
    'displayName', t.display_name, 'legalName', t.legal_name, 'status', t.status,
    'onboardingState', t.onboarding_state, 'defaultLocale', t.default_locale,
    'defaultTimezone', t.default_timezone, 'defaultCurrency', t.default_currency,
    'countryCode', t.country_code, 'contactEmail', t.contact_email, 'contactPhone', t.contact_phone,
    'taxIdentifier', t.tax_identifier, 'lowStockThreshold', t.low_stock_threshold,
    'createdAt', t.created_at, 'updatedAt', t.updated_at)
$f$;

create or replace function settings_private.write_business(p_tenant uuid, p_actor uuid, p_key text, p_input jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $f$
declare v_intent jsonb; v_replay jsonb; v_cur public.tenants; v_row public.tenants;
begin
  if p_tenant is null or p_actor is null then raise exception using errcode = '22023', message = 'invalid business command'; end if;
  perform settings_private.only_keys(p_input, array['displayName', 'legalName', 'contactEmail',
    'contactPhone', 'defaultTimezone', 'countryCode', 'taxIdentifier', 'defaultCurrency', 'lowStockThreshold']);
  -- Nested checks so the integer cast only ever sees 1-4 plain digits (SQL OR does not short-circuit).
  if p_input ? 'lowStockThreshold' then
    if pg_catalog.jsonb_typeof(p_input -> 'lowStockThreshold') <> 'number'
      or (p_input ->> 'lowStockThreshold') !~ '^[0-9]{1,4}$' then
      raise exception using errcode = '22023', message = 'invalid low stock threshold';
    end if;
    if (p_input ->> 'lowStockThreshold')::integer not between 1 and 1000 then
      raise exception using errcode = '22023', message = 'invalid low stock threshold';
    end if;
  end if;
  v_intent := jsonb_build_object('op', 'write_business', 'actor', p_actor, 'input', p_input);
  v_replay := settings_private.replay(p_tenant, p_key, v_intent);
  if v_replay is not null then return v_replay; end if;

  select * into v_cur from public.tenants where id = p_tenant for update;
  if not found then raise exception using errcode = 'ST404', message = 'tenant not found'; end if;
  if p_input ? 'defaultCurrency'
    and (p_input ->> 'defaultCurrency') is distinct from v_cur.default_currency
    and exists (select 1 from public.orders where tenant_id = p_tenant) then
    raise exception using errcode = 'SC409', message = 'default_currency is locked once the tenant has orders';
  end if;

  update public.tenants set
    display_name = case when p_input ? 'displayName' then p_input ->> 'displayName' else display_name end,
    legal_name = case when p_input ? 'legalName' then p_input ->> 'legalName' else legal_name end,
    contact_email = case when p_input ? 'contactEmail' then p_input ->> 'contactEmail' else contact_email end,
    contact_phone = case when p_input ? 'contactPhone' then p_input ->> 'contactPhone' else contact_phone end,
    default_timezone = case when p_input ? 'defaultTimezone' then p_input ->> 'defaultTimezone' else default_timezone end,
    country_code = case when p_input ? 'countryCode' then p_input ->> 'countryCode' else country_code end,
    tax_identifier = case when p_input ? 'taxIdentifier' then p_input ->> 'taxIdentifier' else tax_identifier end,
    default_currency = case when p_input ? 'defaultCurrency' then p_input ->> 'defaultCurrency' else default_currency end,
    low_stock_threshold = case when p_input ? 'lowStockThreshold'
      then (p_input ->> 'lowStockThreshold')::integer else low_stock_threshold end,
    updated_at = clock_timestamp()
  where id = p_tenant returning * into v_row;
  return settings_private.record(p_tenant, p_key, v_intent, settings_private.business_json(v_row));
end;
$f$;
