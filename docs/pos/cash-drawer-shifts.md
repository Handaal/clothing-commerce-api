# POS cash drawer: count per cashier shift (SDK 0.69.0, per cashier and business day since 0.70.0, cash in/out and the shift report since 0.71.0)

Each signed-in cashier counts the cash in the drawer before their first sale of a shift and again to
end it. Reports show, per shift, what should have been in the drawer, what was counted, and the
difference (over / short). Migrations `20261208120000_pos_cash_shifts.sql` and
`20261209120000_cashier_shifts_business_day.sql` (0.70.0) and
`20261210120000_shift_report_cash_moves_approvals.sql` (0.71.0).

## Model

- **One shift per cashier account**, not per till (owner decision 2026-12-09, as in the Modar cafe POS).
  Several cashiers may each have an open shift on the same till; a cashier has at most one open shift
  in the whole business (`pos_cash_shifts_one_open_per_cashier`). The till the shift started on is kept.
- **Business day** (owner decision 2026-12-09): `tenants.business_day_start_hour` (0–23, Settings →
  Business, in the business time zone; 0 = calendar day). A day is the 24 hours from that hour. Every
  report reads business days (`reporting_private.resolve_period` and the day buckets of the sales, insights
  and daily reports), and **a shift must end with the business day it started in**: the shift carries
  `businessDayEndsAt` and `overdue` (still open after that).
- `public.pos_cash_shifts`: id (made by the till), tenant, branch, register, currency, opened at/by,
  opening count and note, closed at/by, counted cash and note, who sent it. At most one open shift per
  cashier (partial unique index). A count needs a close; a close without a count is "closed without count".
- Expected cash is computed **when read** (`cash_drawer_private.shift_json`) over
  `[opened_at, closed_at or now)`:
  - opening count
  - plus cash kept on the cashier's POS sales (`payments.method = 'cash'`, captured or refunded, POS
    orders whose `actor_membership_id` is the cashier, by `placed_at`; the amount is after change)
  - plus cash the cashier took on customer balances at a till (`customer_payments.actor_membership_id`,
    method cash, with a `register_id` or an offline paydown)
  - minus cash refunds the cashier settled for returns made at a till (`returns.actor_membership_id`
    with an intent `registerId`, `refunds.settled_at`).
    Offline sales and paydowns carry the unlocked cashier as actor, so they count toward that cashier.
- Difference = counted − expected (positive over, negative short, null not counted).

Because the figure is computed on read, offline sales that sync after the shift ended still count.

## HTTP and SDK

| Call                                                                   | SDK                   | Rights                                                                                                                              |
| ---------------------------------------------------------------------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `PUT /api/v1/pos/cash-shifts/{shiftId}/open`                           | `openCashShift`       | Selling rights on the till's branch and its stock location (as for sales)                                                           |
| `PUT /api/v1/pos/cash-shifts/{shiftId}/close`                          | `closeCashShift`      | Same                                                                                                                                |
| `GET /api/v1/pos/cash-shifts/current?registerId[&cashierMembershipId]` | `getCurrentCashShift` | Same; the cashier defaults to the caller                                                                                            |
| `GET /api/v1/reports/cash-shifts`                                      | `getCashShiftReport`  | `reports.read` (whole business); `startDate`/`endDate` (business days), max 366 days, optional `registerId` / `cashierMembershipId` |

Open and close are idempotent: an exact replay returns the stored shift, different figures for the
same shift are refused with `409 CASH_SHIFT_CONFLICT`. Opening while the same cashier still has an older
shift open closes the older one "without a count" at the end of its business day (or at the new
opening, if earlier), so a forgotten shift never blocks (owner decision); a late close for that older
shift still records the real count. A shift may be ended on any till. `operatorMembershipId` lets a till send
who counted (checked to be a member of the business); otherwise the caller is used.

`createReturn` and `recordCustomerPayment` accept an optional `registerId` so refunds and balance
payments at a till count toward its drawer. Older clients and earlier records have none and do not count.

## POS behaviour

- With no open shift for the signed-in cashier, the selling screen is replaced by "<name>, count the cash
  drawer" (it says when the business day ends); other desks stay open. When the cashier changes, the
  gate looks up the new cashier's shift (the till's SQLite first, then the server's, which it adopts).
