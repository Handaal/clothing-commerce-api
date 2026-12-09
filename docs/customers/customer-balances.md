# Customer balances, reminders, and phone deduplication

Current local contract: SDK `0.57.0` onward (current source `0.61.0`), migration
`20261128150000_customer_dues_reminders_and_merge.sql`. The API owns customer identity resolution,
debt/payment arithmetic, and reminder state; clients only submit intent and render the response.

## One customer per phone

Website orders and offline tills previously could insert several customer rows for the same phone.
The migration consolidates eligible same-phone groups within a tenant. Identity-linked customers
take precedence, otherwise the oldest survivor is retained; customers tied to distinct verified
identities are not automatically combined.

Orders, addresses, installment debts/payments, and reminders resolve merged aliases to their
survivor. Alias rows remain as `customers.merged_into_customer_id` references so historical/offline
IDs still work. A partial unique index permits one active customer per tenant/normalized phone;
insertion/reference triggers make subsequent same-phone rows resolve consistently. Lists omit
aliases; lookup/detail and order history accept old IDs. This does not authorize cross-tenant lookup.

## Payments and promised dates

| SDK method                                                                     | Purpose                                                               |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| `getCustomer` / `listCustomerPayments`                                         | Customer balance fields and payment history                           |
| `recordCustomerPayment`                                                        | Authorized paydown, optionally recording cash/card/Instapay/wallet    |
| `listCustomerDues`                                                             | Outstanding balances, next promised date, overdue state, last payment |
| `listCustomerReminders`                                                        | Filter reminders by customer/status/due-only                          |
| `createCustomerReminder` / `updateCustomerReminder` / `deleteCustomerReminder` | Keep promised-to-pay dates and follow-up state                        |

Read operations use the customer read boundary (`orders.read`); paydowns/reminder writes require
`payments.capture` with the service's tenant-wide authorization and an idempotency key. Reminder
routes are `/api/v1/customers/reminders` and `/api/v1/customers/reminders/{reminderId}`.
Pending reminders close automatically when the balance reaches zero.

A payment's missing method means **not recorded**, including older payments and offline paydowns
whose signed command has no method field. Never infer that these were cash. A manual method
label is not payment-provider verification. Clients use `balanceReminderMessage` to open WhatsApp
locally; no message is sent or scheduled by the server.

## Client behavior

Admin Mobile customer detail supports paydowns, method selection, promised dates, completion/
deletion, and click-to-chat reminders. Home prioritizes overdue balances. POS Customers has an
owing-only filter and the same balance/reminder workflow; connected installment checkout may
save an optional promised date after the sale is accepted. Offline checkout omits that follow-up.
Reports distinguish installment paydowns by method without counting them as a new merchandise sale.

## Files, verification, and limits

- Contract: `src/contracts/management/customers.ts`.
- Read/alias resolution: `src/customers/supabase-customers-read-repository.ts`.
- Money/reminders: `src/customers/customers-ar-service.ts` and `customers-ar-repository.ts`.
- SQL: `supabase/migrations/20261128150000_customer_dues_reminders_and_merge.sql`.
- Acceptance: `supabase/tests/phase_3m_customer_balances_persistence.sql`.
- Shared copy: `packages/sdk/src/messages.ts`.

```powershell
node scripts/test-inventory-channels-persistence.mjs "customer balances + one customer per phone"
```

The assertions passed on December 2 against a disposable database after all migrations; unit
suites also passed. The complete live HTTP/offline-device matrix was not rerun in that review.
Keep migrations and financial history append-only. For duplicates, first inspect the survivor/alias
relationship and normalized phone; do not delete historical aliases to tidy a client list.
