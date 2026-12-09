-- Channel-specific order numbers: online orders are O-1, O-2, ... and POS orders P-1, P-2, ...
--
-- Each (tenant, channel) gets its own transactional counter, locked and incremented inside
-- create_order exactly like the previous per-tenant counter (a rolled-back create rolls back the
-- increment; numbers are operational, not gapless, never fiscal invoice numbers). Orders created before
-- this migration keep their plain numbers (receipts and tracking links already issued stay valid); the
-- prefixed numbers can never collide with them. public.order_number_sequences is retained, unused.
--
-- Storefront tracking also accepts the bare digits of an online number ("123" finds "O-123").

create table public.order_channel_number_sequences (
  tenant_id uuid not null,
  channel text not null,
  next_value bigint not null default 0,
  updated_at timestamptz not null default now(),
  constraint order_channel_number_sequences_pkey primary key (tenant_id, channel),
  constraint order_channel_number_sequences_tenant_fk
    foreign key (tenant_id) references public.tenants (id) on delete restrict,
  constraint order_channel_number_sequences_channel_check check (channel in ('pos', 'online')),
  constraint order_channel_number_sequences_next_value_nonnegative check (next_value >= 0)
);

comment on table public.order_channel_number_sequences is
  'Per-tenant, per-channel transactional order-number counter (online O-n, POS P-n). Not gapless; never a fiscal invoice number.';

-- Writer-internal, same stance as order_number_sequences: owned by orders_writer, RLS on with no
-- policies, no access for public/anon/authenticated/service_role.
alter table public.order_channel_number_sequences enable row level security;
grant create on schema public to orders_writer;
alter table public.order_channel_number_sequences owner to orders_writer;
revoke create on schema public from orders_writer;

do $block$
begin
  execute 'revoke all privileges on table public.order_channel_number_sequences from public';
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'anon') then
    execute 'revoke all privileges on table public.order_channel_number_sequences from anon';
  end if;
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'authenticated') then
    execute 'revoke all privileges on table public.order_channel_number_sequences from authenticated';
  end if;
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
    execute 'revoke all privileges on table public.order_channel_number_sequences from service_role';
  end if;
end;
$block$;

