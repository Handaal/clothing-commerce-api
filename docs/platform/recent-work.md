# Recent integration work — November 27 to December 14, 2026

Work after the November 26 repository commits. Everything through SDK 0.79.0 is in Git (API
[Handaal/clothing-commerce-api#43](https://github.com/Handaal/clothing-commerce-api/pull/43), POS [Handaal/clothing-commerce-pos#18](https://github.com/Handaal/clothing-commerce-pos/pull/18), Admin Mobile
[Handaal/clothing-commerce-admin-mobile#29](https://github.com/Handaal/clothing-commerce-admin-mobile/pull/29), Storefront [Handaal/clothing-commerce-storefront#12](https://github.com/Handaal/clothing-commerce-storefront/pull/12)).
None of it is released or deployed. Start with the [hand-over](handover.md) or the
[current V1 state](current-v1-state.md). Sections below are dated; a note such as "uncommitted" or "needs
applying" in an older section describes that day, not today.

## 2026-12-14: plain PostgreSQL instead of Supabase (ADR-047)

The API talks to PostgreSQL itself (`src/database`) and keeps photos in a folder it serves at `/media`.
Migrations, API contract and SDK are unchanged. New commands: `pnpm db:start`, `db:migrate`, `db:status`,
`db:stop`, `test:database`. Clients only need a new photo address: `<API address>/media`.
See [the database guide](../development/database.md).

SDK `0.81.0` (no migration; POS and Admin Mobile) and three fixes that the comparison of both versions found:

- An order whose first payment is card, InstaPay or wallet opens again (it answered 500).
- The payroll month (`/attendance/payroll-cycle/due`) opens after it is marked as paid (it answered 500).
- A NUL character in any text is refused with 400 and the name of the field (it answered 500).

Backups now include the photos (`zee-photos` beside the dumps).

## Why these changes exist

The recent slices bring real shop workflows into the shared commerce model: orders containing
several brands, customer payment follow-up without duplicate people, reports that explain daily
trading, adjustable stock alerts, and reversible product archive. Presentation work uses the same
server contracts instead of adding client-owned inventory, discount, or money rules.

## API, SDK, and migration map

| Migration                                              | Behavior                                                                                 | SDK introduction  |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------- | ----------------- |
| `20261127120000_channel_order_numbers.sql`             | Per-tenant/channel order counters; original P-/O- formatting later superseded            | `0.55.0`          |
| `20261127130000_report_profitability.sql`              | Current selling price versus unit cost; missing costs stay null                          | `0.55.0`          |
| `20261128120000_report_insights.sql`                   | Payment mix, sales timing/category/customer, stock and balance insights                  | `0.56.0`          |
| `20261128150000_customer_dues_reminders_and_merge.sql` | Customer merge aliases, paydown methods, promised dates/reminders                        | `0.57.0`          |
| `20261128170000_mixed_brand_orders.sql`                | Per-line brand attribution; home brand at order level                                    | `0.58.0`          |
| `20261129120000_pos_manual_discount.sql`               | Connected cashier discount after promotions; immutable discount/allocation history       | `0.59.0`          |
| `20261129130000_storefront_hero_layout.sql`            | Split/full-image hero and separate portrait image                                        | `0.59.0`          |
| `20261129140000_report_daily_sales.sql`                | Tenant-local daily rows, payment mix, top items, returns/refunds, estimated profit       | `0.59.0`          |
| `20261129150000_storefront_hero_featured_product.sql`  | Chosen hero product/photo/label and optional price display                               | `0.60.0`          |
| `20261201120000_channel_digit_order_numbers.sql`       | Numeric channel prefix: POS 11, 12, …; online 21, 22, …                                  | No new contract   |
| `20261201130000_low_stock_threshold.sql`               | Business threshold returned by settings/inventory; insights default follows it           | `0.61.0`          |
| `20261202120000_product_reactivation.sql`              | Archived products may return to active/draft, remaining unpublished                      | No new SDK method |
| `20261207120000_storefront_control_audit_fixes.sql`    | Sale/offer fixes, code hints, save-conflict check, website brand flag                    | `0.68.0`          |
| `20261208120000_pos_cash_shifts.sql`                   | Till cash drawer shifts, expected vs counted cash                                        | `0.69.0`          |
| `20261209120000_cashier_shifts_business_day.sql`       | Shifts per cashier; business day start hour for reports and shift end                    | `0.70.0`          |
| `20261210120000_shift_report_cash_moves_approvals.sql` | Shift numbers, cash in/out, shift summary, approvals, backups, leave deductions          | `0.71.0`          |
| `20261211120000_round_sale_prices.sql`                 | Percentage sale prices round down to a whole pound                                       | No new contract   |
| `20261212120000_storefront_translations.sql`           | Owner-written Arabic for products, categories, collections, brands, offers               | `0.73.0`          |
| `20261213120000_delete_deactivated_staff.sql`          | Delete or reactivate a deactivated person                                                | `0.74.0`          |
| `20261214120000_management_push_devices.sql`           | Phones that get new-order alerts                                                         | `0.76.0`          |
| `20261215120000_delivery_options_cash_on_delivery.sql` | Public delivery options report whether cash on delivery is on; editable promise boxes    | `0.77.0`          |
| `20261216120000_split_payment_refunds.sql`             | Returns on sales paid several ways: one refund per payment, card/InstaPay/wallet refunds | `0.78.0`          |
| `20261217120000_shop_operations_fixes.sql`             | Role audit fixes: payroll by day, refused deliveries, expenses, activity, and more       | `0.79.0`          |
| `20261218120000_shift_length_and_shifts_per_day.sql`   | Shift length and one shift per day in the business settings                              | `0.80.0`          |

Migrations live in `database/migrations/`; public shapes in `src/contracts/`; OpenAPI in
`openapi/openapi.json`; client methods and shared forms/messages in `packages/sdk/src/`.

**Order numbers:** the December 1 migration renumbered existing local/demo orders and reset counters
to continue each channel's history. Previously issued receipt/tracking numbers can therefore change.
This is a recorded pre-launch migration decision, not a routine production renumbering procedure.

**Cashier discounts:** `src/pos/manual-discount.ts` computes the quote; the sale RPC independently
computes and persists the same rule. Percentage discounts use basis points and floor rounding on
the post-promotion balance; fixed amounts cannot exceed it. Zero-after-rounding is rejected.
Manual and promotion line adjustments support net refunds/reporting. Exact replay includes the
manual intent in its fingerprint. See [connected sales](../pos/connected-pos-sale-v1.md).

**Customer balances:** same-phone rows become aliases of one survivor; references resolve to that
survivor, and older IDs remain usable. Distinct verified identities are not merged automatically.
Paydowns record an optional cash/card/Instapay/wallet method; missing method means not recorded.
Pending reminders close when the balance reaches zero. WhatsApp opens on the operator's device;
there is no scheduled sending service. See [customer balances](../customers/customer-balances.md).

**Stock and lifecycle:** the threshold is one business setting, default 5, range 1–1000. It is
returned with inventory pages without requiring a separate settings read grant. Editing requires
`settings.manage`. Archive/reactivation requires `catalog.author` and uses the existing
`setProductStatus` API; publishing remains a separate `catalog.publish` operation.
See [product lifecycle](../catalog/product-lifecycle.md) and
[operational settings](../settings/operational-settings-core.md).

**Reporting:** profitability is current-state price/cost comparison. Insights/daily profit uses
current unit costs and reports uncosted units separately; this is not historical COGS. Report dates
use the tenant timezone and currencies are never summed together. Delivery fees are separate from
merchandise net. See [reporting core](../reporting/reporting-core.md).

## Current client work

**Admin Mobile — SDK 0.61.0**

- Home Today/owner overview, shared short-lived read cache, navigation stock/order badges, and
  read-only global search over orders/products/customers.
- Themed day/range/date-time pickers, charts, swipe rows, form steps, light/dark appearance,
  Arabic/English layout, contact helpers, and web overflow diagnostics.
- Customer dues/reminders/payment-method entry, profitability/insights/daily reporting,
  hero-product editing and device image selection.
- Authorized fulfillment/cancellation/COD collection and return/refund management; these are
  management workflows, not a cashier checkout.
- Staff without sign-in or POS PIN accounts with compensation, replacing the client's old
  exact-email Add Staff flow.
- Source map: `src/home/`, `src/search/`, `src/navigation/useNavBadges.ts`, `src/ui/DatePicker.tsx`,
  `src/customers/CustomerBalance.tsx`, `src/reporting/`, `src/storefront/HeroProductEditor.tsx`.
  The mobile repo's `docs/current-client-work.md` covers its UI and verification details.

**POS — SDK 0.61.0**

- Inventory low/out-of-stock highlighting, editable business threshold, archive/reactivation,
  archived rows at the end, and live totals excluding archived products.
- Connected cashier discounts, installment promised dates, customer balance reminders, and
  payment-method breakdowns.
- Daily/insights reports, local PDF/Excel exports, catalog category handling, website hero-product
  controls, and desktop input-focus recovery.
- Source map: `src/renderer/inventory/InventoryDesk.tsx`, `inventory/stock-level.ts`,
  `src/renderer/checkout/PayModal.tsx`, `src/renderer/reports/`, `src/renderer/export/`,
  `src/renderer/customers/CustomerReminders.tsx`, `src/main/main.ts`.
  The POS repo's `docs/current-client-work.md` covers operation and limits.

**Storefront — SDK 0.60.0**

- Product-led split/full-image hero, portrait mobile image, selected product/photo/label/price.
- Mixed-brand catalog/cart with optional home-brand-only filtering.
- Cart product links preserving size selection, fallback redirects for older carts, category-tree
  filtering, media proxy support for LAN use, and themed searchable checkout selects.
- Source map: `src/components/home-hero.tsx`, `theme-select.tsx`, `src/cart/domain.ts`,
  `app/api/product-link/route.ts`, `src/storefront/category-tree.ts` and `media.ts`.
  The storefront repo's `docs/current-client-work.md` describes the current behavior.

## SDK maintenance

The API owns the package. From the API repo, regenerate contracts and pack only when changing them:

```powershell
pnpm openapi:generate
pnpm sdk:pack
Get-FileHash artifacts/shifted-clothing-commerce-sdk-0.61.0.tgz -Algorithm SHA256
```

The reviewed `0.61.0` artifact hash was
`ed2636c81a9101705c3a5a43893b36cffea44e27a554268b783a88423de4b3ad`, identical in the API,
POS and Admin Mobile. Version numbers are a dated snapshot: use manifests as the current pin and
never replace a released version with different bytes. Re-vendor and lock each affected consumer.
Product reactivation reused the existing lifecycle contract and did not require another SDK bump.

## Verification and how to repeat it

On December 2, all four repos passed `pnpm typecheck` and `pnpm lint`. API unit tests passed
(555), plus `pnpm test:authorization` (59). POS unit tests passed (523; 7 skipped).
Storefront (249) and Admin Mobile (993) passed their complete suites with
`pnpm test --maxWorkers=2` after initial timing failures under concurrent load. No application
source was changed to obtain those rerun results.

The following API commands passed using disposable PostgreSQL resources:

```powershell
pnpm test:catalog:management
pnpm test:settings:persistence
pnpm test:reporting:persistence
node scripts/test-inventory-channels-persistence.mjs "customer balances + one customer per phone"
```

Catalog acceptance includes archive/reactivation and retained publication rules; settings and
reporting run twice from an empty schema. The shared local database was inspected, not reset,
and was current through `20261202120000`. Historical acceptance numbers elsewhere do not imply a
fresh run of those suites.

Full `pnpm validate:release`, the complete HTTP/RLS matrix, native-device validation, and packaged
Electron recovery gates remain to be rerun for release. Manual-discount quote/unit coverage does
not by itself prove the complete sale/refund/replay path against HTTP and a packaged till.

## Known follow-up work

Mobile global search can mistake failed requests for no matches
(`src/search/GlobalSearchScreen.tsx`); it remains open. The navigation finding is fixed in the mobile
follow-up: snapshots are scoped to client/access, old counts are hidden synchronously, and each new
scope silently establishes its seen-order baseline on the first successful read. Late old requests
are ignored. Scope regressions cover switches, failures, sign-out, access changes and callbacks.
The subsequent action-refresh fix observes related SDK-confirmed writes centrally, clears the
client's cache and refreshes affected badges immediately; older in-flight reads cannot overwrite
the fresh count. See the mobile `docs/badge-refresh.md` and `docs/current-client-work.md`.

Follow-up validation: all 1,016 mobile tests in 145 files, TypeScript, lint and the web export pass.
The Expo dependency check flags five existing version mismatches, recorded in the mobile guide;
this fix does not upgrade those dependencies. The earlier 2,379-test review total is its dated
baseline, not a claim that every repository's suite was rerun for this mobile-only change.

For local startup, configuration, phone media/uploads, and connectivity troubleshooting, use
[LAN development](../development/lan-development.md). Keep personal IPs and credentials in ignored
environment files; no credential or runtime session file belongs in documentation.

## First-business setup follow-up — December 2

SDK 0.62.0 adds `getBusinessSetupStatus` and `createBusiness`. Admin Mobile now shows an English/Arabic
setup form after sign-in for an eligible account and on authenticated deep links without a business.
The explicit API transaction creates only a new business and owner authorization, including protected
Owner/Manager/Cashier role templates and a tenant-wide scope. Existing memberships and inactive or
unlinked identities cannot use setup to reclaim or expand access. Exact retries and simultaneous
submissions cannot create duplicate businesses. See
[ADR-044](../decisions/ADR-044-first-business-self-service.md) for the contract and security boundary.

The append-only migration is `20261202140000_first_business_onboarding.sql`. It was applied to the
separate fresh local project after isolated persistence/RLS/rollback/concurrency acceptance passed.
No business or owner was pre-created; the original archived database/media volumes remain stopped.

Validation: API TypeScript/lint, 565 unit tests, 59 authorization tests and production build pass.
Mobile TypeScript/lint and web export pass. The full mobile run passed 1,013 tests in 145 suites;
the remaining navigation suite's native-device import was isolated with a component fixture, and
all its nine tests then passed, including the new deep-link setup guard. In total, all 1,022 unique
mobile tests are covered; the setup and artifact suites also passed targeted reruns. Expo's dependency
check flags six existing version mismatches; no Expo packages were upgraded for this change. Native
device sign-in/interaction remains physical-device acceptance.

## Guided operational setup follow-up

SDK 0.63.0 and migration `20261202160000_guided_shop_setup.sql` extend the initial business bootstrap
into a nine-step, resumable Admin Mobile setup. Forms cover business identity, brand, branch/address,
shop stock/optional separate warehouse, till, compatible POS accounts/salary, opening products/stock,
receipt/return/stock-alert preferences and a final readiness check. Existing resources/accounts are
reused. A fixed Arabic/English progress rail, active-step scrolling, reduced-motion-aware transitions
and animated progress keep the flow clear. Settings provides a review/re-entry point.

Readiness uses the actual POS permission graph, not role names or saved checkboxes. It requires valid
branch/till/source links, usable accounts and an administrator for the selected till, plus actual
priced shop stock or an explicit start-empty acknowledgement. Atomic setup saves reuse canonical
settings RPCs with exact replay and stale-revision rejection. No PIN verifier or device key is exposed.
See [guided setup](../development/guided-shop-setup.md).

API lint/TypeScript, 568 unit tests, 59 authorization tests and build pass. Mobile lint/TypeScript,
1,028 tests in 147 suites, and web export pass. Isolated setup persistence acceptance covers warehouse
separation, zero invented balances/orders, exact replay, stale revisions, cross-tenant rejection,
permission coupling and invalidation of broken completion. A read-only check validated the live fresh
business's setup response through SDK 0.63.0 and recognized both existing POS accounts. Only the fresh
local project received the migration; archived original database/media volumes remain stopped.
Expo still reports six pre-existing dependency-version mismatches; none were upgraded for this slice.

## Automatic website link and photo storage

SDK 0.64.0 and migration `20261202180000_storefront_site_link.sql` remove the two manual steps a fresh
installation still needed: copying tenant/brand IDs to the storefront and creating the `product-media`
bucket. See [site link and media](../storefront/site-link-and-media.md) for behavior and limits.
Storefront now vendors 0.64.0.

API: TypeScript/lint, 572 unit tests, 59 authorization tests, build and the isolated `pnpm test:setup` pass.
Storefront: TypeScript/lint, 254 tests and build pass. On the fresh local project the migration was applied,
the existing completed shop was linked, the storefront served it without IDs, and a temporary image
was uploaded through the created bucket, read through the website and removed.

## Own accounts and one-time setup — December 2

Clerk was removed from the API and Admin Mobile. Every app now signs in with the platform's own accounts
(username; password for the app, PIN for tills), and an installation holds exactly one business, created
from either the POS or Admin Mobile with the setup code in `COMMERCE_SETUP_CODE`. Setup is five stages,
Business, Shop, Tills, Team, Review, and leaves stock for later. See
[ADR-045](../decisions/ADR-045-own-accounts-and-one-time-setup.md) and
[operational setup](../development/guided-shop-setup.md).

| Migration                                | Behavior                                                                  | SDK      |
| ---------------------------------------- | ------------------------------------------------------------------------- | -------- |
| `20261202200000_own_accounts.sql`        | Passwords, recovery codes, app sessions, sign-in throttling, one business | `0.65.0` |
| `20261202210000_single_setup_stages.sql` | Five stages, many tills, permanent finish, public installation phase      | `0.65.0` |

Both apps were tested end to end on new empty local databases: once creating the business on the POS
(English) and finishing on mobile, and once creating it on mobile (Arabic) and joining from the POS
(Arabic, dark). Checked: wrong setup code refused, a second business refused (409), stale saves from the
other app refused and reloaded, cashier and manager sign-in, a cashier refused app sign-in, and the
website linking itself to the new business.

Fixes found while testing: POS staff screens picked the server role by a `pos.*` permission that no role
has, so a manager added after setup would have received the Cashier role; the POS sign-in names were only
filled after someone opened Staff; a till started before the server was reachable never offered setup;
Arabic word spacing in the POS; missing accessible names on mobile text fields and switches.

The archived development database stays archived. The local hand-over database is a separate new empty
project; its setup code is in `.runtime/SETUP-CODE.txt`.

## Cashier/manager changes move the server role — December 3

Migration `20261203120000_pos_role_change_server_role.sql` replaces `staff_private.update_pos_login`: a POS role
change and the matching server role change happen together. No contract or SDK change. Covered by
`pnpm test:setup` (real Owner/Manager/Cashier roles) and `pnpm test:pos:auth:client` H11 (an already-issued
token gains and loses rights). Rules and limits are in
[ADR-045](../decisions/ADR-045-own-accounts-and-one-time-setup.md).

Migration `20261203130000_role_assignment_pos_role.sql` covers the other direction: `assign_role` and
`unassign_role` move `pos_role` with the person's `staff.manage` rights. Same two suites. Admin Mobile explains
`LAST_POS_ADMIN` in English and Arabic.

Migration `20261203170000_owner_role_removal_lock.sql`: Admin Mobile can now remove the built-in Manager and
Cashier roles, and the server refuses to remove Owner.

Migration `20261203180000_owner_only_actions.sql`: only an owner can give out Owner or suspend/deactivate an
owner, and the last active owner is always kept. Codes `OWNER_REQUIRED` and `LAST_OWNER`, explained in Admin
Mobile and the POS in English and Arabic. No SDK change.

Migration `20261203190000_owner_sign_in_reset.sql`: a manager can no longer reset an owner's PIN or app password.
Admin Mobile's My sign-in gained "Change till PIN", so a lone owner who forgets the PIN can replace it.

## Order confirmation, receipts and staying in step — December 3

| Migration                               | Behavior                                                                   | SDK      |
| --------------------------------------- | -------------------------------------------------------------------------- | -------- |
| `20261203150000_order_confirmation.sql` | Online orders are confirmed with the customer before they can be shipped   | `0.66.0` |
| `20261203160000_receipt_design.sql`     | One receipt design per business; order detail returns what a receipt needs | `0.66.0` |

**Confirmation:** a website order starts as placed. `confirmOrder` records the confirmation (same
permission as fulfilment, reported as `orders.canConfirm` in `/me/context`) and shipping an unconfirmed
order fails with `ORDER_NOT_CONFIRMED`. Cancelling stays allowed. Tracking has five steps: Order placed,
Confirmed, Being prepared, On its way, Delivered. POS and Admin Mobile list unconfirmed orders as "To
confirm".

**Receipts:** `BusinessSettings.receipt` holds the top and bottom lines (EN/AR), which lines appear and
whether tills print after each sale. Both apps edit it with a live preview. The old branch footer still
prints until the design has a bottom line. The printer connection belongs to each till.

**Staying in step:** lists in Admin Mobile (`useAsync` with `live`) and the POS (`useLiveRefresh`) reread
quietly while open and when the app comes back to the front; the POS also rereads business details and the
receipt design. The storefront swaps in the rebuilt page shortly after a visit (`KeepFresh`), because the
first visitor after a quiet period is otherwise served the previous copy. The order detail of a split
payment no longer reports cash received for card tenders.

Not verified: printing on a real thermal printer.

## Storefront-control audit fixes — December 7, SDK 0.68.0

A live audit of the POS Website desk and Admin Mobile's Storefront controls (isolated HTTP harness,
`tests/website-management-http`) found logic gaps; migration
`20261207120000_storefront_control_audit_fixes.sql` and SDK `0.68.0` fix them:

| Finding                                                                                    | Fix                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A fixed-amount sale bigger than an item's price (or a 100% sale) made the item free online | `catalog_private.effective_unit_price` only applies a sale whose result is above zero (cheaper items keep full price); `catalog_sales_percent_below_full` + `PercentBpSchema` max 9999; SDK `validateSaleForm` issue `percent_below_full`, `previewSalePrice` never shows 0, `saleSkipsPricesBelow` for the editor note |
| A brand-scoped "whole order" offer discounted other brands' items in a mixed cart          | `promotions_private.evaluate` uses only the brand's lines for the basis, the minimum and allocation                                                                                                                                                                                                                     |
| A code below its minimum returned `codeStatus: "valid"` with no saving and no message      | Quote returns `codeHint` (`minimum_not_met` with `shortByMinor`, or `no_eligible_items`); the Storefront code field explains it                                                                                                                                                                                         |
| POS and Admin Mobile silently overwrote each other's home-page saves                       | Update accepts `expectedUpdatedAt`; a stale save is refused `409 STOREFRONT_CONTENT_CHANGED`; both editors offer "Reload latest"                                                                                                                                                                                        |
| Neither app could see whether a product is on the website                                  | Product list/detail return `storefrontStatus`; POS Publication column/filter and mobile product rows use it; content pickers mark hidden products                                                                                                                                                                       |
| Delivery/COD editors opened the first brand by id, not the brand the website sells under   | Storefront settings return `isWebsiteBrand`; both apps open, sort and label that brand and warn when editing another                                                                                                                                                                                                    |
| The return window counted from placement, so slow deliveries lost return days              | Window counts from the latest fulfilment (else placement) in staff returns, website requests and tracking                                                                                                                                                                                                               |
| Sign-ups could not be removed                                                              | `DELETE /api/v1/subscribers/{id}` (`removeSubscriber`, `settings.manage`) in both apps                                                                                                                                                                                                                                  |

Client parity: the POS gained sale/offer overlap warnings (Admin Mobile's rules), photo thumbnails
(optional `COMMERCE_MEDIA_BASE_URL`), declining an approved return, and a confirmation that "Mark
completed" moves no stock or money (also in Admin Mobile). Left as owner decisions: whether codes may
stack on item sales, and whether a sale may target a draft collection.

## Cash drawer count per shift — December 8, SDK 0.69.0

The cashier counts the cash in a till's drawer before the first sale and again when ending the shift.
Reports compare the closing count with the cash the drawer should hold and flag a difference (over /
short). Modelled on the Modar cafe POS shift close. Migration `20261208120000_pos_cash_shifts.sql`, SDK
`0.69.0` (SHA-256 `235f55de476f3e1ff5a96ea5e0916ebeefb064942d2d89ddcc4575d59e739121`), vendored in all three
clients. Full design: [POS cash drawer](../pos/cash-drawer-shifts.md).

| Piece         | Where                                                                                                                                                                                         |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Table + rules | `public.pos_cash_shifts`, written only by `cash_drawer_private` functions (owner `cash_drawer_writer`, EXECUTE for `service_role`); one open shift per till                                   |
| HTTP          | `PUT /api/v1/pos/cash-shifts/{id}/open`, `PUT …/{id}/close`, `GET /api/v1/pos/cash-shifts/current?registerId=`, `GET /api/v1/reports/cash-shifts`                                             |
| SDK           | `openCashShift`, `closeCashShift`, `getCurrentCashShift`, `getCashShiftReport`; `registerId` (optional) on `createReturn` and `recordCustomerPayment`                                         |
| POS           | Count screen before selling (connected, offline-with-session and PIN-unlocked offline), "End shift" with a blind count, local SQLite copy synced when online, Reports → Cash drawer (EN + AR) |
| Admin Mobile  | Reports → Cash drawer (read only, EN + AR)                                                                                                                                                    |
| Tests         | `tests/pos/cash-shift-service.test.ts`, live `tests/cash-shifts-http` (isolated harness, `pnpm test:pos:cash-shifts:http`), POS store/gate/report tests, Admin Mobile report test             |

Expected cash = opening count + cash kept on this till's POS sales placed during the shift + cash paid on
customer balances at this till (online with `registerId`, or offline paydowns via
`offline_payment_ingestions.register_id`) − cash refunds settled for returns made at this till. It is
worked out when read, so offline sales synced later still count. `cash_drawer_private` was added to the
PostgREST exposed schemas (`supabase/config.toml`); a running local stack needs a restart to pick it up.

Not done: the migration is not applied to the real local shop DB (owner approval needed); returns and
balance payments recorded before this change, and by older clients, have no till and do not count.
Owner decisions: one shift per till (not per cashier), blind closing count, the server closing a stale
open shift "without a count" when the till opens a new one, and trusting the till's operator id.

## Cashier shifts and the business day — December 9, SDK 0.70.0

Owner decisions on the cash drawer (2026-12-09): a shift belongs to the **cashier account**, not the
till (as in the Modar cafe POS); the close stays **blind**; a forgotten shift is closed "not counted";
and a shift must end with the **business day**, whose start hour the owner picks in settings (a day is
the 24 hours from that hour, copied from Modar's "Business day starts at").

- Migration `20261209120000_cashier_shifts_business_day.sql`: `tenants.business_day_start_hour`
  (0–23, default 0) in the business settings read/write; `resolve_period` and the day buckets of the
  sales, insights and daily reports read business days; one open shift per cashier; expected cash by the
  cashier's own sales, balance payments and refunds; `businessDayEndsAt` / `overdue` on every shift; a
  new shift by the same cashier closes their forgotten one at its day end; report filter by cashier.
- SDK `0.70.0` (SHA-256 `744fb455dfffaae9f545f9c2b5ab92785f1e369ec9f41aedc11caef2f5d5a7c2`): `BusinessSettings.businessDayStartHour`, POS context
  `business.tenant.businessDayStartHour` / `timezone`, `CashShift.cashierMembershipId` / `cashierName` /
  `businessDayEndsAt` / `overdue`, `getCurrentCashShift(registerId, cashierMembershipId?)`,
  `getCashShiftReport({ cashierMembershipId })`. Vendored in all three clients.
- POS: the drawer gate follows the signed-in cashier; selling stops at the end of the business day until
  the cashier counts; local SQLite migration 27 (one open shift per cashier); Settings → Business "Business
  day starts at"; Cash drawer report by cashier with "Day ended, not closed"; report dates by business day.
- Admin Mobile: the same setting in Business settings, the cash drawer report by cashier with the overdue
  pill, and report presets by business day.
- Verification: API 601 unit tests, isolated cash-shift HTTP suite 8/8 (new C7 two cashiers on one till,
  C8 business day 06:00), POS 593, Admin Mobile 1051, Storefront 258; lint, typecheck and format clean.
- The migration needs applying to the shop database (owner approval). See
  [POS cash drawer](../pos/cash-drawer-shifts.md).

## Shift report, cash in/out, approvals, backups — December 9, SDK 0.71.0

Copied from the Modar cafe POS at the owner's request (2026-12-09). The live receipt page with the new
previews is **POS only**; Admin Mobile gets the parts that suit a manager away from the till.

- Migration `20261210120000_shift_report_cash_moves_approvals.sql`: a running **shift number** per
  business; `cash_shift_movements` (cash in / cash out with a reason, replay-safe, counted in the expected
  cash); a per-shift **summary** (sales and refunds by method, net, discounts, items, counts);
  `tenants.cashier_discount_limit_percent` (default 100 = no limit) and `require_refund_approval`; one-use
  **manager approvals** (`record_pos_approval`, `use_pos_approval`, lock after repeated wrong passwords);
  backup settings and `backup_runs`; payroll `leave_grace_minutes` / leave deduction per hour.
- API: `POST /v1/pos/approvals` (a manager's username + their ADR-042 override password; needs
  promotions.manage for discounts, payments.refund for refunds; never the cashier themself); sales and
  returns carry `approvalId` and are refused above the limit without one; `PUT
/v1/pos/cash-shifts/{id}/movements/{movementId}`; `POST /v1/attendance/clock-out-all`; `GET/POST
/v1/settings/backups` (a `pg_dump` of the local database into the chosen folder, keep last N, daily
  automatic run from `instrumentation.ts`; `BACKUP_SCHEDULER=off` turns it off, `DATABASE_BACKUP_CONTAINER`
  names the database container). Receipt design gains `showTaxLines` / `taxRatePercent` (VAT inside the
  total).
- SDK `0.71.0` (SHA-256 `932b88efa9ef616bf9acfd1562d9ead3f64af380bf4dc80f0c3471176dcd04a8`):
  `recordCashMovement`, `requestPosApproval`, `clockOutAll`, `getBackupStatus`, `runBackup`, and the new
  fields. Vendored in all three clients.
- POS: "Cash in / out" beside "End shift" (saved on the till first, local SQLite migration 28, sent
  between the opening and the closing); the end-of-shift report prints by itself when a printer is set,
  and can be reprinted from the Cash drawer report (`#` shift number shown); "Clock out everyone" when
  ending a shift; manager approval dialog for a big discount or a return; Settings → Business discount
  limit and refund approval; Settings → Backups & logs (folder, copies to keep, back up now, history,
  "Export logs" support file without secrets); payroll leave grace and deduction per hour; tap sound
  (Settings → Appearance); receipt page shows a live sale or shift-report preview and the VAT lines option.
- Admin Mobile: cash drawer report with shift number, cash in/out lines and the shift summary; Business
  settings discount limit and refund approval; payroll leave grace, deduction per hour and the deduction
  in each row and the totals. No receipt page.
- Verification: API 610 unit tests (approvals 6, backups 3), isolated cash-shift HTTP suite 9/9 (new C2b
  cash in/out with replay and summary), POS 601, Admin Mobile 1051, Storefront 258; lint, typecheck and
  format clean. Not tried yet: a real printer, a real backup run against the shop database.
- Both December 9 migrations need applying to the shop database (owner approval, backup first).

## Shop licence: machine code and activation key — December 9, SDK 0.72.0

Owner decision (2026-12-09): license each shop the Modar way, but as a separate product that never
intersects with Modar. Full design: [ADR-046](../decisions/ADR-046-shop-licence-activation-key.md).

- API: `src/licensing/` (machine code of the API's computer, Ed25519 key check, `.data/license.json`), root
  `proxy.ts` in front of every call (403 `LICENSE_REQUIRED` until activated; read-only 403
  `LICENSE_EXPIRED` after the end date), `GET/POST /api/v1/license`. Setup takes `activationKey` instead of
  the setup code and saves it; `COMMERCE_SETUP_CODE` is no longer read. No migration.
- Key tools: `tools/license-keygen.mjs` (run once on 2026-12-09; never again) and `tools/license-gen.mjs
<MACHINE-CODE> "<shop>" [--exp YYYY-MM-DD | --days N]`; private key and the issued-keys log in the
  git-ignored `tools/keys/`.
- SDK `0.72.0` (SHA-256 `4a504d8a3d2096cb63784aeb07613624af819f39ff8d990fbc2bcd94701ffc8d`):
  `getLicenseStatus`, `activateLicense`, `LicenseStatus`, `CreateBusinessRequest.activationKey`. Vendored in
  all three clients.
- POS: machine code + key in the first setup step; full-screen activation when an installed shop has no
  key; amber/red licence banner with a renewal box; Settings → Licence; the offline outbox retries sales
  refused for licence reasons.
- Admin Mobile: machine code + key in its first setup step; "not activated, use the POS" screen when signed
  out; licence notice on Home; licence rows in Business settings.
- Verification: API 618 unit tests (licence 9), POS 608, Admin Mobile 1054, Storefront 258; lint, typecheck
  and format clean. Live API: licence status, refusals and a rejected fake key checked by hand.

## December 10 to 14, SDK 0.73.0 to 0.79.0

| SDK      | What it added                                                                                                                                                       |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0.73.0` | Arabic text boxes: `siteText.ar` and `storefront_translations`. A new customer-facing name needs an entity type in the contract and in `TRANSLATION_FIELDS`         |
| `0.74.0` | `deleteStaff`: erased when the person has no history, hidden (`removed_at`) when they do. POS Staff became one page (Team, Attendance, Payroll)                     |
| `0.75.0` | `arabicWebsite` switch in the site text, **off by default**                                                                                                         |
| `0.76.0` | Phone alerts for new website orders (`PUT/DELETE /me/push-device`), used by Admin Mobile with scanning, fast lists, offline notice, cached photos and device unlock |
| `0.77.0` | Home page promise boxes: wording, show/hide, and automatic hiding when cash on delivery or returns are off                                                          |
| `0.78.0` | Split refunds: one refund per original payment (`refunds`, `REFUND_EXCEEDS_PAID`)                                                                                   |
| `0.79.0` | The role audit fixes below                                                                                                                                          |

Also in this period, without a contract change: the instant-discount limit now covers managers (only the
protected Owner role is exempt); POS Save buttons appear only after a change (`src/renderer/shell/SaveBar.tsx`);
Admin Mobile asks for Face ID by itself and has a lint rule against text outside `<Text>`.

## Role audit fixes — December 14, SDK 0.79.0

On December 13 the shop was used as a customer, a cashier, a manager and the owner on a separate copy.
This slice fixes what that found. SDK `0.79.0` (SHA-256 `03e072723b973685fed15184f0073e75675a357669d85b4f72fc19da985eba88`) is vendored in all three apps.
Server code is in `src/shop-operations/` and `src/contracts/management/shop-operations.ts`.

**Broken before, works now**

| Problem                                                        | Fix                                                                                                                                                                                                         |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Supplier purchases could not be recorded in any app            | The till asked for too many products at once, **and** the database role `suppliers_writer` lacked two permissions, so every purchase ended in a server error. Both fixed; receiving history is newest first |
| A cashier could never do a return, even with a manager present | The cashier starts it; a manager approves with their PIN                                                                                                                                                    |
| Payroll charged a full month for any dates                     | Share of the month by day, from `employed_from`; people who left are not paid after leaving                                                                                                                 |
| A parcel the customer refused could not be recorded            | `POST /orders/{id}/delivery-refused` closes the order, cancels the cash due and returns the items to stock unless told not to                                                                               |
| Items bought on instalments could not be returned              | The returned value first comes off the balance (`customer_debt_credits`), the rest is refunded                                                                                                              |
| A failed scan spoiled the next one                             | The box clears and the till names the unknown code                                                                                                                                                          |
| The next person landed on the last person's page               | Signing out always returns to the first page that person may open                                                                                                                                           |
| "Net sales" ignored refunds                                    | Sales after refunds, in the POS and Admin Mobile                                                                                                                                                            |

**Protecting money:** cash out is limited to what the drawer holds and can be undone; closing the window with an
unsaved amount asks first; vouchers and instant discounts count together against the limit; an approval covers
only the amount the manager saw; `GET /reports/activity` lists refunds, approvals, cash movements, drawer
differences, price, settings and staff changes from all devices; phones with report access get one alert for a
drawer that does not match and one end-of-day summary.

**Saving time:** receive a whole delivery at once (`POST /inventory/receipts/bulk`), find products that never had
stock (`GET /inventory/unstocked`), past sales with receipt reprint, named held carts, expenses, courier and
tracking number, a till sign-in for existing staff, reasons for stock corrections, grouped report tabs,
and one request for many product details (`GET /products/details`) so a till with a big catalogue opens quickly.

**Website:** delivery time and return days on the product page, size guide beside the size, search that forgives
small typing mistakes, cancelling an unconfirmed order, courier details on the tracking page, and clear wording for
orders that came back.

Not changed on purpose (owner decisions): see [what to do next](handover.md#7-what-to-do-next).

## Shift length and shifts per day — December 14, SDK 0.80.0

Settings → Business (POS and Admin Mobile) now has "Shift length" and "Shifts per day" next to the start of the
business day. Migration `20261218120000`, SDK SHA-256
`04dd62bd63e54942575fae32ddda4000f2c6c4b491f902d27ed3a90396440820`, vendored in the POS and Admin Mobile; the
Storefront stays on `0.79.0` because nothing it uses changed. Rules and limits:
[cash drawer shifts](../pos/cash-drawer-shifts.md#since-0800-shift-length-and-shifts-per-day).
