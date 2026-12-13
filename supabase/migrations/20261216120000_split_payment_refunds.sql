-- Returns on sales paid with more than one payment (split tenders).
--
-- Before: accept_return and return_eligibility read ONE arbitrary payment of the order, so the refund
-- ceiling was that payment's amount alone and a full return of a split sale was refused (RT409). The
-- refunds table also only knew cash / cash_on_delivery / electronic, so a refund against a card,
-- InstaPay or wallet payment could not be stored at all.
--
-- Now:
--   * the ceiling is everything captured on the order (never more than its total) minus every refund;
--   * a return owns one refund row PER payment it gives money back to. The amount is allocated to the
--     order's captured payments in the order they were taken (tender_sequence), each up to what is
--     left on it, so money goes back the way the customer paid;
--   * settlement attests the whole refund at once (all of the return's refund rows, or none);
--   * `refund` in the return detail stays the total (existing clients keep working) and `refunds`
--     lists the parts; eligibility gains `payments` with what is left on each one;
--   * the returns reports read one refund total per return, so a split refund is not counted twice.
--
-- Existing rows are untouched: a return with one refund row reads exactly as before.
-- CREATE OR REPLACE keeps each function's owner and grants.

alter table public.refunds drop constraint refunds_tenant_id_return_id_key;
alter table public.refunds add constraint refunds_tenant_return_payment_key
  unique (tenant_id, return_id, payment_id);
alter table public.refunds drop constraint refunds_method_check;
alter table public.refunds add constraint refunds_method_check
  check (method in ('cash', 'cash_on_delivery', 'electronic', 'card', 'instapay', 'wallet'));

-- What is still refundable on each captured payment of an order, in the order they were taken.
create function returns_private.refundable_payments(p_tenant uuid, p_order uuid)
returns table(payment_id uuid, method text, currency text, paid_minor bigint, refundable_minor bigint, pay_order bigint)
language sql stable security definer set search_path = '' as $function$
  select p.id, p.method, p.currency, p.amount_minor,
    greatest(0, p.amount_minor - coalesce((select sum(f.amount_minor) from public.refunds f
      where f.tenant_id = p_tenant and f.payment_id = p.id), 0))::bigint,
    row_number() over (order by p.tender_sequence, p.created_at, p.id)
  from public.payments p
  where p.tenant_id = p_tenant and p.order_id = p_order and p.status = 'captured';
$function$;
revoke all on function returns_private.refundable_payments(uuid, uuid) from public;
grant create on schema returns_private to returns_writer;
alter function returns_private.refundable_payments(uuid, uuid) owner to returns_writer;
revoke create on schema returns_private from returns_writer;

CREATE OR REPLACE FUNCTION returns_private.return_eligibility(p_tenant uuid, p_order uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare o public.orders; s public.return_settings; reason text; ceiling bigint; captured bigint; has_payment boolean;
begin
 select * into o from public.orders where tenant_id=p_tenant and id=p_order;
 if not found then raise exception using errcode='RT404',message='order not found'; end if;
 select * into s from public.return_settings where tenant_id=p_tenant;
 select coalesce(sum(amount_minor),0),count(*)>0 into captured,has_payment from public.payments
 where tenant_id=p_tenant and order_id=p_order and status='captured';
 reason:=case when s.enabled is distinct from true then 'RETURNS_DISABLED'
 when o.status<>'placed' then 'ORDER_NOT_RETURNABLE'
 when not has_payment then 'PAYMENT_NOT_CAPTURED'
 when s.window_days is not null and now()>coalesce((select max(f.fulfilled_at) from public.fulfillments f where f.tenant_id=p_tenant and f.order_id=o.id),o.placed_at)+make_interval(days=>s.window_days) then 'RETURN_WINDOW_EXPIRED' else null end;
 if reason is null and not exists(
  select 1 from public.order_lines l where l.tenant_id=p_tenant and l.order_id=p_order
  and least(l.quantity,coalesce((select sum(fl.quantity) from public.fulfillment_lines fl where fl.tenant_id=p_tenant and fl.order_line_id=l.id),0))>
  coalesce((select sum(rl.quantity) from public.return_lines rl where rl.tenant_id=p_tenant and rl.order_line_id=l.id),0)
 ) then reason:='RETURN_QUANTITY_EXCEEDED'; end if;
 ceiling:=greatest(0,least(captured,o.total_minor)-coalesce((select sum(amount_minor) from public.refunds where tenant_id=p_tenant and order_id=p_order),0));
 return jsonb_build_object('orderId',o.id,'currency',o.currency,'eligible',reason is null,'reason',reason,
 'maxRefundableMinor',case when reason is null then ceiling else 0 end,
 'payments',coalesce((select jsonb_agg(jsonb_build_object('paymentId',rp.payment_id,'method',rp.method,'paidMinor',rp.paid_minor,
 'refundableMinor',rp.refundable_minor) order by rp.pay_order) from returns_private.refundable_payments(p_tenant,p_order) rp),'[]'),
 'policy',jsonb_build_object('windowDays',s.window_days,'allowedReasons',s.allowed_reasons,'manualRefundsEnabled',coalesce(s.manual_refunds_enabled,false),'maxManualRefundMinor',s.max_manual_refund_minor),
 'lines',(select jsonb_agg(jsonb_build_object('orderLineId',l.id,'lineNumber',l.line_number,'variantId',l.variant_id,
 'purchasedQuantity',l.quantity,'fulfilledQuantity',coalesce((select sum(fl.quantity) from public.fulfillment_lines fl where fl.tenant_id=p_tenant and fl.order_line_id=l.id),0),
 'returnedQuantity',coalesce((select sum(rl.quantity) from public.return_lines rl where rl.tenant_id=p_tenant and rl.order_line_id=l.id),0),
 'eligibleQuantity',case when reason is null then greatest(0,least(l.quantity,coalesce((select sum(fl.quantity) from public.fulfillment_lines fl where fl.tenant_id=p_tenant and fl.order_line_id=l.id),0))-coalesce((select sum(rl.quantity) from public.return_lines rl where rl.tenant_id=p_tenant and rl.order_line_id=l.id),0)) else 0 end,
 'unitPriceMinor',l.unit_price_minor) order by l.line_number) from public.order_lines l where l.tenant_id=p_tenant and l.order_id=p_order));
end $function$;

CREATE OR REPLACE FUNCTION returns_private.return_detail(p_tenant uuid, p_return uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select jsonb_build_object('id',r.id,'orderId',r.order_id,'channel',r.channel,'source',r.source,
 'actorMembershipId',r.actor_membership_id,'status',r.status,'currency',r.currency,'amountMinor',r.amount_minor,
 'inventoryLocationId',r.inventory_location_id,'inventoryOperationId',r.inventory_operation_id,
 'createdAt',to_char(r.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
 'lines',(select jsonb_agg(jsonb_build_object('orderLineId',l.order_line_id,'lineNumber',ol.line_number,
 'variantId',l.variant_id,'quantity',l.quantity,'reason',l.reason,'disposition',l.disposition,'amountMinor',l.amount_minor) order by ol.line_number)
 from public.return_lines l join public.order_lines ol on ol.tenant_id=l.tenant_id and ol.id=l.order_line_id where l.tenant_id=p_tenant and l.return_id=r.id),
 -- The refund as a whole: the total across every payment it goes back to.
 'refund',(select jsonb_build_object('id',(array_agg(f.id order by p.tender_sequence,p.created_at,p.id))[1],
 'paymentId',(array_agg(f.payment_id order by p.tender_sequence,p.created_at,p.id))[1],'returnId',r.id,
 'method',case when bool_or(f.method='electronic') then 'electronic' else (array_agg(f.method order by p.tender_sequence,p.created_at,p.id))[1] end,
 'status',case when bool_or(f.status='failed') then 'failed' when bool_or(f.status='pending') then 'pending' else 'succeeded' end,
 'amountMinor',sum(f.amount_minor),'currency',r.currency,'settlementReference',max(f.settlement_reference),
 'settledAt',to_char(max(f.settled_at) at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
 from public.refunds f join public.payments p on p.tenant_id=f.tenant_id and p.id=f.payment_id where f.tenant_id=p_tenant and f.return_id=r.id),
 -- The same refund, one entry per payment.
 'refunds',(select jsonb_agg(jsonb_build_object('id',f.id,'paymentId',f.payment_id,'returnId',f.return_id,'method',f.method,
 'status',f.status,'amountMinor',f.amount_minor,'currency',f.currency,'settlementReference',f.settlement_reference,
 'settledAt',to_char(f.settled_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) order by p.tender_sequence,p.created_at,p.id)
 from public.refunds f join public.payments p on p.tenant_id=f.tenant_id and p.id=f.payment_id where f.tenant_id=p_tenant and f.return_id=r.id))
 from public.returns r where r.tenant_id=p_tenant and r.id=p_return;
$function$;

CREATE OR REPLACE FUNCTION returns_private.accept_return(p_tenant uuid, p_order uuid, p_actor uuid, p_source text, p_key text, p_intent jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare o public.orders; s public.return_settings; old public.returns;
 l public.order_lines; item jsonb; amount bigint:=0; qty bigint; fulfilled bigint; returned bigint;
 rid uuid:=gen_random_uuid(); loc uuid; operation uuid; moves jsonb:='[]'; eligibility jsonb;
 mode text:=p_intent->>'refundMode'; reference text:=p_intent->>'settlementReference';
 alloc bigint; net_line bigint; base_unit bigint; rem bigint; line_refund bigint;
 part record; remaining bigint; share bigint;
begin
 if p_actor is null or p_key is null or length(btrim(p_key)) not between 1 and 200 or p_source not in ('admin-mobile','pos','management')
 or jsonb_typeof(p_intent->'lines') is distinct from 'array' or jsonb_array_length(p_intent->'lines') not between 1 and 100
 or mode is null or mode not in ('pending','manual_confirmed') then raise exception using errcode='RT400',message='invalid return'; end if;
 perform pg_advisory_xact_lock(hashtextextended('return_key:'||p_tenant::text||':'||lower(btrim(p_key)),0));
 select * into old from public.returns where tenant_id=p_tenant and normalized_key=lower(btrim(p_key));
 if found then
  if old.order_id<>p_order or old.intent is distinct from p_intent then raise exception using errcode='ID409',message='changed return intent'; end if;
  return returns_private.return_detail(p_tenant,old.id);
 end if;
 perform commerce_locks.acquire_order_execution_lock(p_tenant,p_order);
 select * into o from public.orders where tenant_id=p_tenant and id=p_order;
 if not found then raise exception using errcode='RT404',message='order not found'; end if;
 select * into s from public.return_settings where tenant_id=p_tenant;
 eligibility:=returns_private.return_eligibility(p_tenant,p_order);
 if eligibility->>'reason' is not null then raise exception using errcode='RT422',message=eligibility->>'reason'; end if;
 if exists(select 1 from returns_private.refundable_payments(p_tenant,p_order) rp where rp.currency<>o.currency) then raise exception using errcode='RT409',message='payment currency mismatch'; end if;
 if (select count(distinct x->>'orderLineId') from jsonb_array_elements(p_intent->'lines') x)<>jsonb_array_length(p_intent->'lines') then raise exception using errcode='RT400',message='duplicate lines'; end if;
 loc:=(p_intent->>'inventoryLocationId')::uuid;
 if exists(select 1 from jsonb_array_elements(p_intent->'lines') x where x->>'disposition'='restock') then
  if loc is null then raise exception using errcode='RT400',message='restock location required'; end if;
  perform commerce_locks.acquire_inventory_location_lifecycle_lock(p_tenant,loc);
  if not exists(select 1 from public.inventory_locations where tenant_id=p_tenant and id=loc and status='active' and is_sellable) then raise exception using errcode='RTLOC',message='restock location unavailable'; end if;
 elsif loc is not null then raise exception using errcode='RT400',message='non-restock has no stock location'; end if;
 for item in select value from jsonb_array_elements(p_intent->'lines') loop
  if item->>'quantity' is null or (item->>'quantity') !~ '^[1-9][0-9]*$' or item->>'reason' is null or length(btrim(item->>'reason')) not between 1 and 500 or item->>'disposition' is null or item->>'disposition' not in ('restock','non_restock') then raise exception using errcode='RT400',message='invalid line'; end if;
  qty:=(item->>'quantity')::bigint;
  select * into l from public.order_lines where tenant_id=p_tenant and order_id=p_order and id=(item->>'orderLineId')::uuid;
  if not found then raise exception using errcode='RTLIN',message='line does not belong to order'; end if;
  if s.allowed_reasons is not null and not (item->>'reason'=any(s.allowed_reasons)) then raise exception using errcode='RT422',message='RETURN_REASON_NOT_ALLOWED'; end if;
  select coalesce(sum(quantity),0) into fulfilled from public.fulfillment_lines where tenant_id=p_tenant and order_line_id=l.id;
  select coalesce(sum(quantity),0) into returned from public.return_lines where tenant_id=p_tenant and order_line_id=l.id;
  if qty>least(l.quantity,fulfilled)-returned then raise exception using errcode='RTQTY',message='return quantity exceeds eligibility'; end if;
  -- NET refundable basis: gross line minus immutable allocated discount, spread by largest remainder.
  select coalesce(sum(discount_minor),0) into alloc from public.order_line_adjustments where tenant_id=p_tenant and order_line_id=l.id;
  net_line:=l.line_total_minor-alloc;
  base_unit:=net_line/l.quantity; rem:=net_line%l.quantity;
  line_refund:=base_unit*qty+(least(returned+qty,rem)-least(returned,rem));
  amount:=amount+line_refund;
  if item->>'disposition'='restock' then moves:=moves||jsonb_build_array(jsonb_build_object('variant_id',l.variant_id,'inventory_location_id',loc,'quantity_delta',qty)); end if;
 end loop;
 if amount>(eligibility->>'maxRefundableMinor')::bigint then raise exception using errcode='RT409',message='refund ceiling exceeded'; end if;
 if mode='manual_confirmed' then
  if exists(select 1 from returns_private.refundable_payments(p_tenant,p_order) rp where rp.method='electronic') or not s.manual_refunds_enabled or (s.max_manual_refund_minor is not null and amount>s.max_manual_refund_minor) then raise exception using errcode='RT422',message='MANUAL_REFUND_NOT_ALLOWED'; end if;
  if reference is null or length(btrim(reference)) not between 1 and 200 then raise exception using errcode='RT400',message='settlement attestation required'; end if;
 elsif reference is not null then raise exception using errcode='RT400',message='pending is not settlement'; end if;
 if jsonb_array_length(moves)>0 then
  select jsonb_agg(x order by x->>'variant_id') into moves from jsonb_array_elements(moves) x;
  operation:=inventory_private.record_operation(p_tenant,'receipt',moves,p_actor,'return:'||rid::text,null,'Accepted merchandise return');
 end if;
 insert into public.returns(id,tenant_id,order_id,channel,source,actor_membership_id,currency,amount_minor,inventory_location_id,inventory_operation_id,normalized_key,intent,policy_snapshot)
 values(rid,p_tenant,p_order,o.channel,p_source,p_actor,o.currency,amount,loc,operation,lower(btrim(p_key)),p_intent,to_jsonb(s));
 for item in select value from jsonb_array_elements(p_intent->'lines') loop
  select * into l from public.order_lines where tenant_id=p_tenant and order_id=p_order and id=(item->>'orderLineId')::uuid;
  qty:=(item->>'quantity')::bigint;
  select coalesce(sum(quantity),0) into returned from public.return_lines where tenant_id=p_tenant and order_line_id=l.id;
  select coalesce(sum(discount_minor),0) into alloc from public.order_line_adjustments where tenant_id=p_tenant and order_line_id=l.id;
  net_line:=l.line_total_minor-alloc;
  base_unit:=net_line/l.quantity; rem:=net_line%l.quantity;
  line_refund:=base_unit*qty+(least(returned+qty,rem)-least(returned,rem));
  insert into public.return_lines(tenant_id,return_id,order_id,order_line_id,variant_id,quantity,reason,disposition,amount_minor)
  values(p_tenant,rid,p_order,l.id,l.variant_id,qty,item->>'reason',item->>'disposition',line_refund);
 end loop;
 -- Give the money back the way it was paid: each captured payment in turn, up to what is left on it.
 remaining:=amount;
 for part in select * from returns_private.refundable_payments(p_tenant,p_order) order by pay_order loop
  share:=least(remaining,part.refundable_minor);
  -- A return worth nothing (fully discounted) still records its one zero refund.
  if share>0 or (amount=0 and part.pay_order=1) then
   insert into public.refunds(tenant_id,order_id,return_id,payment_id,method,status,amount_minor,currency,settlement_reference,settled_by_membership_id,settled_at)
   values(p_tenant,p_order,rid,part.payment_id,part.method,case when mode='manual_confirmed' then 'succeeded' else 'pending' end,share,o.currency,reference,case when mode='manual_confirmed' then p_actor end,case when mode='manual_confirmed' then now() end);
  end if;
  remaining:=remaining-share;
 end loop;
 if remaining>0 then raise exception using errcode='RT409',message='refund ceiling exceeded'; end if;
 return returns_private.return_detail(p_tenant,rid);
end $function$;

CREATE OR REPLACE FUNCTION returns_private.settle_manual_refund(p_tenant uuid, p_return uuid, p_actor uuid, p_key text, p_reference text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r public.returns; s public.return_settings; whole jsonb;
begin
 if p_actor is null or p_key is null or length(btrim(p_key)) not between 1 and 200 or p_reference is null or length(btrim(p_reference)) not between 1 and 200 then raise exception using errcode='RT400',message='settlement attestation required'; end if;
 select * into r from public.returns where tenant_id=p_tenant and id=p_return;
 if not found then raise exception using errcode='RT404',message='return not found'; end if;
 perform commerce_locks.acquire_order_execution_lock(p_tenant,r.order_id);
 perform 1 from public.refunds where tenant_id=p_tenant and return_id=p_return order by id for update;
 if exists(select 1 from public.refunds where tenant_id=p_tenant and return_id=p_return and settlement_key=lower(btrim(p_key))) then
  if exists(select 1 from public.refunds where tenant_id=p_tenant and return_id=p_return and settlement_key=lower(btrim(p_key)) and settlement_reference<>p_reference) then raise exception using errcode='ID409',message='changed settlement intent'; end if;
  return returns_private.return_detail(p_tenant,p_return);
 end if;
 -- The refund is settled as a whole, across every payment it goes back to.
 whole:=returns_private.return_detail(p_tenant,p_return)->'refund';
 if whole->>'status'<>'pending' then raise exception using errcode='RT409',message='refund is not pending'; end if;
 select * into s from public.return_settings where tenant_id=p_tenant;
 if whole->>'method'='electronic' or s.manual_refunds_enabled is distinct from true or (s.max_manual_refund_minor is not null and (whole->>'amountMinor')::bigint>s.max_manual_refund_minor) then raise exception using errcode='RT422',message='MANUAL_REFUND_NOT_ALLOWED'; end if;
 update public.refunds set status='succeeded',settlement_key=lower(btrim(p_key)),settlement_reference=p_reference,
 settled_by_membership_id=p_actor,settled_at=now(),updated_at=now() where tenant_id=p_tenant and return_id=p_return and status='pending';
 return returns_private.return_detail(p_tenant,p_return);
end $function$;

CREATE OR REPLACE FUNCTION reporting_private.report_returns(p_tenant uuid, p_from date, p_to date, p_view text, p_limit integer, p_offset integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_tz text; v_from timestamptz; v_to timestamptz; v_items jsonb; v_more boolean; v_body jsonb;
begin
  if p_view not in ('summary', 'products', 'variants') then
    raise exception using errcode = '22023', message = 'invalid returns view';
  end if;
  if p_view <> 'summary' and (p_limit is null or p_limit not between 1 and 200 or p_offset is null or p_offset < 0) then
    raise exception using errcode = '22023', message = 'invalid page';
  end if;
  select tz, from_ts, to_ts into v_tz, v_from, v_to from reporting_private.resolve_period(p_tenant, p_from, p_to);

  if p_view = 'summary' then
    v_body := jsonb_build_object(
      'byCurrency', coalesce((
        select jsonb_agg(jsonb_build_object('currency', currency,
          'acceptedReturnedValueMinor', amt, 'returnCount', cnt,
          'succeededRefundMinor', succeeded, 'pendingRefundMinor', pending) order by currency)
        from (
          select r.currency,
            sum(r.amount_minor) amt, count(distinct r.id) cnt,
            coalesce(sum(rf.succeeded), 0) succeeded,
            coalesce(sum(rf.pending), 0) pending
          from public.returns r
          left join lateral (
            select sum(f.amount_minor) filter (where f.status = 'succeeded') succeeded,
              sum(f.amount_minor) filter (where f.status = 'pending') pending
            from public.refunds f where f.tenant_id = r.tenant_id and f.return_id = r.id) rf on true
          where r.tenant_id = p_tenant and r.created_at >= v_from and r.created_at < v_to
          group by r.currency) q), '[]'::jsonb),
      'byDisposition', coalesce((
        select jsonb_agg(jsonb_build_object('disposition', disposition, 'returnedQuantity', qty) order by disposition)
        from (select rl.disposition, sum(rl.quantity) qty
          from public.return_lines rl
          join public.returns r on r.tenant_id = rl.tenant_id and r.id = rl.return_id
          where rl.tenant_id = p_tenant and r.created_at >= v_from and r.created_at < v_to
          group by rl.disposition) d), '[]'::jsonb));
    return jsonb_build_object('period', reporting_private.period_json(v_tz, v_from, v_to), 'view', p_view, 'summary', v_body);
  end if;

  if p_view = 'variants' then
    with base as (
      select r.currency, rl.variant_id id, ol.sku_snapshot sku, ol.product_id, ol.product_name_snapshot name,
        sum(rl.quantity) qty, sum(rl.amount_minor) amt
      from public.return_lines rl
      join public.returns r on r.tenant_id = rl.tenant_id and r.id = rl.return_id
      join public.order_lines ol on ol.tenant_id = rl.tenant_id and ol.id = rl.order_line_id
      where rl.tenant_id = p_tenant and r.created_at >= v_from and r.created_at < v_to
      group by r.currency, rl.variant_id, ol.sku_snapshot, ol.product_id, ol.product_name_snapshot
      order by amt desc, rl.variant_id, r.currency
      limit p_limit + 1 offset p_offset)
    select coalesce(jsonb_agg(jsonb_build_object('variantId', id, 'sku', sku, 'productId', product_id,
      'productName', name, 'currency', currency, 'returnedQuantity', qty,
      'returnedValueMinor', amt)) filter (where rn <= p_limit), '[]'::jsonb), bool_or(rn > p_limit)
    into v_items, v_more
    from (select *, row_number() over (order by amt desc, id, currency) rn from base) x;
  else
    with base as (
      select r.currency, ol.product_id id, ol.product_name_snapshot name,
        sum(rl.quantity) qty, sum(rl.amount_minor) amt
      from public.return_lines rl
      join public.returns r on r.tenant_id = rl.tenant_id and r.id = rl.return_id
      join public.order_lines ol on ol.tenant_id = rl.tenant_id and ol.id = rl.order_line_id
      where rl.tenant_id = p_tenant and r.created_at >= v_from and r.created_at < v_to
      group by r.currency, ol.product_id, ol.product_name_snapshot
      order by amt desc, ol.product_id, r.currency
      limit p_limit + 1 offset p_offset)
    select coalesce(jsonb_agg(jsonb_build_object('productId', id, 'productName', name, 'currency', currency,
      'returnedQuantity', qty, 'returnedValueMinor', amt)) filter (where rn <= p_limit), '[]'::jsonb), bool_or(rn > p_limit)
    into v_items, v_more
    from (select *, row_number() over (order by amt desc, id, currency) rn from base) x;
  end if;

  return jsonb_build_object('period', reporting_private.period_json(v_tz, v_from, v_to), 'view', p_view, 'items', v_items,
    'pageInfo', jsonb_build_object('hasMore', coalesce(v_more, false),
      'nextOffset', case when coalesce(v_more, false) then p_offset + p_limit else null end));
end;
$function$;

CREATE OR REPLACE FUNCTION reporting_private.export_returns(p_tenant uuid, p_from date, p_to date, p_max_rows integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_tz text; v_from timestamptz; v_to timestamptz; v_rows jsonb; v_count bigint;
begin
  select tz, from_ts, to_ts into v_tz, v_from, v_to from reporting_private.resolve_period(p_tenant, p_from, p_to);
  with base as (
    select r.id return_id, r.order_id, r.created_at, ol.product_id, ol.product_name_snapshot name,
      rl.variant_id, ol.sku_snapshot sku, r.currency, rl.quantity, rl.amount_minor, rl.disposition,
      rf.id refund_id, rf.status refund_status, rf.amount_minor refund_amount, rf.settled_at, rl.id line_id
    from public.return_lines rl
    join public.returns r on r.tenant_id = rl.tenant_id and r.id = rl.return_id
    join public.order_lines ol on ol.tenant_id = rl.tenant_id and ol.id = rl.order_line_id
    left join lateral (
      select (array_agg(f.id order by p.tender_sequence, p.created_at, p.id))[1] id,
        case when bool_or(f.status = 'failed') then 'failed' when bool_or(f.status = 'pending') then 'pending'
          when count(*) > 0 then 'succeeded' end status,
        sum(f.amount_minor) amount_minor, max(f.settled_at) settled_at
      from public.refunds f
      join public.payments p on p.tenant_id = f.tenant_id and p.id = f.payment_id
      where f.tenant_id = r.tenant_id and f.return_id = r.id) rf on true
    where rl.tenant_id = p_tenant and r.created_at >= v_from and r.created_at < v_to
    order by r.created_at, r.id, rl.id
    limit p_max_rows + 1)
  select count(*), coalesce(jsonb_agg(jsonb_build_object(
      'returnId', return_id, 'orderId', order_id, 'returnCreatedAt', reporting_private.iso(created_at),
      'productId', product_id, 'productName', name, 'variantId', variant_id, 'sku', sku,
      'currency', currency, 'returnedQuantity', quantity, 'acceptedNetReturnAmountMinor', amount_minor,
      'disposition', disposition, 'refundId', refund_id, 'refundStatus', refund_status,
      'refundAmountMinor', refund_amount,
      'refundSettledAt', case when settled_at is null then null else reporting_private.iso(settled_at) end)
    order by created_at, return_id, line_id), '[]'::jsonb)
  into v_count, v_rows from base;

  perform reporting_private.export_assert_within_bound(v_count, p_max_rows);
  return jsonb_build_object('period', reporting_private.period_json(v_tz, v_from, v_to), 'rows', v_rows);
end;
$function$;
