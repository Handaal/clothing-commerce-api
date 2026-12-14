-- Customer balances: payment method on paydowns, payment reminders, and ONE customer per phone.
--
-- 1. customer_payments.method — how a later installment payment was paid (cash/card/instapay/wallet).
--    Nullable: rows recorded before this migration, and paydowns synced from an offline till (whose
--    signed command has no method field), honestly read "not recorded" instead of a guessed "cash".
-- 2. customer_reminders — "this customer promised to pay by <date>" reminders, mirroring
--    supplier_reminders (isDue / isOverdue in tenant-local days). customer_dues now carries the next
--    promised date, an overdue flag and the last payment time so every channel can surface overdue
--    balances. Pending reminders close automatically when a payment clears the whole balance.
-- 3. One customer per phone. Online checkout inserted a NEW customer row for every order and offline
--    tills deliberately created a second row when the phone already existed, so a returning customer
--    showed up many times. Now:
--      * customers.merged_into_customer_id marks a row as an alias of the real (surviving) customer.
--        Alias rows are kept, not deleted, because immutable ledgers (offline ingestions, promotion
--        redemptions) and offline tills may still reference their ids.
--      * Existing same-phone groups are merged here: the survivor is the identity-linked row, else the
--        oldest; orders, addresses, installment debts and payments move to it; it takes the latest name
--        and the latest e-mail when it has none. Groups holding two different verified identities are
--        left alone.
--      * A BEFORE INSERT trigger on customers turns any new row whose phone already belongs to an active
--        customer into an alias of that customer (covers checkout, offline tills and the POS helper).
--      * BEFORE INSERT/UPDATE triggers on orders, customer_addresses, customer_sale_debts,
--        customer_payments and customer_reminders rewrite an alias id to its survivor, so an offline
--        sale or paydown that names an alias still lands on the real customer.
--      * A partial unique index guarantees at most one ACTIVE customer per tenant + phone.

-- ---------------------------------------------------------------------------------------------------
-- 1. Payment method on customer paydowns
-- ---------------------------------------------------------------------------------------------------
alter table public.customer_payments add column method text
  check (method is null or method in ('cash', 'card', 'instapay', 'wallet'));

-- ---------------------------------------------------------------------------------------------------
-- 3a. Alias column (needed by the functions below)
-- ---------------------------------------------------------------------------------------------------
alter table public.customers add column merged_into_customer_id uuid;
alter table public.customers add constraint customers_merged_into_fk
  foreign key (tenant_id, merged_into_customer_id) references public.customers(tenant_id, id)
  on delete restrict;
alter table public.customers add constraint customers_not_merged_into_self
  check (merged_into_customer_id is null or merged_into_customer_id <> id);
create index customers_merged_into on public.customers(tenant_id, merged_into_customer_id)
  where merged_into_customer_id is not null;

grant create on schema public, customers_ar_private to customers_ar_writer;

-- The surviving customer for an id (the id itself when it is not an alias). Aliases always point at an
-- active customer (the merge below and the insert trigger guarantee a single level).
create function customers_ar_private.canonical_customer(p_tenant uuid, p_customer uuid)
returns uuid language sql stable security definer set search_path = '' as $f$
  select coalesce((select c.merged_into_customer_id from public.customers c
    where c.tenant_id = p_tenant and c.id = p_customer), p_customer)
$f$;

-- ---------------------------------------------------------------------------------------------------
-- 2. Customer reminders
-- ---------------------------------------------------------------------------------------------------
create table public.customer_reminders (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  customer_id uuid not null,
  due_date date not null,
  amount_minor bigint check (amount_minor is null or (amount_minor > 0 and amount_minor <= 9007199254740991)),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  note text check (note is null or length(btrim(note)) between 1 and 500),
  lead_days integer not null default 0 check (lead_days between 0 and 365),
  status text not null default 'pending' check (status in ('pending', 'done')),
  last_reminded_at timestamptz,
  actor_membership_id uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, customer_id) references public.customers(tenant_id, id) on delete restrict,
  foreign key (tenant_id, actor_membership_id)
    references public.memberships(tenant_id, id) on delete restrict
);
create index customer_reminders_tenant_due
  on public.customer_reminders(tenant_id, status, due_date, id);