-- create_order: unchanged except the numbering block. CREATE OR REPLACE keeps its owner (orders_writer)
-- and grants.
CREATE OR REPLACE FUNCTION orders_private.create_order(p_tenant_id uuid, p_channel text, p_currency text, p_brand_id uuid, p_branch_id uuid, p_register_id uuid, p_actor_membership_id uuid, p_idempotency_key text, p_placed_at timestamp with time zone, p_notes text, p_lines jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  bigint_max constant numeric := 9223372036854775807;
  v_norm text := lower(btrim(p_idempotency_key));
  v_fingerprint text;
  v_existing_id uuid;
  v_existing_fingerprint text;
  v_order_id uuid;
  v_order_number text;
  v_next bigint;
  v_element jsonb;
  v_quantity bigint;
  v_unit_price bigint;
  v_line_total numeric;
  v_total numeric := 0;
  v_line_number integer;
begin
  if p_tenant_id is null or p_brand_id is null then
    raise exception using errcode = '22004', message = 'tenant and brand are required';
  end if;
  if p_channel not in ('pos', 'online') then
    raise exception using errcode = '22023', message = 'channel must be pos or online';
  end if;
  if p_currency is null or p_currency !~ '^[A-Z]{3}$' then
    raise exception using errcode = '22023', message = 'currency must be an uppercase ISO 4217 code';
  end if;
  if p_channel = 'pos' and (p_branch_id is null or p_register_id is null) then
    raise exception using errcode = '22023', message = 'pos orders require a branch and a register';
  end if;
  if p_channel = 'online' and (p_branch_id is not null or p_register_id is not null) then
    raise exception using errcode = '22023', message = 'online orders must not carry a branch or register';
  end if;
  if pg_catalog.jsonb_typeof(p_lines) is distinct from 'array'
    or pg_catalog.jsonb_array_length(p_lines) = 0 then
    raise exception using errcode = '22023', message = 'an order must contain at least one line';
  end if;
  if p_idempotency_key is not null and v_norm = '' then
    raise exception using errcode = '22023', message = 'idempotency_key must not be blank';
  end if;

  for v_element in
    select ordered.value
    from pg_catalog.jsonb_array_elements(p_lines) with ordinality as ordered(value, ord)
    order by ordered.ord
  loop
    if (v_element ->> 'variant_id') is null
      or (v_element ->> 'product_id') is null
      or (v_element ->> 'quantity') is null
      or (v_element ->> 'unit_price_minor') is null
      or (v_element ->> 'product_name') is null
      or (v_element ->> 'sku') is null then
      raise exception using errcode = '22023', message = 'each line requires variant, product, quantity, price, name, and sku';
    end if;
    v_quantity := (v_element ->> 'quantity')::bigint;
    v_unit_price := (v_element ->> 'unit_price_minor')::bigint;
    if v_quantity <= 0 then
      raise exception using errcode = '22023', message = 'line quantity must be positive';
    end if;
    if v_unit_price < 0 then
      raise exception using errcode = '22023', message = 'line unit price must be non-negative';
    end if;
    v_line_total := v_quantity::numeric * v_unit_price::numeric;
    if v_line_total > bigint_max then
      raise exception using errcode = '22003', message = 'line total exceeds the supported range';
    end if;
    v_total := v_total + v_line_total;
    if v_total > bigint_max then
      raise exception using errcode = '22003', message = 'order total exceeds the supported range';
    end if;
  end loop;

  v_fingerprint := orders_private.order_intent_fingerprint(
    p_tenant_id, p_channel, p_currency, p_register_id, p_lines
  );

  if p_idempotency_key is not null then
    select o.id, o.payload_fingerprint
    into v_existing_id, v_existing_fingerprint
    from public.orders as o
    where o.tenant_id = p_tenant_id
      and o.normalized_idempotency_key = v_norm;
    if v_existing_id is not null then
      if v_existing_fingerprint is distinct from v_fingerprint then
        raise exception using errcode = 'ID409', message = 'idempotency key reused with a different order intent';
      end if;
      return v_existing_id;
    end if;
  end if;

  begin
    loop
      perform 1 from public.order_channel_number_sequences
        where tenant_id = p_tenant_id and channel = p_channel for update;
      exit when found;
      begin
        insert into public.order_channel_number_sequences (tenant_id, channel, next_value)
          values (p_tenant_id, p_channel, 0);
        exit;
      exception
        when unique_violation then
          null;
      end;
    end loop;

    update public.order_channel_number_sequences
      set next_value = next_value + 1, updated_at = pg_catalog.now()
      where tenant_id = p_tenant_id and channel = p_channel
      returning next_value into v_next;

    -- Channel-prefixed number: online O-1, O-2, ...; POS P-1, P-2, ...
    v_order_number := case p_channel when 'online' then 'O-' else 'P-' end || v_next::text;

    insert into public.orders (
      tenant_id, brand_id, branch_id, register_id, order_number, channel, status, currency,
      total_minor, gross_subtotal_minor, actor_membership_id, idempotency_key, payload_fingerprint,
      notes, placed_at
    )
    values (
      p_tenant_id, p_brand_id, p_branch_id, p_register_id, v_order_number, p_channel, 'placed',
      p_currency, v_total::bigint, v_total::bigint, p_actor_membership_id, p_idempotency_key,
      case when p_idempotency_key is null then null else v_fingerprint end,
      p_notes, coalesce(p_placed_at, pg_catalog.now())
    )
    returning id into v_order_id;

    v_line_number := 0;
    for v_element in
      select ordered.value
      from pg_catalog.jsonb_array_elements(p_lines) with ordinality as ordered(value, ord)
      order by ordered.ord
    loop
      v_line_number := v_line_number + 1;
      v_quantity := (v_element ->> 'quantity')::bigint;
      v_unit_price := (v_element ->> 'unit_price_minor')::bigint;
      insert into public.order_lines (
        tenant_id, order_id, brand_id, product_id, variant_id, line_number, quantity,
        unit_price_minor, line_total_minor, product_name_snapshot, variant_name_snapshot,
        sku_snapshot, option_summary_snapshot
      )
      values (
        p_tenant_id, v_order_id, p_brand_id, (v_element ->> 'product_id')::uuid,
        (v_element ->> 'variant_id')::uuid, v_line_number, v_quantity, v_unit_price,
        (v_quantity::numeric * v_unit_price::numeric)::bigint,
        v_element ->> 'product_name', v_element ->> 'variant_name',
        v_element ->> 'sku', v_element ->> 'option_summary'
      );
    end loop;
  exception
    when unique_violation then
      if p_idempotency_key is null then
        raise;
      end if;
      select o.id, o.payload_fingerprint
      into v_existing_id, v_existing_fingerprint
      from public.orders as o
      where o.tenant_id = p_tenant_id
        and o.normalized_idempotency_key = v_norm;
      if v_existing_id is null then
        raise;
      end if;
      if v_existing_fingerprint is distinct from v_fingerprint then
        raise exception using errcode = 'ID409', message = 'idempotency key reused with a different order intent';
      end if;
      return v_existing_id;
  end;

  return v_order_id;
end;
$function$;

-- Storefront order matching: also accept the bare digits of an online O-number.
CREATE OR REPLACE FUNCTION online_private.match_storefront_order(p_tenant uuid, p_brand uuid, p_reference text, p_phone text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_number text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_reference, '')));
  v_phone text := pg_catalog.regexp_replace(coalesce(p_phone, ''), '[^+0-9]', '', 'g');
  v_order uuid;
begin
  -- Customers often type the number with a leading "#".
  v_number := pg_catalog.ltrim(v_number, '#');
  if pg_catalog.length(v_number) not between 1 and 40 then
    return null;
  end if;
  if (
    select pg_catalog.count(*) from public.storefront_lookup_failures f
    where f.tenant_id = p_tenant and f.normalized_order_number = v_number
      and f.created_at > pg_catalog.now() - interval '15 minutes'
  ) >= 8 then
    raise exception using errcode = 'TR429', message = 'too many attempts';
  end if;

  select o.id into v_order
  from public.orders o
  join public.tenants t on t.id = o.tenant_id and t.status = 'active'
  where o.tenant_id = p_tenant
    and o.channel = 'online'
    and (
      o.normalized_order_number = v_number
      -- Shoppers often type just the digits of an "O-123" number.
      or (v_number ~ '^[0-9]+$' and o.normalized_order_number = 'o-' || v_number)
    )
    and (p_brand is null or o.brand_id = p_brand)
    and pg_catalog.length(v_phone) >= 8
    and v_phone in (
      pg_catalog.regexp_replace(coalesce(o.customer_snapshot ->> 'phone', ''), '[^+0-9]', '', 'g'),
      pg_catalog.regexp_replace(coalesce(o.delivery_snapshot ->> 'phone', ''), '[^+0-9]', '', 'g')
    );

  if v_order is null and exists (select 1 from public.tenants where id = p_tenant) then
    insert into public.storefront_lookup_failures (tenant_id, normalized_order_number)
    values (p_tenant, v_number);
  end if;
  return v_order;
end;
$function$;
