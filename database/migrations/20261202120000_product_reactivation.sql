-- Product reactivation: archiving a product is no longer terminal.
--
-- The POS Inventory screen lets a catalog author archive a product (it leaves the till, the website and
-- the stock totals, like a delete) and reactivate it later. Until now set_product_status refused any
-- archived -> active/draft move (CT030). This replaces the function in place with that one guard
-- removed; everything else is unchanged:
--   * archiving still force-unpublishes atomically and records archived_at / archive_reason;
--   * reactivating clears archived_at / archive_reason and keeps storefront_status as it is, which is
--     always 'unpublished' after an archive, so a reactivated product is back on the till but stays off
--     the website until someone publishes it again;
--   * the same idempotency ledger, fingerprint and CT001/CT032 errors apply.
-- `create or replace` keeps the function's owner and grants. CT030 stays mapped in the API
-- (INVALID_LIFECYCLE_TRANSITION) for older rows in the idempotency ledger and other callers.

create or replace function catalog_private.set_product_status(
  p_tenant_id uuid,
  p_product_id uuid,
  p_target_status text,
  p_archive_reason text,
  p_idempotency_key text
)
returns table (product_id uuid, status text, storefront_status text)
language plpgsql
security invoker
set search_path = ''
as $function$
#variable_conflict use_column
declare
  v_fingerprint text;
  v_replay jsonb;
  v_current text;
  v_storefront text;
  v_next_storefront text;
  v_next_published_at timestamptz;
begin
  if p_target_status not in ('active', 'draft', 'archived') then
    raise exception using errcode = '22023', message = 'invalid target status';
  end if;

  v_fingerprint := pg_catalog.md5(
    p_tenant_id::text || E'\n' || 'set_product_status' || E'\n' || p_product_id::text || E'\n'
    || p_target_status || E'\n' || coalesce(btrim(p_archive_reason), '')
  );

  v_replay := catalog_private.claim_write(p_tenant_id, p_idempotency_key, 'set_product_status', v_fingerprint);
  if v_replay is not null then
    return query select
      (v_replay ->> 'product_id')::uuid, v_replay ->> 'status', v_replay ->> 'storefront_status';
    return;
  end if;

  select status, storefront_status into v_current, v_storefront
  from public.products
  where tenant_id = p_tenant_id and id = p_product_id
  for update;

  if not found then
    raise exception using errcode = 'CT001', message = 'product not found';
  end if;

  if p_target_status = 'draft' and v_current = 'active' and v_storefront = 'published' then
    raise exception using errcode = 'CT032', message = 'unpublish the product before deactivating it';
  end if;

  if p_target_status = 'archived' then
    -- Archiving force-unpublishes in the same transaction so a cancelled product never stays public.
    v_next_storefront := 'unpublished';
    v_next_published_at := null;
    update public.products
    set status = 'archived',
        archived_at = pg_catalog.now(),
        archive_reason = case when p_archive_reason is null or btrim(p_archive_reason) = '' then null else btrim(p_archive_reason) end,
        storefront_status = v_next_storefront,
        storefront_published_at = v_next_published_at,
        updated_at = pg_catalog.now()
    where tenant_id = p_tenant_id and id = p_product_id;
  else
    -- Includes reactivation (archived -> active/draft): storefront_status is left as-is ('unpublished').
    update public.products
    set status = p_target_status,
        archived_at = null,
        archive_reason = null,
        updated_at = pg_catalog.now()
    where tenant_id = p_tenant_id and id = p_product_id;
    v_next_storefront := v_storefront;
  end if;

  perform catalog_private.complete_write(
    p_tenant_id, p_idempotency_key,
    pg_catalog.jsonb_build_object('product_id', p_product_id, 'status', p_target_status, 'storefront_status', v_next_storefront)
  );
  return query select p_product_id, p_target_status, v_next_storefront;
end;
$function$;