create index customer_reminders_by_customer
  on public.customer_reminders(tenant_id, customer_id);
alter table public.customer_reminders enable row level security;
revoke all on public.customer_reminders from public, anon, authenticated, service_role;
alter table public.customer_reminders owner to customers_ar_writer;

-- Outstanding for one customer, resolved through aliases (an alias id reports its survivor's balance).
create or replace function customers_ar_private.customer_outstanding(p_tenant uuid, p_customer uuid)
returns bigint language sql security definer set search_path = '' as $f$
  with c as (select customers_ar_private.canonical_customer(p_tenant, p_customer) id)
  select greatest(0,
    coalesce((select sum(total_minor - initial_paid_minor) from public.customer_sale_debts d, c
      where d.tenant_id = p_tenant and d.customer_id = c.id), 0)
    - coalesce((select sum(amount_minor) from public.customer_payments p, c
      where p.tenant_id = p_tenant and p.customer_id = c.id), 0)
  )::bigint
$f$;

create function customers_ar_private.reminder_json(p_reminder public.customer_reminders)
returns jsonb language sql stable security definer set search_path = '' as $f$
  select jsonb_build_object(
    'id', p_reminder.id, 'customerId', p_reminder.customer_id, 'customerName', c.name,
    'phone', c.phone, 'dueDate', p_reminder.due_date, 'amountMinor', p_reminder.amount_minor,
    'currency', p_reminder.currency, 'note', p_reminder.note, 'leadDays', p_reminder.lead_days,
    'status', p_reminder.status,
    'isDue', p_reminder.status = 'pending' and
      (now() at time zone t.default_timezone)::date >= p_reminder.due_date - p_reminder.lead_days,
    'isOverdue', p_reminder.status = 'pending' and
      (now() at time zone t.default_timezone)::date > p_reminder.due_date,
    'outstandingMinor', customers_ar_private.customer_outstanding(p_reminder.tenant_id, p_reminder.customer_id),
    'lastRemindedAt', p_reminder.last_reminded_at,
    'actorMembershipId', p_reminder.actor_membership_id,
    'createdAt', p_reminder.created_at, 'updatedAt', p_reminder.updated_at
  ) from public.customers c join public.tenants t on t.id = c.tenant_id
  where c.tenant_id = p_reminder.tenant_id and c.id = p_reminder.customer_id
$f$;

create function customers_ar_private.write_customer_reminder(
  p_tenant uuid, p_reminder uuid, p_actor uuid, p_key text, p_input jsonb, p_delete boolean
) returns jsonb language plpgsql security definer set search_path = '' as $f$
declare
  v_kind text := case when p_delete then 'reminder_delete' when p_reminder is null then 'reminder_create' else 'reminder_update' end;
  v_key text := lower(btrim(p_key));
  v_fingerprint text := md5(jsonb_build_object('reminderId', p_reminder, 'input', p_input, 'delete', p_delete)::text || E'\n' || p_actor::text);
  v_replay jsonb; v_row public.customer_reminders; v_currency text; v_response jsonb; v_customer uuid;
begin
  if p_tenant is null or p_actor is null or p_input is null or jsonb_typeof(p_input) <> 'object'
    or v_key is null or length(v_key) not between 1 and 200 then
    raise exception using errcode = 'CA422', message = 'Invalid customer reminder';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('customer-ar:' || p_tenant::text || ':' || v_kind || ':' || v_key, 0));
  v_replay := customers_ar_private.ar_command_replay(p_tenant, v_kind, v_key, v_fingerprint);
  if v_replay is not null then return v_replay; end if;
  if p_delete then
    select * into v_row from public.customer_reminders
      where tenant_id = p_tenant and id = p_reminder for update;
    if not found then raise exception using errcode = 'CR404', message = 'Customer reminder not found'; end if;
    delete from public.customer_reminders where tenant_id = p_tenant and id = p_reminder;
    v_response := jsonb_build_object('id', p_reminder);
  elsif p_reminder is null then
    v_customer := customers_ar_private.canonical_customer(p_tenant, (p_input ->> 'customerId')::uuid);
    perform 1 from public.customers where tenant_id = p_tenant and id = v_customer;
    if not found then raise exception using errcode = 'CA404', message = 'Customer not found'; end if;
    select default_currency into v_currency from public.tenants where id = p_tenant;
    insert into public.customer_reminders(
      tenant_id, customer_id, due_date, amount_minor, currency, note, lead_days, actor_membership_id
    ) values (
      p_tenant, v_customer, (p_input ->> 'dueDate')::date, (p_input ->> 'amountMinor')::bigint,
      v_currency, nullif(btrim(coalesce(p_input ->> 'note', '')), ''),
      coalesce((p_input ->> 'leadDays')::integer, 0), p_actor
    ) returning * into v_row;
    v_response := customers_ar_private.reminder_json(v_row);
  else
    select * into v_row from public.customer_reminders
      where tenant_id = p_tenant and id = p_reminder for update;
    if not found then raise exception using errcode = 'CR404', message = 'Customer reminder not found'; end if;
    update public.customer_reminders set
      due_date = case when p_input ? 'dueDate' then (p_input ->> 'dueDate')::date else due_date end,
      amount_minor = case when p_input ? 'amountMinor' then (p_input ->> 'amountMinor')::bigint else amount_minor end,
      note = case when p_input ? 'note' then nullif(btrim(coalesce(p_input ->> 'note', '')), '') else note end,
      lead_days = case when p_input ? 'leadDays' then (p_input ->> 'leadDays')::integer else lead_days end,
      status = case when p_input ? 'status' then p_input ->> 'status' else status end,
      last_reminded_at = case when p_input ? 'lastRemindedAt'
        then (p_input ->> 'lastRemindedAt')::timestamptz else last_reminded_at end,
      updated_at = clock_timestamp()
    where tenant_id = p_tenant and id = p_reminder returning * into v_row;
    v_response := customers_ar_private.reminder_json(v_row);
  end if;
  insert into public.customer_ar_commands(tenant_id, command_kind, normalized_key, payload_fingerprint, response)
  values (p_tenant, v_kind, v_key, v_fingerprint, v_response);
  return v_response;
