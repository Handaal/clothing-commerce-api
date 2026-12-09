-- Item profitability report: for every non-archived item (variant) of a non-archived product, its
-- current active selling price, unit cost, the difference (profit per unit) and the margin
-- (profit / selling price, in basis points). One row per variant and active price currency; cost and the
-- derived columns are null when no unit cost is recorded. Current catalogue state — no period.
--
-- Same boundary as the other reports: SECURITY DEFINER owned by reporting_reader, EXECUTE for
-- service_role only, tenant derived from the authorization proof server-side.

-- reporting_reader is nobypassrls: RLS-protected variant_prices needs a SELECT grant AND a read policy.
grant select on public.variant_prices to reporting_reader;
create policy reporting_reader_read on public.variant_prices for select to reporting_reader using (true);

create function reporting_private.report_profitability(p_tenant uuid, p_limit integer, p_offset integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $f$
declare v_items jsonb; v_more boolean;
begin
  if p_limit is null or p_limit not between 1 and 200 or p_offset is null or p_offset < 0 then
    raise exception using errcode = '22023', message = 'invalid page';
  end if;
  if not exists (select 1 from public.tenants where id = p_tenant) then
    raise exception using errcode = 'RP404', message = 'tenant not found';
  end if;

  with base as (
    select p.id product_id, p.name product_name, v.id variant_id, v.sku, v.display_name variant_name,
      vp.currency, vp.amount_minor price_minor, v.unit_cost_minor cost_minor
    from public.product_variants v
    join public.products p on p.tenant_id = v.tenant_id and p.id = v.product_id
    join public.variant_prices vp
      on vp.tenant_id = v.tenant_id and vp.variant_id = v.id and vp.status = 'active'
    where v.tenant_id = p_tenant and v.status <> 'archived' and p.status <> 'archived'
  ), ranked as (
    select *, row_number() over (order by product_name, sku, currency, variant_id) rn from base
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'productId', product_id, 'productName', product_name, 'variantId', variant_id, 'sku', sku,
      'variantName', variant_name, 'currency', currency,
      'sellingPriceMinor', price_minor,
      'unitCostMinor', cost_minor,
      'profitMinor', case when cost_minor is null then null else price_minor - cost_minor end,
      'marginBasisPoints', case when cost_minor is null or price_minor <= 0 then null
        else pg_catalog.round(((price_minor - cost_minor) * 10000)::numeric / price_minor)::bigint end
    ) order by rn) filter (where rn > p_offset and rn <= p_offset + p_limit), '[]'::jsonb),
    coalesce(bool_or(rn > p_offset + p_limit), false)
  into v_items, v_more
  from ranked;

  return jsonb_build_object('items', v_items,
    'pageInfo', jsonb_build_object('hasMore', v_more,
      'nextOffset', case when v_more then p_offset + p_limit else null end));
end;
$f$;

grant create on schema reporting_private to reporting_reader;
alter function reporting_private.report_profitability(uuid, integer, integer) owner to reporting_reader;
revoke create on schema reporting_private from reporting_reader;

revoke all on function reporting_private.report_profitability(uuid, integer, integer)
  from public, anon, authenticated, service_role;
do $block$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function reporting_private.report_profitability(uuid, integer, integer) to service_role;
  end if;
end;
$block$;
