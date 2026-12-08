# POS cash drawer: count per shift (SDK 0.69.0)

The cashier counts the cash in a till's drawer before the first sale of a shift and again to end the
shift. Reports show, per shift, what should have been in the drawer, what was counted, and the
difference (over / short). Migration `20261208120000_pos_cash_shifts.sql`.

## Model

- **One shift per till (register)**, not per cashier. Cashiers who swap mid-shift share the drawer; the
  shift records who opened it and who closed it. Modar keeps one shift per cashier instead; per-till fits
  a shop where several staff use one drawer. Owner decision.
- `public.pos_cash_shifts`: id (made by the till), tenant, branch, register, currency, opened at/by,
  opening count and note, closed at/by, counted cash and note, who sent it. At most one open shift per
  till (partial unique index). A count needs a close; a close without a count is "closed without count".
- Expected cash is computed **when read** (`cash_drawer_private.shift_json`) over
  `[opened_at, closed_at or now)`:
  - opening count
  - plus cash kept on POS sales at this till (`payments.method = 'cash'`, captured or refunded,
    `orders.register_id`, by `placed_at`; the amount is after change)
  - plus cash paid on customer balances at this till (`customer_payments.register_id` with method cash,
    or an offline paydown whose `offline_payment_ingestions.register_id` is this till)
  - minus cash refunds settled for returns made at this till (`returns.intent->>'registerId'`,
    `refunds.settled_at`).
- Difference = counted − expected (positive over, negative short, null not counted).

Because the figure is computed on read, offline sales that sync after the shift ended still count.

## HTTP and SDK

| Call                                             | SDK                   | Rights                                                                    |
| ------------------------------------------------ | --------------------- | ------------------------------------------------------------------------- |
| `PUT /api/v1/pos/cash-shifts/{shiftId}/open`     | `openCashShift`       | Selling rights on the till's branch and its stock location (as for sales) |
| `PUT /api/v1/pos/cash-shifts/{shiftId}/close`    | `closeCashShift`      | Same                                                                      |
| `GET /api/v1/pos/cash-shifts/current?registerId` | `getCurrentCashShift` | Same                                                                      |
| `GET /api/v1/reports/cash-shifts`                | `getCashShiftReport`  | `reports.read` (whole business); `startDate`/`endDate`, max 366 days      |

Open and close are idempotent: an exact replay returns the stored shift, different figures for the
same shift are refused with `409 CASH_SHIFT_CONFLICT`. Opening while an older shift on the same till is
still open closes the older one "without a count" (a till that lost its local database never blocks);
a late close for that older shift still records the real count. `operatorMembershipId` lets a till send
who counted (checked to be a member of the business); otherwise the caller is used.

`createReturn` and `recordCustomerPayment` accept an optional `registerId` so refunds and balance
payments at a till count toward its drawer. Older clients and earlier records have none and do not count.

## POS behaviour

- With no open shift on the till, the selling screen is replaced by "Count the cash drawer"; other desks
  stay open. "End shift" is in the selling header (disabled during a cart, return or lock).
- **Blind close:** the expected amount is shown only after the count is entered. Owner decision.
- **Offline:** counts are saved first in the till's SQLite (`local_cash_shift`) with ids and times made
  on the till, then sent in order (open before close) every 30 seconds while online. The expected amount
  and difference appear after they reach the API. A PIN-unlocked till with no server session keeps the
  counts until a cashier signs in online.
- Reports → Cash drawer in the POS and in Admin Mobile list every shift with the status pill and totals
  short / over; the POS also says how many counts are still waiting on this till.

## Limits

- No cash in/out (paying a supplier from the drawer, taking cash to the bank) yet: that shows as short.
- Foreign-currency cash is shown per currency; mixed currencies on one till are not combined.
- The opening count is not compared with the previous closing count; the POS only shows the last one.
