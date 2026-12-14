-- Online orders: staff confirm an order with the customer before anything is prepared or shipped.
--
-- orders.confirmed_at / confirmed_by_membership_id record that step for ONLINE orders. It is write-once and
-- happens under the shared order-execution lock, so it is serialized with cancellation and fulfilment. The API
-- refuses to ship an unconfirmed order (ORDER_NOT_CONFIRMED) and the shopper's tracking gains a "placed" stage
-- before "confirmed". Cancelling an unconfirmed order works as before.
--
-- SQLSTATEs (same family as 20261126130000): CD404 order not found, CD409 cancelled, CD424 not an online order.

alter table public.orders
  add column confirmed_at timestamptz,
  add column confirmed_by_membership_id uuid,
  add constraint orders_confirmed_by_fk foreign key (tenant_id, confirmed_by_membership_id)
    references public.memberships (tenant_id, id) on delete restrict,
  add constraint orders_confirmation_online_only check (confirmed_at is null or channel = 'online');
comment on column public.orders.confirmed_at is
  'When staff confirmed an ONLINE order with the customer; null while it still awaits confirmation.';

-- Orders that already shipped something were handled before this step existed: count them as confirmed.
do $block$
begin
  perform pg_catalog.set_config('orders_private.allow_order_write', 'on', true);
  update public.orders o
    set confirmed_at = f.first_at
    from (select tenant_id, order_id, min(fulfilled_at) as first_at
          from public.fulfillments group by tenant_id, order_id) f
    where o.tenant_id = f.tenant_id and o.id = f.order_id and o.channel = 'online';
  perform pg_catalog.set_config('orders_private.allow_order_write', 'off', true);
end;
$block$;

create function orders_private.confirm_online_order(p_tenant_id uuid, p_order_id uuid, p_confirmed_by_membership_id uuid)
returns text language plpgsql security definer set search_path = '' as $function$
declare o public.orders;
begin
  if p_tenant_id is null or p_order_id is null or p_confirmed_by_membership_id is null then
    raise exception using errcode = '22004', message = 'tenant, order and actor are required';
  end if;
  perform commerce_locks.acquire_order_execution_lock(p_tenant_id, p_order_id);
  select * into o from public.orders where tenant_id = p_tenant_id and id = p_order_id for update;
  if not found then raise exception using errcode = 'CD404', message = 'order not found'; end if;
  if o.channel <> 'online' then
    raise exception using errcode = 'CD424', message = 'only online orders are confirmed';
  end if;
  if o.status = 'cancelled' then
    raise exception using errcode = 'CD409', message = 'order is cancelled';
  end if;
  if o.confirmed_at is not null then return 'already_confirmed'; end if;
  perform pg_catalog.set_config('orders_private.allow_order_write', 'on', true);
  update public.orders
    set confirmed_at = pg_catalog.now(),
        confirmed_by_membership_id = p_confirmed_by_membership_id,
        updated_at = pg_catalog.now()
    where tenant_id = p_tenant_id and id = p_order_id;
  perform pg_catalog.set_config('orders_private.allow_order_write', 'off', true);
  return 'confirmed';
end;
$function$;

grant create on schema orders_private to orders_writer;
alter function orders_private.confirm_online_order(uuid, uuid, uuid) owner to orders_writer;
revoke create on schema orders_private from orders_writer;
revoke all on function orders_private.confirm_online_order(uuid, uuid, uuid) from public;
do $block$
begin
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'anon') then
    execute 'revoke all on function orders_private.confirm_online_order(uuid, uuid, uuid) from anon';
  end if;
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'authenticated') then
    execute 'revoke all on function orders_private.confirm_online_order(uuid, uuid, uuid) from authenticated';
  end if;
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
    execute 'grant execute on function orders_private.confirm_online_order(uuid, uuid, uuid) to service_role';
  end if;
end;
$block$;

-- Shopper tracking: same function as 20261119200000 plus confirmedAt.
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
        pg_catalog.to_char((o.placed_at + pg_catalog.make_interval(days => s.window_days)) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') end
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