- **End of the business day:** once the shift's day is over (the server's `businessDayEndsAt`, or worked
  out on the till from the POS context's `businessDayStartHour` and `timezone` when offline) the selling
  screen is replaced by "The business day is over — count and end shift" until the cashier counts. "End shift" is in the selling header (disabled during a cart, return or lock).
- **Blind close:** the expected amount is shown only after the count is entered. Owner decision.
- **Offline:** counts are saved first in the till's SQLite (`local_cash_shift`, one open shift per
  cashier since local migration 27) with ids and times made
  on the till, then sent in order (open before close) every 30 seconds while online. The expected amount
  and difference appear after they reach the API. A PIN-unlocked till with no server session keeps the
  counts until a cashier signs in online.
- Reports → Cash drawer in the POS and in Admin Mobile list every shift by cashier (with till and
  branch), the status pill ("Day ended, not closed" when overdue) and totals short / over; the POS also
  says how many counts are still waiting on this till. Report presets ("today") follow the business day.
- Settings → Business in the POS and in Admin Mobile: "Business day starts at" (24 hours).

## Limits

- No cash in/out (paying a supplier from the drawer, taking cash to the bank) yet: that shows as short.
- Foreign-currency cash is shown per currency; mixed currencies on one till are not combined.
- The opening count is not compared with the previous closing count; the POS only shows the last one.
- Shifts already open when 0.70 was applied keep their till-based history; cash is now attributed by
  cashier, so a pre-0.70 shared till shift only counts its opener's sales.
- The day check on the till uses the till's clock.

## Since 0.71.0: shift number, cash in / out, the shift report

- Each shift gets a running **number** per business, shown as `#12` in reports and on the printed report.
- **Cash in / out**: during a shift the cashier records money put in (change) or taken out (shop
  expenses, bank) with a reason. Saved on the till first (local SQLite migration 28), sent after the
  shift's opening and before its closing (`PUT /v1/pos/cash-shifts/{id}/movements/{movementId}`, exact
  replay safe, a different amount under the same id is refused). Expected cash = opening + cash sales +
  cash balance payments + cash in − cash refunds − cash out.
- **Summary**: every shift carries sales and refunds by payment method, net sales, discounts, items and
  counts, for the printed report and both clients' cash drawer reports.
- **End-of-shift report**: printed by itself when a receipt printer is set, again from "Print shift
  report", or later from the Cash drawer report. When offline the till says the report prints after the
  count is sent. The receipt page can preview it.
- **Clock out everyone** (a checkbox when ending a shift) ends the attendance of every staff member still
  clocked in (needs attendance.manage).

## Since 0.79.0: limits and alerts

- Cash taken out now can never be more than the drawer holds. A movement made offline and synced later is always
  stored, because the cash already left.
- A wrong movement is undone by its opposite; both stay in the report.
- A drawer that does not match sends one alert to the phones of people who may read reports.

## Since 0.80.0: shift length and shifts per day

Owner request, December 14. Migration `20261218120000_shift_length_and_shifts_per_day.sql`. Both settings are
in Settings → Business, next to "Business day starts at", in the POS and Admin Mobile (`settings.manage`).
The defaults keep the earlier behaviour.

- **Shift length** (`tenants.shift_duration_hours`, `shiftDurationHours`, 1-23 hours, null = until the business
  day ends): a shift ends that long after it was opened, and never after its business day. The shift carries
  `endsAt`; `overdue` follows it. The end is worked out from the current settings, so a change applies to
  shifts that are already open.
- **Shifts per day** (`tenants.one_shift_per_day`, `oneShiftPerDay`): with one shift a day, a cashier who ended
  their shift starts the next one on the next business day. It is per cashier: colleagues still start theirs.
  The end-shift window warns about it first.
- The **till** applies both rules, online and offline (`business-day.ts`, `CashDrawerGate.tsx`); it keeps the
  settings saved, so they also hold after a restart without a connection. `GET /pos/cash-shifts/current`
  answers `endedToday`, so a shift ended on another till counts. The API does not refuse a second opening: it
  may come from a till that was offline, and a count must not be lost.
- The end of a shift never interrupts a sale: the count is asked for once the cart is empty.
- A shift nobody ended is still closed "without a count" at the end of its business day or at the cashier's next
  opening, not at its length, so every sale stays in a shift.
