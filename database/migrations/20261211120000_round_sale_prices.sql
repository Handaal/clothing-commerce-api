-- Round percentage sale prices down to whole pounds (2026-12-09, owner request).
--
-- A 34% sale on EGP 349.00 used to price the item at EGP 230.34. The sale price is now rounded DOWN to
-- the whole pound (EGP 230.00), so the shopper always saves at least the advertised percentage, and the
-- website, POS and checkout keep showing one consistent price (they all read this function).
-- Fixed-amount sales are unchanged. An item under one pound keeps its exact sale price (rounding would
-- make it free).
-- Append-only: CREATE OR REPLACE keeps the function's owner and grants.

create or replace function catalog_private.effective_unit_price(
  p_tenant uuid, p_product uuid, p_currency text, p_list_price bigint
) returns bigint language sql stable security definer set search_path = '' as $function$
  select least(p_list_price, coalesce((
    select min(x.price) from (
      select case
        when s.benefit_type = 'percentage' then (
          select case when rounded > 0 then rounded else exact end
          from (select exact, (floor(exact::numeric / 100) * 100)::bigint as rounded
                from (select p_list_price
                        - floor(p_list_price::numeric * s.benefit_percent_bp::numeric / 10000)::bigint
                        as exact) e) r)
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