end
$f$;

create function customers_ar_private.list_customer_reminders(
  p_tenant uuid, p_customer uuid, p_status text, p_due_only boolean
) returns jsonb language plpgsql security definer set search_path = '' as $f$
declare v_today date; v_customer uuid;
begin
  if p_status is not null and p_status not in ('pending', 'done') then
    raise exception using errcode = 'CA422', message = 'Invalid reminder status';
  end if;
  select (now() at time zone default_timezone)::date into v_today from public.tenants where id = p_tenant;
  if p_customer is not null then
    v_customer := customers_ar_private.canonical_customer(p_tenant, p_customer);
  end if;
  return (select coalesce(jsonb_agg(customers_ar_private.reminder_json(r)
    order by r.status asc, r.due_date asc, r.id), '[]'::jsonb)
    from public.customer_reminders r where r.tenant_id = p_tenant
      and (v_customer is null or r.customer_id = v_customer)
      and (p_status is null or r.status = p_status)
      and (not coalesce(p_due_only, false) or
        (r.status = 'pending' and v_today >= r.due_date - r.lead_days)));
end
$f$;

-- Paydown, now with an optional method, resolved through aliases, closing pending reminders once the
-- balance reaches zero. Same signature, so existing grants (service_role, offline_pos_writer) persist.
create or replace function customers_ar_private.record_customer_payment(
  p_tenant uuid, p_customer uuid, p_actor uuid, p_key text, p_input jsonb
) returns jsonb
language plpgsql security definer set search_path = '' as $f$
declare
  v_key text := lower(btrim(p_key));
  v_fingerprint text := md5(p_input::text || E'\n' || p_customer::text || E'\n' || p_actor::text);
  v_replay jsonb;
  v_customer uuid;
  v_amount bigint;
  v_outstanding bigint;
  v_currency text;
  v_paid_at timestamptz;
  v_notes text;
  v_method text;
  v_row public.customer_payments;
  v_response jsonb;
