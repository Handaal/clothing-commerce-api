-- SDK 0.77: the public delivery options also say whether the brand takes cash on delivery, so the website
-- stops promising it when the owner has switched it off. Same function as 20261119130000 plus
-- `cashOnDelivery`, which is left out when the brand has no checkout settings yet. No data changes.

create or replace function online_private.delivery_options(p_tenant uuid, p_brand uuid)
returns jsonb language sql stable security definer set search_path = '' as $function$
  select jsonb_build_object(
    'currency', (select s.currency from public.storefront_checkout_settings s
                  where s.tenant_id = p_tenant and s.brand_id = p_brand),
    'freeDeliveryThresholdMinor', (select s.free_delivery_threshold_minor
                  from public.storefront_checkout_settings s
                  where s.tenant_id = p_tenant and s.brand_id = p_brand),
    'zones', coalesce((
      select jsonb_agg(jsonb_build_object('code', z.code, 'name', z.name, 'feeMinor', z.fee_minor)
                       order by z.position, z.name)
      from public.storefront_delivery_zones z
      where z.tenant_id = p_tenant and z.brand_id = p_brand and z.active
    ), '[]'::jsonb)
  ) || coalesce((
    select jsonb_build_object('cashOnDelivery', s.cod_enabled)
    from public.storefront_checkout_settings s
    where s.tenant_id = p_tenant and s.brand_id = p_brand
  ), '{}'::jsonb);
$function$;
