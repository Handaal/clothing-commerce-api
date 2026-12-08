-- Migration 20261128150000: one customer per phone (aliases + redirects), paydown method, reminders,
-- overdue dues and balance payments by method.
-- Runs AFTER phase_2h_pos_sale.setup.sql + phase_2i_offline_pos.setup.sql (customer Layla +201000000000 exists).
\set ON_ERROR_STOP on

set role service_role;
select pos_sales_private.record_sale(p_tenant_id => '2a000001-0000-4000-8000-000000000001',
  p_register_id => '2a000005-0000-4000-8000-000000000001', p_actor_membership_id => '2a000012-0000-4000-8000-000000000001',
  p_idempotency_key => 'cb-sale-1', p_expected_total_minor => 2500, p_cash_received_minor => 1000,
  p_lines => '[{"variant_id":"2a000007-0000-4000-8000-000000000001","quantity":1}]'::jsonb,
  p_customer => '{"name":"Karim","phone":"+201555000111"}'::jsonb, p_amount_paid_minor => 1000);
reset role;
-- A pre-fix website checkout row for the same phone (the insert trigger must alias it).
create temp table cb_ids as
  with i as (insert into public.customers(tenant_id, name, phone)
    values ('2a000001-0000-4000-8000-000000000001', 'karim', '+201555000111') returning id)
  select id from i;
set role service_role;
select pos_sales_private.record_sale(p_tenant_id => '2a000001-0000-4000-8000-000000000001',
  p_register_id => '2a000005-0000-4000-8000-000000000001', p_actor_membership_id => '2a000012-0000-4000-8000-000000000001',
  p_idempotency_key => 'cb-sale-2', p_expected_total_minor => 2500, p_cash_received_minor => 500,
  p_lines => '[{"variant_id":"2a000007-0000-4000-8000-000000000001","quantity":1}]'::jsonb,
  p_customer => '{"name":"Karim Adel","phone":"+20 155 500 0111"}'::jsonb, p_amount_paid_minor => 500);
reset role;

do $b$
declare
  t constant uuid := '2a000001-0000-4000-8000-000000000001';
  reg constant uuid := '2a000005-0000-4000-8000-000000000001';
  actor constant uuid := '2a000012-0000-4000-8000-000000000001';
  layla constant uuid := '2a000030-0000-4000-8000-000000000001';
  v_alias uuid; v_survivor uuid; v_second uuid; r jsonb; v_rem jsonb; v_dues jsonb; v_methods jsonb;