begin
  if p_tenant is null or p_customer is null or p_actor is null or p_input is null
    or jsonb_typeof(p_input) <> 'object' or v_key is null or length(v_key) not between 1 and 200
    or not (p_input ? 'amountMinor') then
    raise exception using errcode = 'CA422', message = 'Invalid customer payment';
  end if;
  perform pg_advisory_xact_lock(
    hashtextextended('customer-ar:' || p_tenant::text || ':payment:' || v_key, 0));
  v_replay := customers_ar_private.ar_command_replay(p_tenant, 'payment', v_key, v_fingerprint);
  if v_replay is not null then return v_replay; end if;

  if not exists (select 1 from public.customers where tenant_id = p_tenant and id = p_customer) then
    raise exception using errcode = 'CA404', message = 'Customer not found';
  end if;
  v_customer := customers_ar_private.canonical_customer(p_tenant, p_customer);
  v_amount := (p_input ->> 'amountMinor')::bigint;
  if v_amount is null or v_amount <= 0 or v_amount > 9007199254740991 then
    raise exception using errcode = 'CA422', message = 'payment amount must be positive';
  end if;
  v_method := nullif(p_input ->> 'method', '');
  if v_method is not null and v_method not in ('cash', 'card', 'instapay', 'wallet') then
    raise exception using errcode = 'CA422', message = 'unsupported payment method';
  end if;
  -- Serialize paydowns per customer so two tills cannot both pass the outstanding check.
  perform pg_advisory_xact_lock(
    hashtextextended('customer-ar:' || p_tenant::text || ':customer:' || v_customer::text, 0));
  v_outstanding := customers_ar_private.customer_outstanding(p_tenant, v_customer);
  if v_amount > v_outstanding then
    raise exception using errcode = 'CA409', message = 'payment exceeds outstanding balance';
  end if;
  select default_currency into v_currency from public.tenants where id = p_tenant;
  v_paid_at := coalesce((p_input ->> 'paidAt')::timestamptz, now());
  v_notes := case when p_input ? 'notes' and btrim(coalesce(p_input ->> 'notes', '')) <> ''
    then btrim(p_input ->> 'notes') else null end;

  insert into public.customer_payments (
    tenant_id, customer_id, currency, amount_minor, paid_at, notes, actor_membership_id, method
  ) values (
    p_tenant, v_customer, v_currency, v_amount, v_paid_at, v_notes, p_actor, v_method
  ) returning * into v_row;

  if customers_ar_private.customer_outstanding(p_tenant, v_customer) = 0 then
    update public.customer_reminders set status = 'done', updated_at = clock_timestamp()
      where tenant_id = p_tenant and customer_id = v_customer and status = 'pending';
  end if;

  v_response := jsonb_build_object(
    'id', v_row.id, 'customerId', v_row.customer_id, 'currency', v_row.currency,
    'amountMinor', v_row.amount_minor, 'paidAt', v_row.paid_at, 'notes', v_row.notes,
    'method', v_row.method,
    'actorMembershipId', v_row.actor_membership_id, 'createdAt', v_row.created_at,
    'outstandingMinor', customers_ar_private.customer_outstanding(p_tenant, v_customer));
  insert into public.customer_ar_commands (
    tenant_id, command_kind, normalized_key, payload_fingerprint, response
  ) values (p_tenant, 'payment', v_key, v_fingerprint, v_response);
  return v_response;
end
$f$;

create or replace function customers_ar_private.list_customer_payments(
  p_tenant uuid, p_customer uuid, p_limit integer
) returns jsonb language sql security definer set search_path = '' as $f$
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', x.id, 'customerId', x.customer_id, 'currency', x.currency,
      'amountMinor', x.amount_minor, 'paidAt', x.paid_at, 'notes', x.notes, 'method', x.method,
      'actorMembershipId', x.actor_membership_id, 'createdAt', x.created_at
    ) order by x.created_at desc), '[]'::jsonb)
  from (
    select p.id, p.customer_id, p.currency, p.amount_minor, p.paid_at, p.notes, p.method,
      p.actor_membership_id, p.created_at
    from public.customer_payments p
    where p.tenant_id = p_tenant
      and p.customer_id = customers_ar_private.canonical_customer(p_tenant, p_customer)
    order by p.created_at desc
    limit greatest(1, least(coalesce(p_limit, 50), 200))
  ) x
$f$;

-- Dues now also carry the next promised date, an overdue flag and the last payment time.
create or replace function customers_ar_private.customer_dues(p_tenant uuid)
returns jsonb language sql security definer set search_path = '' as $f$
  with today as (
    select (now() at time zone default_timezone)::date d, default_currency from public.tenants where id = p_tenant
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'customerId', c.id, 'customerName', c.name, 'phone', c.phone,
    'currency', today.default_currency,
    'purchasedMinor', coalesce(d.total, 0),
    'paidMinor', least(coalesce(d.total, 0), coalesce(d.initial_paid, 0) + coalesce(pay.paid, 0)),
    'outstandingMinor', greatest(0,
      coalesce(d.total, 0) - coalesce(d.initial_paid, 0) - coalesce(pay.paid, 0)),
    'lastPaymentAt', pay.last_paid_at,
    'nextDueDate', rem.next_due,
    'isOverdue', greatest(0, coalesce(d.total, 0) - coalesce(d.initial_paid, 0) - coalesce(pay.paid, 0)) > 0
      and rem.next_due is not null and rem.next_due < today.d
  ) order by c.name, c.id), '[]'::jsonb)
  from public.customers c
  cross join today
  join lateral (
    select sum(total_minor)::bigint total, sum(initial_paid_minor)::bigint initial_paid
    from public.customer_sale_debts where tenant_id = p_tenant and customer_id = c.id
  ) d on d.total is not null
  left join lateral (
    select sum(amount_minor)::bigint paid, max(paid_at) last_paid_at from public.customer_payments
    where tenant_id = p_tenant and customer_id = c.id
  ) pay on true
  left join lateral (
    select min(due_date) next_due from public.customer_reminders
    where tenant_id = p_tenant and customer_id = c.id and status = 'pending'
  ) rem on true
  where c.tenant_id = p_tenant and c.merged_into_customer_id is null
$f$;

-- Offline grants carry only ACTIVE customers (aliases would show the same person twice on the till).
create or replace function customers_ar_private.offline_customer_snapshot(p_tenant uuid)
returns jsonb language sql security definer set search_path = '' as $f$
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'customerId', c.id,
    'name', c.name,
    'phone', c.phone,
    'outstandingMinor', customers_ar_private.customer_outstanding(p_tenant, c.id)
  ) order by c.name, c.id), '[]'::jsonb)
  from public.customers c
  where c.tenant_id = p_tenant and c.merged_into_customer_id is null
$f$;

-- Rewrites an alias customer id on a child row to its survivor.
create function customers_ar_private.redirect_merged_customer()
returns trigger language plpgsql security definer set search_path = '' as $f$
begin
  if new.customer_id is not null then
    new.customer_id := customers_ar_private.canonical_customer(new.tenant_id, new.customer_id);
  end if;
  return new;
end
$f$;