begin
  -- 1. A new row with a known phone (e.g. website checkout) becomes an alias of the existing customer.
  insert into public.customers(tenant_id, name, email, phone)
    values (t, 'Layla from the website', 'layla@example.test', '+20 100 000 0000') returning id into v_alias;
  assert (select merged_into_customer_id = layla from public.customers where id = v_alias), 'M1 aliased to Layla';
  assert (select count(*) = 1 from public.customers where tenant_id = t and normalized_phone = '+201000000000'
    and merged_into_customer_id is null), 'M2 one active customer per phone';
  assert (select name = 'Layla Hassan' and email = 'layla@example.test' from public.customers where id = layla),
    'M3 survivor keeps its name and gains the missing e-mail';
  assert customers_ar_private.canonical_customer(t, v_alias) = layla, 'M4 canonical resolves alias';
  assert customers_ar_private.canonical_customer(t, layla) = layla, 'M5 canonical of survivor is itself';
  assert not exists (select 1 from jsonb_array_elements(customers_ar_private.offline_customer_snapshot(t)) e
    where (e->>'customerId')::uuid = v_alias), 'M6 offline snapshot excludes aliases';

  -- 2. Installment sale, a website row for the same phone, then a second POS sale: one customer.
  select id into v_survivor from public.customers where tenant_id = t and normalized_phone = '+201555000111'
    and merged_into_customer_id is null;
  select id into v_second from cb_ids;
  assert (select merged_into_customer_id = v_survivor from public.customers where id = v_second), 'S1 checkout row aliased';
  assert (select count(*) = 2 from public.orders where tenant_id = t and customer_id = v_survivor), 'S2 both orders on survivor';
  assert (select count(*) = 2 from public.customer_sale_debts where tenant_id = t and customer_id = v_survivor), 'S3 both debts on survivor';
  assert (select name = 'Karim Adel' from public.customers where id = v_survivor), 'S4 cashier name correction hits survivor';
  assert customers_ar_private.customer_outstanding(t, v_second) = 3500, 'S5 alias reports the survivor balance';

  -- 3. Paydown through the alias id with a method.
  r := customers_ar_private.record_customer_payment(t, v_second, actor, 'cb-pay-1',
    '{"amountMinor": 500, "method": "card"}'::jsonb);
  assert (r->>'customerId')::uuid = v_survivor and r->>'method' = 'card' and (r->>'outstandingMinor')::bigint = 3000,
    'P1 paydown lands on survivor with method';
  assert customers_ar_private.record_customer_payment(t, v_second, actor, 'cb-pay-1',
    '{"amountMinor": 500, "method": "card"}'::jsonb) = r, 'P2 exact replay';
  begin
    perform customers_ar_private.record_customer_payment(t, v_survivor, actor, 'cb-pay-bad',
      '{"amountMinor": 100, "method": "cheque"}'::jsonb);
    assert false, 'P3 unsupported method must fail';
  exception when others then
    assert sqlstate = 'CA422', 'P3 unsupported method is CA422, got ' || sqlstate;
  end;
  r := customers_ar_private.record_customer_payment(t, v_survivor, actor, 'cb-pay-2', '{"amountMinor": 1000}'::jsonb);
  assert r->'method' = 'null'::jsonb, 'P4 omitted method stays not recorded';

  -- 4. Reminders: created through the alias, overdue, then closed automatically when paid off.
  v_rem := customers_ar_private.write_customer_reminder(t, null, actor, 'cb-rem-1',
    jsonb_build_object('customerId', v_second, 'dueDate', (current_date - 3)::text, 'note', 'Promised Friday'), false);
  assert (v_rem->>'customerId')::uuid = v_survivor and (v_rem->>'isOverdue')::boolean and (v_rem->>'isDue')::boolean
    and (v_rem->>'outstandingMinor')::bigint = 2000, 'R1 reminder on survivor, overdue, shows balance';
  select e into v_dues from jsonb_array_elements(customers_ar_private.customer_dues(t)) e
    where (e->>'customerId')::uuid = v_survivor;
  assert (v_dues->>'isOverdue')::boolean and v_dues->>'nextDueDate' = (current_date - 3)::text
    and v_dues->>'lastPaymentAt' is not null, 'R2 dues carry overdue + next date + last payment';
  assert not exists (select 1 from jsonb_array_elements(customers_ar_private.customer_dues(t)) e
    where (e->>'customerId')::uuid = v_second), 'R3 aliases never listed in dues';
  r := customers_ar_private.write_customer_reminder(t, (v_rem->>'id')::uuid, actor, 'cb-rem-2',
    jsonb_build_object('lastRemindedAt', now()), false);
  assert r->>'lastRemindedAt' is not null and r->>'status' = 'pending', 'R4 reminded-at recorded';
  assert jsonb_array_length(customers_ar_private.list_customer_reminders(t, v_second, 'pending', true)) = 1,
    'R5 list by alias id, due only';
  perform customers_ar_private.record_customer_payment(t, v_survivor, actor, 'cb-pay-3',
    '{"amountMinor": 2000, "method": "cash"}'::jsonb);
  assert (select status = 'done' from public.customer_reminders where id = (v_rem->>'id')::uuid),
    'R6 reminder closed once the balance is paid off';
  begin
    perform customers_ar_private.write_customer_reminder(t, gen_random_uuid(), actor, 'cb-rem-x', '{"note":"x"}'::jsonb, false);
    assert false, 'R7 unknown reminder must fail';
  exception when others then
    assert sqlstate = 'CR404', 'R7 unknown reminder is CR404, got ' || sqlstate;
  end;
  r := customers_ar_private.write_customer_reminder(t, (v_rem->>'id')::uuid, actor, 'cb-rem-del', '{}'::jsonb, true);
  assert not exists (select 1 from public.customer_reminders where id = (v_rem->>'id')::uuid), 'R8 deleted';

  -- 5. History and insights by method.
  assert jsonb_array_length(customers_ar_private.list_customer_payments(t, v_second, 50)) = 3, 'H1 history via alias';
  v_methods := reporting_private.report_customer_payment_methods(t, current_date - 1, current_date + 1);
  assert exists (select 1 from jsonb_array_elements(v_methods) e where e->>'method' = 'card' and (e->>'amountMinor')::bigint = 500)
    and exists (select 1 from jsonb_array_elements(v_methods) e where e->>'method' = 'cash' and (e->>'amountMinor')::bigint = 2000)
    and exists (select 1 from jsonb_array_elements(v_methods) e where e->>'method' = 'not_recorded' and (e->>'amountMinor')::bigint = 1000),
    'H2 balance payments by method';

  -- 6. The unique index forbids two ACTIVE customers with one phone.
  begin
    insert into public.customers(tenant_id, name, phone, merged_into_customer_id) values (t, 'x', '+201555000111', null);
    -- the trigger aliases it; force a second active row by bypassing the trigger path:
    update public.customers set merged_into_customer_id = null where tenant_id = t and name = 'x';
    assert false, 'U1 a second active row must fail';
  exception when unique_violation then null;
  end;

  raise notice 'ALL_CUSTOMER_BALANCE_ASSERTIONS_PASSED';
end
$b$;