alter function customers_ar_private.canonical_customer(uuid, uuid) owner to customers_ar_writer;
alter function customers_ar_private.reminder_json(public.customer_reminders) owner to customers_ar_writer;
alter function customers_ar_private.write_customer_reminder(uuid, uuid, uuid, text, jsonb, boolean)
  owner to customers_ar_writer;
alter function customers_ar_private.list_customer_reminders(uuid, uuid, text, boolean)
  owner to customers_ar_writer;
alter function customers_ar_private.redirect_merged_customer() owner to customers_ar_writer;
revoke create on schema public, customers_ar_private from customers_ar_writer;

-- ---------------------------------------------------------------------------------------------------
-- 3b. Merge the existing same-phone groups
-- ---------------------------------------------------------------------------------------------------
do $merge$
declare
  g record;
  v_survivor uuid;
  v_name text;
  v_email text;
begin
  perform pg_catalog.set_config('orders_private.allow_order_write', 'on', true);
  for g in
    select c.tenant_id, c.normalized_phone,
      array_agg(c.id order by (c.user_identity_id is null), c.created_at, c.id) ids,
      count(distinct c.user_identity_id) identities
    from public.customers c
    where c.merged_into_customer_id is null
    group by c.tenant_id, c.normalized_phone
    having count(*) > 1
  loop
    continue when g.identities > 1;
    v_survivor := g.ids[1];
    select c.name into v_name from public.customers c
      where c.tenant_id = g.tenant_id and c.id = any(g.ids)
      order by c.created_at desc, c.id desc limit 1;
    select c.email into v_email from public.customers c
      where c.tenant_id = g.tenant_id and c.id = any(g.ids) and nullif(btrim(c.email), '') is not null
      order by c.created_at desc, c.id desc limit 1;

    update public.customers set merged_into_customer_id = v_survivor,
        updated_at = greatest(pg_catalog.now(), created_at)
      where tenant_id = g.tenant_id and id = any(g.ids) and id <> v_survivor;
    update public.orders set customer_id = v_survivor
      where tenant_id = g.tenant_id and customer_id = any(g.ids) and customer_id <> v_survivor;
    update public.customer_addresses set customer_id = v_survivor
      where tenant_id = g.tenant_id and customer_id = any(g.ids) and customer_id <> v_survivor;
    update public.customer_sale_debts set customer_id = v_survivor
      where tenant_id = g.tenant_id and customer_id = any(g.ids) and customer_id <> v_survivor;
    update public.customer_payments set customer_id = v_survivor
      where tenant_id = g.tenant_id and customer_id = any(g.ids) and customer_id <> v_survivor;
    update public.customers set name = v_name, email = coalesce(nullif(btrim(email), ''), v_email),
        updated_at = greatest(pg_catalog.now(), created_at)
      where tenant_id = g.tenant_id and id = v_survivor;
  end loop;
  perform pg_catalog.set_config('orders_private.allow_order_write', 'off', true);
end
$merge$;

create unique index customers_one_active_per_phone
  on public.customers(tenant_id, normalized_phone) where merged_into_customer_id is null;

-- ---------------------------------------------------------------------------------------------------
-- 3c. Keep it that way
-- ---------------------------------------------------------------------------------------------------
grant create on schema online_private to online_writer;

-- A new customer whose phone already belongs to an active customer becomes an alias of that customer
-- (its id stays valid for the caller; child rows are redirected to the survivor). A missing e-mail on
-- the survivor is filled in; the survivor's name is never overwritten here (the POS helper below owns
-- cashier-confirmed name corrections). Rows linked to a verified identity are never aliased.
create function online_private.alias_duplicate_customer()
returns trigger language plpgsql security definer set search_path = '' as $f$
declare v_norm text; v_existing uuid;
begin
  if new.merged_into_customer_id is not null or new.user_identity_id is not null then
    return new;
  end if;
  v_norm := pg_catalog.regexp_replace(coalesce(new.phone, ''), '[^+0-9]', '', 'g');
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('customer-phone:' || new.tenant_id::text || ':' || v_norm, 0));
  select c.id into v_existing from public.customers c
    where c.tenant_id = new.tenant_id and c.normalized_phone = v_norm
      and c.merged_into_customer_id is null
    order by c.created_at, c.id limit 1;
  if found then
    new.merged_into_customer_id := v_existing;
    if nullif(pg_catalog.btrim(coalesce(new.email, '')), '') is not null then
      update public.customers set email = new.email, updated_at = greatest(pg_catalog.now(), created_at)
        where tenant_id = new.tenant_id and id = v_existing
          and nullif(pg_catalog.btrim(coalesce(email, '')), '') is null;
    end if;
  end if;
  return new;
end
$f$;
alter function online_private.alias_duplicate_customer() owner to online_writer;
revoke all on function online_private.alias_duplicate_customer() from public;

create trigger customers_alias_duplicate_phone
  before insert on public.customers
  for each row execute function online_private.alias_duplicate_customer();

-- The POS helper matches ACTIVE customers only (it used to `limit 1` over every row).
create or replace function orders_private.upsert_pos_customer(p_tenant uuid, p_name text, p_phone text)
returns uuid language plpgsql security definer set search_path = '' as $function$
declare
  v_name text := pg_catalog.btrim(coalesce(p_name, ''));
  v_norm text := pg_catalog.regexp_replace(coalesce(p_phone, ''), '[^+0-9]', '', 'g');
  v_id uuid;
begin
  if v_name = '' or pg_catalog.length(v_name) > 200 then
    raise exception using errcode = '22023', message = 'customer name is required';
  end if;
  if v_norm !~ '^\+[1-9][0-9]{6,14}$' then
    raise exception using errcode = '22023', message = 'customer phone must be E.164';
  end if;
  select c.id into v_id from public.customers c
    where c.tenant_id = p_tenant and c.normalized_phone = v_norm
      and c.merged_into_customer_id is null
    limit 1;
  if found then
    update public.customers set name = v_name
      where tenant_id = p_tenant and id = v_id and name is distinct from v_name;
    return v_id;
  end if;
  insert into public.customers(tenant_id, name, phone)
    values (p_tenant, v_name, v_norm) returning id into v_id;
  -- A concurrent sale may have created the customer first; the insert trigger then made this an alias.
  return customers_ar_private.canonical_customer(p_tenant, v_id);
end;
$function$;

revoke create on schema online_private from online_writer;

create trigger orders_redirect_merged_customer
  before insert or update of customer_id on public.orders
  for each row execute function customers_ar_private.redirect_merged_customer();
create trigger customer_addresses_redirect_merged_customer
  before insert or update of customer_id on public.customer_addresses
  for each row execute function customers_ar_private.redirect_merged_customer();
create trigger customer_sale_debts_redirect_merged_customer
  before insert or update of customer_id on public.customer_sale_debts
  for each row execute function customers_ar_private.redirect_merged_customer();
create trigger customer_payments_redirect_merged_customer
  before insert or update of customer_id on public.customer_payments
  for each row execute function customers_ar_private.redirect_merged_customer();
create trigger customer_reminders_redirect_merged_customer
  before insert or update of customer_id on public.customer_reminders
  for each row execute function customers_ar_private.redirect_merged_customer();

-- Offline duplicate conflicts now report that the till's new customer was folded into the existing one.
create or replace function offline_pos_private.conflicts_from_offline_customer()
returns trigger language plpgsql security definer set search_path = '' as $function$
declare v_grant public.offline_grants%rowtype; v_row public.pos_sync_conflicts;
begin
  if new.duplicate_of_customer_id is null then return new; end if;
  select * into v_grant from public.offline_grants where tenant_id = new.tenant_id and id = new.grant_id;
  v_row.tenant_id := new.tenant_id;
  v_row.dedupe_key := 'customer:' || new.sync_command_id::text;
  v_row.kind := 'customer_duplicate';
  v_row.reason_code := 'POSSIBLE_DUPLICATE_CUSTOMER';
  v_row.status := 'informational';
  v_row.branch_id := v_grant.branch_id;
  v_row.inventory_location_id := v_grant.inventory_location_id;
  v_row.device_id := new.device_id;
  v_row.register_id := new.register_id;
  v_row.grant_id := new.grant_id;
  v_row.source_table := 'offline_customer_ingestions';
  v_row.source_id := new.id;
  v_row.sync_command_id := new.sync_command_id;
  v_row.local_reference := new.local_customer_id::text;
  v_row.customer_id := new.customer_id;
  v_row.local_event_at := new.accepted_at;
  v_row.local_evidence := pg_catalog.jsonb_build_object('localCustomerId', new.local_customer_id);
  v_row.server_evidence := pg_catalog.jsonb_build_object('createdCustomerId', new.customer_id,
    'possibleDuplicateOfCustomerId', new.duplicate_of_customer_id, 'matchedOn', 'normalized_phone',
    'merged', true,
    'mergedIntoCustomerId', customers_ar_private.canonical_customer(new.tenant_id, new.customer_id));
  perform offline_pos_private.record_sync_conflict(v_row);
  return new;
end;
$function$;

-- ---------------------------------------------------------------------------------------------------
-- Insights: installment payments collected in the period, by how they were paid.
-- ---------------------------------------------------------------------------------------------------
grant create on schema reporting_private to reporting_reader;
create function reporting_private.report_customer_payment_methods(p_tenant uuid, p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = '' as $f$
declare v_tz text; v_from timestamptz; v_to timestamptz;
begin
  select tz, from_ts, to_ts into v_tz, v_from, v_to from reporting_private.resolve_period(p_tenant, p_from, p_to);
  return (select coalesce(jsonb_agg(jsonb_build_object('currency', currency, 'method', method,
      'amountMinor', amt, 'paymentCount', cnt) order by currency, amt desc, method), '[]'::jsonb)
    from (
      select p.currency, coalesce(p.method, 'not_recorded') method, sum(p.amount_minor) amt, count(*) cnt
      from public.customer_payments p
      where p.tenant_id = p_tenant and p.paid_at >= v_from and p.paid_at < v_to
      group by p.currency, coalesce(p.method, 'not_recorded')
    ) s);
end
$f$;
alter function reporting_private.report_customer_payment_methods(uuid, date, date) owner to reporting_reader;
revoke create on schema reporting_private from reporting_reader;
revoke all on function reporting_private.report_customer_payment_methods(uuid, date, date)
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------------------------------
do $block$
begin
  execute 'revoke all on function customers_ar_private.canonical_customer(uuid, uuid) from public';
  execute 'revoke all on function customers_ar_private.reminder_json(public.customer_reminders) from public';
  execute 'revoke all on function customers_ar_private.write_customer_reminder(uuid, uuid, uuid, text, jsonb, boolean) from public';
  execute 'revoke all on function customers_ar_private.list_customer_reminders(uuid, uuid, text, boolean) from public';
  execute 'revoke all on function customers_ar_private.redirect_merged_customer() from public';
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
    execute 'grant execute on function customers_ar_private.write_customer_reminder(uuid, uuid, uuid, text, jsonb, boolean) to service_role';
    execute 'grant execute on function customers_ar_private.list_customer_reminders(uuid, uuid, text, boolean) to service_role';
    execute 'grant execute on function customers_ar_private.canonical_customer(uuid, uuid) to service_role';
    execute 'grant execute on function reporting_private.report_customer_payment_methods(uuid, date, date) to service_role';
  end if;
  -- The POS helper (online_writer) and the offline conflict trigger (offline_pos_writer) resolve aliases.
  execute 'grant usage on schema customers_ar_private to online_writer';
  execute 'grant execute on function customers_ar_private.canonical_customer(uuid, uuid) to online_writer, offline_pos_writer';
  -- The reporting reader sees the new method column (it already reads customer_payments).
end
$block$;
