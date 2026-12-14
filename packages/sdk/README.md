# @shifted/clothing-commerce-sdk 0.80.0

0.80.0 (shift length and shifts per day, migration `20261218120000`): business settings and the POS context carry
`shiftDurationHours` (1-23, null = until the business day ends) and `oneShiftPerDay`; a cash shift carries `endsAt`
and `overdue` follows it; `getCurrentCashShift` also answers `endedToday`.

0.79.0 (role audit fixes, migration `20261217120000`): `refuseDelivery`, `setOrderShipment`, `listExpenses`,
`recordExpense`, `removeExpense`, `getActivityReport`, `receiveInventoryMany`, `listUnstockedVariants`,
`listProductDetails`, `listPosApprovers`, `addPosLogin` and the public `cancelStorefrontOrder`. Order detail carries
`deliveryRefused`; returns carry what comes off the customer's balance.

0.78.0 (migration `20261216120000`): returns list one refund per original payment (`refunds`), settled with `payments`.
0.77.0 (migration `20261215120000`): home page promise boxes in the site text; public delivery options say whether
cash on delivery is on. 0.76.0: `registerPushDevice` and `unregisterPushDevice` for new-order alerts.
0.75.0: `isArabicWebsiteOn`, the owner's Arabic website switch (off by default). 0.74.0: `deleteStaff`.
0.73.0: `siteText.ar`, `TRANSLATION_FIELDS`, `translateProduct`, `translateNamed`. 0.72.0: `getLicenseStatus`,
`activateLicense`. 0.71.0: `recordCashMovement`, `requestPosApproval`, `clockOutAll`, `getBackupStatus`, `runBackup`.

0.70.0 (cashier shifts and the business day, migration `20261209120000`): a cash drawer shift belongs to
the cashier who opened it, not the till. `CashShift` gains `cashierMembershipId`, `cashierName`,
`businessDayEndsAt` and `overdue` (still open after its business day ended); expected cash counts the
cashier's own cash sales, balances and refunds at any till. `getCurrentCashShift(registerId,
cashierMembershipId?)` returns the cashier's open shift; `getCashShiftReport` accepts `cashierMembershipId`.
The business settings gain `businessDayStartHour` (0-23; a day is the 24 hours from that hour) and every
report reads whole business days. `getPosContext()` returns `business.tenant.businessDayStartHour` and
`timezone`.

0.69.0 (till cash drawer count, migration `20261208120000`): `openCashShift(shiftId, { registerId,
openedAt, openingCashMinor, operatorMembershipId?, note? })` and `closeCashShift(shiftId, { registerId,
closedAt, countedCashMinor, ... })` record the counted drawer at the start and end of a till's shift (the
till makes the id and times, so offline shifts are sent later; the same request again replays). Both return
a `CashShift` with `expectedCashMinor` (opening + cash sales + cash taken for customer balances - cash
refunds at that till) and `differenceMinor` (counted - expected: positive over, negative short).
`getCurrentCashShift(registerId)` and `getCashShiftReport({ startDate, endDate, registerId? })`
(reports.read). `createReturn` and `recordCustomerPayment` accept an optional `registerId` so cash handed
back or taken at a till counts toward that till's drawer.

0.68.0 (storefront-control audit, migration `20261207120000`): product list/detail carry `storefrontStatus`
(on the website or not); quotes carry an optional `codeHint` (`minimum_not_met` with `shortByMinor`, or
`no_eligible_items`) when a real code did not apply; `updateStorefrontContent` accepts `expectedUpdatedAt`
(409 `STOREFRONT_CONTENT_CHANGED` when another app saved meanwhile; `buildContentRequest(form, loadedUpdatedAt)`);
`removeSubscriber(id)` (settings.manage); storefront settings carry `isWebsiteBrand` (the brand the website
sells under, so editors open on it); item sales are capped below 100% (`percent_below_full` form issue)
and never make an item free (`previewSalePrice` keeps the list price, `saleSkipsPricesBelow`). Server rules
changed in the same migration: brand-scoped offers price only their brand's lines; the return window starts
at the last delivery of an online order.

0.67.0 adds the product lifecycle report (migration `20261206120000`): `listProductLifecycle({ search,
status, limit, cursor })` lists every product with stock, units sold and last activity, and
`getProductLifecycle(productId, { limit })` returns the product, its sizes, a summary and a newest-first
timeline (created, stock received/adjusted/moved, sold with cashier and order, cancelled, shipped,
returned, put on sale, published, archived). Needs `reports.read`. Admin Mobile and POS vendor 0.67.0;
Storefront stays on 0.66.0 (additive change).

0.66.0 adds `confirmOrder({ orderId, idempotencyKey })` with `confirmedAt` on online orders,
`orders.canConfirm` and the `placed` tracking stage (shipping an unconfirmed order fails with
`ORDER_NOT_CONFIRMED`), the receipt design (`ReceiptDesignSchema`, `BusinessSettings.receipt`,
`updateBusinessSettings({ receipt })`, POS context) and `OrderDetailResponse.sale` for reprints.

0.65.0 replaces Clerk with the platform's own accounts and makes setup one-time
([ADR-045](../../docs/decisions/ADR-045-own-accounts-and-one-time-setup.md)):

- Public: `getInstallationSetup()` (`new` / `in_progress` / `completed`), `createBusiness(...)` with the
  installation's setup code, owner username, password and PIN (replaces the 0.62.0 Clerk form),
  `login({ username, password })`, `logout()` and `recoverAccount({ username, recoveryCode, newPassword })`.
- Tenant: `changePassword`, `createRecoveryCode` and `setStaffPassword` (give, reset or remove a team
  member's Admin Mobile password).
- Setup: `getShopSetup` / `saveShopSetupStep` / `completeShopSetup` now use five stages (business, shop,
  tills, team, review), many tills and no stock step.

The client takes the session token through `getToken`; the SDK never stores a session. All three
clients vendor 0.66.0.

0.63.0 adds tenant-scoped `getShopSetup`, `saveShopSetupStep` and `completeShopSetup` for the guided
operational setup flow. Saved choices resume across devices; actual stock/location/till/account
readiness is checked by the API. Organization steps reuse canonical settings transactions with
idempotent replay. Completion requires a usable till and properly scoped POS accounts; no PIN or
credential material is returned. `stockPlan: "empty"` records an explicit decision to add stock later.
Existing staff and opening-stock SDK methods remain the authoritative writes for those domains.

0.62.0 adds identity-scoped `getBusinessSetupStatus()` and `createBusiness({ businessName, ownerName,
currency, timezone, locale, countryCode, idempotencyKey })`. Required a verified Clerk session (superseded in 0.65.0) and
no tenant header. A new account can explicitly create a new business and its first owner; existing
memberships are ineligible. Exact retries reuse the same key and intent. See
[ADR-044](../../docs/decisions/ADR-044-first-business-self-service.md). Admin Mobile vendors this
addition; earlier client pins remain compatible with the additive contract.

0.64.0 adds the public `getStorefrontSite()`: the shop this installation's website serves, or null until
shop setup is completed (migration `20261202180000`). See
[website link and photo storage](../../docs/storefront/site-link-and-media.md).

**Current source version: 0.70.0, reviewed on 2026-12-09.** Admin Mobile and POS vendor 0.70.0;
Storefront vendors 0.70.0. See [consumption and packaging](../../docs/sdk/consumption.md) and
[recent platform work](../../docs/platform/recent-work.md) for the actual pins, latest contract
additions, migration dependencies, and verification scope.

0.61.0 adds the business low-stock threshold to settings/inventory and the insights default.
Current contract additions also include customer payment/reminder methods, mixed-brand orders,
cashier discounts, daily/insights/profitability reports, and hero layout/product selection.
Product reactivation uses the existing `setProductStatus` method and needs the December 2
database migration, not a new SDK method. The POS override-password schema follows the current
minimum-four-character policy.

This file also retains earlier additions below; their version labels identify when a capability
arrived, not the current package pin or current offline scope. ADR-042 section 13 supersedes the
earlier channel-stock/per-till-grant/offline-return model. POS authentication is defined by ADR-043.

## Earlier contract additions

Version 0.30.0 adds `createStaffWithoutLogin`, payroll-cycle settings/due/payment methods,
`getPosAvailability(registerId)`, optional team `membershipId` on signed offline attendance
commands, and the `applied` attendance response status. The packed artifact is produced by
`pnpm sdk:pack` and vendored into the POS. Register availability requires the same scoped selling
permissions as a POS sale; it does not require the cashier to hold management `inventory.read`.

Version 0.19.0 adds supplier purchase money, standalone due-settlement payments, server-computed
dues, and payment-reminder CRUD. `recordSupplierPurchase` atomically records one multi-line clothing
variant receipt plus immutable minor-unit supplier cost facts. Those costs are AP/history data only;
they do not establish inventory valuation, FIFO/weighted costing, or COGS. Purchases use the tenant
default currency, payments cannot create supplier credit, and purchase history presents standalone
payments oldest-first without canonically allocating a payment to an invoice.

Version 0.12.1 adds optional `getContext().access.promotions` UI guidance with independent
`{ canRead, canManage }` booleans derived from effective tenant-wide `promotions.read` and
`promotions.manage` grants. The guidance does not authorize an operation; Promotion endpoints still
enforce permissions and scope server-side. The field is optional so payloads from older API deployments
remain parseable.

Version 0.12.0 added Storefront/POS quote operations, optional promotion-code sale intent, and
tenant-scoped Promotion and code management methods. Pricing and eligibility remain server-authoritative.

Version 0.11.0 adds the tenant-scoped staff **assignment catalogs**:
`listAssignableStaffRoles()` and `listAssignableStaffScopes()`. These are the canonical source of the
`roleId` and `accessScopeId` values `assignStaffRole` accepts — do not derive selectable options from
assignments other staff already hold, which returns nothing on a fresh tenant and silently hides
valid-but-unused roles and scopes. Both require a tenant-wide `staff.manage` grant, are read-only
(they create and edit nothing), return the common `{ items, pageInfo }` envelope ordered by name, and
list only the caller's own tenant. The role catalog omits any role carrying a permission the caller
does not already hold tenant-wide; `assignStaffRole` still re-checks that server-side and remains
authoritative. Access scopes are not caller-filtered because a scope only narrows where a role's
permissions apply; explicit scopes carry their existing brand/branch/warehouse/inventory-location
targets with the display name read from the referenced record.

Version 0.10.0 added tenant-scoped `listStaff`, `findEligibleStaffIdentitiesByEmail`,
`getStaffMember`, `createStaff`, `updateStaffStatus`, `assignStaffRole` and `unassignStaffRole`.
Staff mutations take `idempotencyKey`. `findEligibleStaffIdentitiesByEmail({ email })` is an exact
email confirmation lookup, not a directory search, and returns an explicit `0..N` list: with more
than one item the client MUST require explicit selection and MUST NOT silently choose one.
`getContext().access.staff` optionally exposes `{ canRead, canManage }` as UI guidance only.

Version 0.9.0 added tenant-scoped `listSuppliers`, `getSupplier`, `createSupplier`, `updateSupplier`
and `listSupplierReceipts`. Supplier mutations take `idempotencyKey`; update also takes
`supplierId`. Use `updateSupplier({ supplierId, status: "inactive", idempotencyKey })` to deactivate
and `status: "active"` to reactivate. Receipt history also respects `inventory.read` scope.
`receiveInventory` accepts optional `supplierId` and `supplierReference`, preserving existing callers.

Website/POS stock channels (ADR-042, SDK 0.32.0): `getInventoryChannels({ inventoryLocationId })`,
`initializeInventoryChannels({ inventoryLocationId, idempotencyKey })` and
`allocateInventoryChannels({ inventoryLocationId, reason, lines, idempotencyKey })`, where each line is
`{ variantId, websiteQuantity, posQuantity, expectedBalanceVersion? }`. Reads need `inventory.read` and
changes need `inventory.adjust` over the location. See `docs/inventory/inventory-channels.md`.
`getContext().access.suppliers` optionally exposes `{ canRead, canManage }` as UI guidance only.
The canonical API enforces every permission, scope, lifecycle rule and idempotency decision.

Offline POS scope (ADR-042, SDK 0.33.0):

- `createOfflineBootstrap` takes an optional `closePreviousGrant: { offlineGrantId, finalSaleOrdinal }` and
  returns `stockGrant` (null at a legacy location), `voucherGrants` and `overrideRoster`.
- Offline sale commands may carry `voucher` (with an optional one-use `adminAssertion`); offline return commands
  may carry `adminAssertion`; return grants report `requiresAdminCredentials`.
- `ingestOfflineCustomer` (`canonicalizeOfflineCustomerCommand` for signing): a new customer captured offline.
- `setPosOverridePassword` (self, re-enter username + PIN) and `clearStaffOverridePassword` (staff.manage).
- Voucher channel policies: `getPromotionChannelPolicies`, `upsertPromotionChannelPolicy`,
  `upsertPromotionCodeChannelLimit`, and the `listOfflineVoucherExceptions` report.

Offline PIN v2 (SDK 0.38.0): `enrollOfflinePin({ deviceId, registerId, idempotencyKey })` (no PIN is sent; the till
seals a device-bound verifier itself) and `revokeOfflinePinEnrollments({ membershipId?, deviceId?, reason,
idempotencyKey })`. Bootstraps carry `offlinePinAuthorizations`; `staffRoster` is retired and `setStaffOfflinePin` answers
`409 OFFLINE_PIN_REENROLLMENT_REQUIRED`. See `docs/pos/offline-pin-v2.md`.

SDK 0.39.0 (breaking for this one call): `enrollOfflinePin` requires `stepUp: { username, pin }` — the caller's
OWN POS sign-in credential, re-verified by the server in the same request (freshness does not rely on token age).
Same-PIN model: the POS calls it from its main process right after a successful sign-in, and the offline unlock
PIN is that sign-in PIN; nothing derived from it is stored server-side. The server answers `409 OFFLINE_PIN_DISABLED`
unless `POS_OFFLINE_PIN_V2=enabled`, and `401 OFFLINE_PIN_STEP_UP_FAILED` for a wrong or foreign credential.

SDK 0.41.0 (ADR-043 §5.1, additive): `OfflineSaleCommand` gains optional `unlockedByMembershipId` — the person
operating the till when the sale was accepted, stamped by the till's main process and covered by the device
signature. Omitted ⇒ canonical form unchanged. The server verifies it against that device's PIN enrollments at
acceptance time, records the attribution, and reports `OFFLINE_OPERATOR_UNVERIFIED` /
`OFFLINE_OPERATOR_CHANGED_BEFORE_SYNC` as `sync_integrity` sync conflicts. Deploy the server before tills send it.

SDK 0.54.0 (additive, migration `20261126130000`): **delivered + cash collected** for online
cash-on-delivery orders. Tenant client `collectOrderPayment({ orderId, idempotencyKey })` (orders.fulfill on
the order brand; every line must be shipped → else 409 `ORDER_NOT_FULLY_SHIPPED`; cancelled → 409
`ORDER_CANCELLED`; POS → 409 `ORDER_CHANNEL_UNSUPPORTED`). It captures the payment (who/when), so tracking
reaches Delivered and online returns become refundable. `OrderSummary.paymentStatus` (online orders),
`PaymentSummary.capturedAt`, and `/me/context` `access.orders.canCollect`. Reporting net sales now exclude
delivery fees (migration `20261126120000`).
SDK 0.61.0 (additive, migration `20261201130000`): **low-stock threshold.** `BusinessSettings.lowStockThreshold`
(1-1000, default 5) is the tenant-wide running-low threshold; set it with `updateBusinessSettings({
lowStockThreshold })` (settings.manage). `listInventory` responses carry the same `lowStockThreshold` next to
`items`/`pageInfo` (no settings.read needed) so stock screens can flag 0 = out, 1…threshold = low.
`getInsightsReport` without `lowStockThreshold` now uses the saved setting (was a fixed 3).
SDK 0.60.0 (additive, migration `20261129150000`): **admin-picked hero product.** The storefront content
hero gains `featuredProductId`, `featuredMediaId` (one of that product's photos; null = main photo),
`featuredLabel` (name-tag text; null = product name) and `featuredShowPrice` (default true). Each key
omitted from `updateStorefrontContent` keeps the saved value. The public hero returns `featuredProduct`
(the published product, or null when unset/not visible) plus the same three display fields.
`StorefrontContentForm` gains `heroProductId`, `heroProductMediaId`, `heroProductLabel`,
`heroProductShowPrice`.
SDK 0.59.0 (additive, migrations `20261129120000`, `20261129130000`, `20261129140000`):
**cashier discount, hero layout, sales per day.**

- `createPosSale` and `posQuote` accept `manualDiscount` — `{ kind: "percentage", percentBp }` (1..10000
  basis points) or `{ kind: "fixed_amount", amountMinor }`, optional `reason` — taken off what is left after
  any promotion/voucher. The server derives the amount (percentage rounds down; a discount that is zero or
  above the amount due is refused with 422 `MANUAL_DISCOUNT_OUT_OF_RANGE`); `PosQuoteResponse` gains
  `manualDiscountMinor` (defaults to 0 against older APIs) and `totalMinor` is net of both discounts. The
  discount is stored in `order_manual_discounts` and spread over the lines in `order_line_adjustments`
  (`source = 'manual'`), so returns refund the net paid amount and every report counts it. Connected
  sales only (the POS offers it only while selling connected); it is part of the sale's replay fingerprint.
- Storefront hero gains `layout` (`"split"` = copy + featured product, the default; `"full_image"` = one
  edge-to-edge picture with the copy on top) and an optional portrait `mobileImage` for phones, in both
  `StorefrontContent.hero` and the public `PublicStorefrontHero`. An update that omits them keeps the saved
  values. The shared form helpers carry both fields and require an image for the full-screen layout.
- `getDailySalesReport({ startDate, endDate })` (`GET /api/v1/reports/daily-sales`, reports.read, max 366
  days): one row per tenant-local day — orders (till / website), units sold, gross / discounts / net,
  delivery fees, average order, estimated profit, returns and refunds booked that day, named customers,
  busiest hour, first / last sale, payments by method and the top 5 items. Days without sales are zero rows.
- Catalog writes now map a raw unique violation (e.g. a second size without options) to 409
  `VARIANT_OPTIONS_CONFLICT` / `SKU_CONFLICT` instead of a 500.
  SDK 0.58.0 (additive, migration `20261128170000`): **mixed-brand orders**. A POS sale, staff-created order
  or storefront checkout may mix brands, and branch brand carriage no longer gates a sale (`CROSS_BRAND_ORDER`
  and `BRAND_NOT_AVAILABLE_AT_BRANCH` are retired, never raised). Each order line keeps its own product brand;
  `Order.brandId` is the home brand. `SalesReportItem.itemsSold` (brand view): units sold per brand, with
  each line attributed to its own brand.
  SDK 0.57.0 (additive, migration `20261128150000`): **customer balances**. `recordCustomerPayment` takes an
  optional `method` (`cash`/`card`/`instapay`/`wallet`) and `CustomerPayment.method` is returned (null =
  not recorded: older payments and offline-till paydowns). `CustomerDue` gains `lastPaymentAt`,
  `nextDueDate` and `isOverdue`. New tenant client calls `listCustomerReminders({ customerId?, status?,
dueOnly? })` (orders.read) and `createCustomerReminder` / `updateCustomerReminder` (incl. `status: "done"`
  and `lastRemindedAt`) / `deleteCustomerReminder` (payments.capture); pending reminders close automatically
  when the balance is paid off. Insights gain `customerPaymentMethods` (balance payments in the period by
  method). **One customer per phone**: same-phone customers were merged (orders, debts and payments moved to
  one surviving customer); later inserts with a known phone become hidden aliases, lists show the survivor
  only, and an alias id passed to `getCustomer` / `listCustomerOrders` / payments resolves to the survivor.
  SDK 0.56.0 (additive, migration `20261128120000`): **business insights report** — tenant client
  `getInsightsReport({ startDate, endDate, lowStockThreshold? })` (reports.read): payments by method, sales by
  tenant-local hour and ISO weekday, sales by category, estimated gross profit (current unit costs; uncosted
  lines reported separately), new/returning/walk-in and top customers, website order progress and cash awaiting
  collection, cancellations, current stock health (in stock / out / running low) and stock value at price and
  cost, and current customer/supplier balances plus period supplier purchases and payments.
  SDK 0.55.0 (additive, migrations `20261127120000`, `20261127130000`): **channel order numbers** — new
  online orders are numbered `O-1`, `O-2`, … and POS orders `P-1`, `P-2`, … (separate counters; existing orders keep
  their numbers; storefront tracking also accepts the bare digits of an O-number). _Superseded by migration `20261201120000` (no contract change): POS orders are now `11`, `12`, … `19`, `110`, … and online orders `21`, `22`, … `29`, `210`, … (channel digit + counter); all existing orders were renumbered by placed date so every order follows one scheme._ **Item profitability report**:
  tenant client `getProfitabilityReport({ limit?, cursor? })` (reports.read) — per non-archived item and active
  price currency: `sellingPriceMinor`, `unitCostMinor`, `profitMinor` (price − cost) and `marginBasisPoints`
  (profit / price × 10 000); cost/profit/margin are null when no unit cost is recorded. Current state, no period.

SDK 0.53.0 (additive, migration `20261124130000`): collection covers and category images
(`createCatalogImageIntent`, `setCollectionImage`, `setCategoryImage`; `image` on management summaries,
`PublicCategory.image`, `PublicCollectionDetail.cover`) and product photo editing (`listProductMedia`,
`updateProductMedia`, `reorderProductMedia`). Photo registration now requires the path its upload intent
issued. See [website images and photos](../../docs/catalog/website-images-and-photos.md).

SDK 0.52.0 (additive, migration `20261124120000`): editable **site text** — every piece of website copy
outside the catalog and the hero. Tenant client `getStorefrontSiteText` / `updateStorefrontSiteText`
(`catalog.author`); public `getPublicStorefrontSiteText({ tenantId })`. The module `site-text` exports the
shared editor definition (`SITE_TEXT_GROUPS`, `SITE_TEXT_FIELDS` with EN/AR labels), the built-in copy,
`resolveSiteText`, `parseSiteTextBody` and the form helpers used by Admin Mobile and the POS. See
[storefront site text](../../docs/catalog/storefront-site-text.md).

SDK 0.51.0 (additive, no migration): `OrderSummary` (from `listOrders`) gains `fulfillmentStatus`
(`unfulfilled` | `partially_fulfilled` | `fulfilled`, same rule as order detail) and the queue contact
`customerName`, `customerPhone`, `deliveryCity` from the order's own snapshots, so fulfilment queues no longer
read every order's detail. Order detail lines gain readable `variantName` and `optionSummary` ("S · White"),
so staff see what to pick. All optional: older servers omit them. New message helper
`orderShippedMessage` (EN/AR) replaces the confirmation once an order has shipped.

SDK 0.50.0 (additive; needs migration `20261120100000_catalog_vendors`): shop by brand. A **vendor** is
the label a product is made by (Zara, Polo, H&M, a local label), shown as "Brand" in the apps; it is not
the tenant's own `brands`. Management (`catalog.author`, tenant-wide): `listVendors`, `createVendor`,
`updateVendor`, `setVendorStatus` (active/archived), `setProductVendor({ productId, vendorId | null })`;
product detail gains `vendorId`. Public: `listStorefrontVendors({ tenantId })` → active vendors with
publicly visible products and `productCount`; published products gain `vendor: { id, slug, name } | null`.

SDK 0.49.0 (additive; needs migration `20261119210000_storefront_return_policy`):
`getStorefrontReturnPolicy({ tenantId })` (public) → `{ acceptingReturns, windowDays }`, the tenant's
admin-editable return window (Settings → Returns) for website copy; `windowDays: null` = no limit or not
accepting.

SDK 0.48.0 (additive; needs migration `20261119200000_storefront_tracking_and_return_requests`): after
purchase — order tracking, customer return requests, click-to-chat confirmation messages.

- `trackStorefrontOrder({ tenantId, brandId?, orderReference, phone })` (public) → the order's `stage`
  (`confirmed` / `partially_shipped` / `shipped` / `delivered` / `cancelled`), lines with readable option
  names and shipped/returned/returnable quantities, totals, first name + city, and whether returns are
  open. A wrong number and a wrong phone both give `ORDER_NOT_FOUND` (404); 8 misses for one order
  number in 15 minutes give `TOO_MANY_ATTEMPTS` (429).
- `requestStorefrontReturn({ ...lookup, preference?, note?, lines: [{ lineNumber, quantity, reason }] })`
  (public) → `{ reference: "1042-R1", status: "requested" }`. Moves no stock or money. Refusals:
  `RETURNS_DISABLED`, `ORDER_CANCELLED`, `RETURN_WINDOW_EXPIRED`, `NOT_YET_DELIVERED`, `NOTHING_TO_RETURN`
  (422), `RETURN_QUANTITY_EXCEEDED` (409).
- Management: `listReturnRequests({ status?, orderId?, limit? })` (`returns.read`, default open) and
  `updateReturnRequestStatus({ requestId, status, note?, idempotencyKey })` (`returns.create`):
  requested → approved | declined, approved → completed | declined.
- Messages (no network): `orderConfirmationMessage`, `customerOrderConfirmMessage` (EN/AR),
  `whatsAppLink(phone, text)`, `smsLink(phone, text)`, `whatsAppNumber(phone)`.

SDK 0.47.0 (additive; needs migration `20261119160000_storefront_subscribers`): email sign-ups.

- `subscribeToStorefront({ tenantId, brandId?, email, source? })` (public) → `{ subscribed: true }`, the
  same whether or not the address was already listed; `STOREFRONT_UNAVAILABLE` (404) for an inactive
  tenant/brand.
- Management: `listSubscribers({ limit? })` → `{ subscribers: [{ id, email, brandId, source, createdAt }],
total }`, newest first (`orders.read`).

SDK 0.46.0 (additive; needs migration `20261119150000_storefront_size_guides_best_sellers`): size guides,
"few left" and best sellers for the Storefront.

- Public products gain `sizeGuide` (`{ title, unit, columns, rows: [{ size, values }], note }` or null — the
  nearest category's guide) and variants gain `lowStock` (1–3 units left). Both optional in the schema.
- `listStorefrontBestSellers({ tenantId, brandId?, days?, limit? })` (public) → `{ productIds }`, best first.
- Management: `setCategorySizeGuide({ categoryId, sizeGuide | null, idempotencyKey })`; `listCategories`
  rows include `sizeGuide`. `SizeGuide` / `SizeGuideSchema` are exported.

SDK 0.45.0 (additive; needs migration `20261119130000_storefront_delivery_fees`): delivery fees per area.

- `getStorefrontDeliveryOptions({ tenantId, brandId })` (public) → active zones (`code`, `name`, `feeMinor`)
  and `freeDeliveryThresholdMinor`. Empty zones = free delivery, no zone needed.
- `quote` accepts `zoneCode`; the response gains `delivery` (`required`, `feeMinor` — null until a zone is
  chosen, `zone`, `freeDeliveryThresholdMinor`, `freeApplied`). `totalMinor` includes a known fee.
- `checkout`: `delivery.zoneCode` is required when the brand has zones (`DELIVERY_ZONE_UNAVAILABLE`
  otherwise); `expectedTotalMinor` includes the fee; the result adds `deliveryFeeMinor` and `deliveryZone`.
- Orders: list items gain `deliveryFeeMinor`; online order detail `commerce.deliveryFeeMinor` (the fee is included in `totalMinor`).
- Settings: `getStorefrontDeliverySettings(brandId)` / `updateStorefrontDeliverySettings({ brandId,
idempotencyKey, freeDeliveryThresholdMinor, zones })` (replace-all; settings.read / settings.manage).

SDK 0.44.0 (additive; needs migration `20261119120000_catalog_options_categories_storefront`): structured
product options and categories for the Storefront.

- Public products gain `options` (`[{ name, values: [{ value, swatchHex }] }]`, only values a listed variant
  uses), `categories` (`[{ id, slug, name }]`) and per-variant `optionValues` (`[{ name, value }]`). All
  optional in the schema, so older payloads still parse.
- `listStorefrontCategories({ tenantId })` → the public category tree (`parentId`, `productCount` including
  descendants); only active categories with visible products.
- Management: `createVariant({ ..., options })` creates a variant with its option values atomically;
  `setVariantOptions` replaces a variant's selection (`VARIANT_OPTIONS_CONFLICT` when another variant has
  it); `updateOptionValues` sets swatch colours (#rrggbb) and order.
- Categories: `listCategories`, `createCategory`, `updateCategory` (`CATEGORY_CYCLE` when moved under
  itself), `setCategoryStatus` (archiving hides the branch publicly), `setProductCategories`. All need
  `catalog.author` tenant-wide.
- `ProductDetailResponse` gains optional `categoryIds`, option-value `swatchHex`/`position` and per-variant
  `optionValues` (`{ optionId, valueId }`).

SDK 0.43.0 (additive; no migration): staff operations on **online** orders.

- `fulfillOrder({ orderId, idempotencyKey, lines: [{ lineNumber, quantity }] })` → refreshed
  `OrderDetailResponse`. Needs `orders.fulfill` (order brand) + `inventory.issue`. The server takes the stock
  from the location the order's reservations hold; the client never picks a location. POS orders →
  `ORDER_CHANNEL_UNSUPPORTED`.
- `cancelOrder({ orderId, idempotencyKey, reason? })` → refreshed detail. Needs `orders.cancel`; releases the
  reservations; refused with `ORDER_ALREADY_FULFILLED` once anything has shipped; re-cancelling replays.
- `MeContextResponse.access.orders` gains optional `canFulfill` / `canCancel` (UX guidance only).

SDK 0.42.0 (additive; needs migration `20261118140000_promotion_full_edit_and_delete`):

- `updatePromotion` accepts every setting at any time — `benefitType` (with the new type's fields),
  `benefitCurrency`, `buyQuantity`/`getQuantity`, `globalRedemptionLimit`, `activationType`, `targetType` and
  `targets` (replaces the selection). The edit-after-redemption lock is gone; past orders keep the discount they
  were granted. `economicsLocked` stays in the projection and now only means "has been redeemed".
- `deletePromotion(id)` → `{ promotionId, outcome: "deleted" | "archived" }`. Never-used promotions are removed
  with their codes/targets; used ones are archived (permanently inactive, codes disabled, hidden from management).
- `PromotionDetail.targets[]` gain optional `productName`, `variantName`, `sku`.
- Shared management form rules (`validatePromotionForm`, `buildCreatePromotionRequest`,
  `buildUpdatePromotionRequest`, `promotionToForm`, `validateSaleForm`, `validateContentForm`, parsers, …) used by
  Admin Mobile and the POS. Validators return language-neutral `FormIssue` codes; each app supplies the wording.

SDK 0.40.0 (ADR-043, wire-compatible): every POS PIN field (`posPinLogin`, `createPosLogin`, `setPosLoginPin`,
override-password re-auth, `enrollOfflinePin` step-up) follows one rule — ASCII digits only, at least 4, **no
maximum** (the retired 4–12 / 1–64 bounds are gone; nothing truncates). Credential-carrying POS routes refuse a
body over 16 KiB with `413 PAYLOAD_TOO_LARGE` (a transport ceiling, not a PIN rule). Demoting or deactivating the
tenant's last active POS admin answers `409 LAST_POS_ADMIN`, and a PIN reset revokes that member's offline-PIN
enrollments (re-enrolled at their next online sign-in). See `docs/decisions/ADR-043-*.md`.

Cached-policy offline vouchers (ADR-042 §13.6, SDK 0.37.0):

- `createOfflineBootstrap` may return `voucherPolicies: OfflineVoucherPolicy[]` — the cached policy of each existing
  voucher usable offline on that lease (only when the server runs with `POS_OFFLINE_CACHED_VOUCHERS=enabled`).
  It reserves nothing: `observedRemaining` is the SHARED remaining usage at fetch time (null = unlimited). No raw
  code is sent, only `codeFingerprint = sha256hex(tenantId + ":" + NORMALIZED_CODE)`.
- `OfflineSaleCommand.voucher` is a union: the cached form `{ policyIssuanceId, promotionId, codeId, policyDigest,
observedRemaining, discountTotalMinor }` or the superseded reserved-grant form (still accepted from older tills).
  The sale always stands at the cashier price; the server records one redemption or a `voucher` sync conflict.

TypeScript-first, fetch-based SDK for browsers, Electron renderers, and Expo/React Native. Create a
client with a configurable API base URL and optional `type`/`version` metadata, then call
`getHealth()`. Responses are validated and failures use exported typed error classes.

The package is built and released only from `clothing-commerce-api`. It contains no Node-only
runtime dependency.

Staff management in local 0.30.0 includes `updateStaffProfile` for tenant-scoped name, position,
and phone, with an idempotency key. It does not change the linked global login identity.

Version 0.5.0 preserves `client.withTenant(tenantId).getPosContext()` and
`createPosSale({ idempotencyKey, registerId, expectedTotalMinor, cashReceivedMinor, lines })`.
The SDK supplies `X-Tenant-Id`, calls the configured `getToken`, and sends the key only as the
`Idempotency-Key` header. See `docs/pos/connected-pos-sale-v1.md` in the API repository for atomicity,
cash-only tender, price-change, tax, and authorization semantics.

It additionally exposes `enrollPosDevice`, `rotatePosDeviceCredential`, `revokePosDevice`,
`createOfflineBootstrap`, `ingestOfflineSale`, the associated strict types, and
`canonicalizeOfflineSaleCommand`. The POS generates and retains its Ed25519 private key locally. Sign
the exact UTF-8 canonical string and send the standard-base64 signature; the SDK never receives a
private key. See `docs/pos/offline-pos-v1.md` for grant, expiry, replay, historical-price, revocation,
and reconciliation semantics.

## Online checkout (0.7.0)

`client.checkout({ ...intent, idempotencyKey })` accepts typed `CheckoutRequest` guest cart/contact/
delivery intent and returns `CheckoutResult`. Preserve the key and exact intent across retries.
`ApiHttpError.code === "PRICE_CHANGED"` exposes the current total in `details[0].value`; obtain customer
acceptance before changing intent. The result is an immutable placement receipt, not live status.
COD payment stays pending. Management order detail adds optional `commerce` snapshots/payment/holds.
See the API repository `docs/orders/online-commerce-core.md` for deployment/payment boundaries.

## Returns and refunds (0.8.0)

The tenant client exposes `getReturnEligibility(orderId)`, `createReturn({ orderId, lines,
inventoryLocationId?, refundMode?, settlementReference?, idempotencyKey })`, `getReturn(returnId)`,
`listReturns(orderId, { limit?, cursor? })`, and `settleRefund({ returnId, settlementReference,
idempotencyKey })`. The SDK exports their input/response types plus `Refund` and `OrderReturnSummary`.
Order detail has an optional `returns` summary, present only with authorized return-read access.

Use original `orderLineId` values from eligibility. Supply quantities, reasons and explicit
`restock` / `non_restock` dispositions; the API derives every monetary amount. Preserve the exact
intent and key across retries. Default `refundMode` is `pending`; `manual_confirmed` records an
authorized attestation that cash was actually paid and requires a settlement reference. It never
settles an electronic payment. Both refund initiation and manual settlement require API permission.

Returns require fulfilled merchandise and captured payment; unpaid COD is rejected. For policy,
atomicity, staged electronic integration and error codes, see `docs/returns/returns-refunds-core.md`
in the API repository. No server secret, provider SDK or database client is bundled.

## Operational settings (0.14.0)

The tenant client exposes the operational-settings surface (tenant-wide; reads require
`settings.read`, writes `settings.manage`): `getBusinessSettings` / `updateBusinessSettings`;
`listBrands` / `getBrand` / `createBrand` / `updateBrand`; `listBranches` / `getBranch` /
`createBranch` / `updateBranch` / `setBranchBrands`; `listWarehouses` / `getWarehouse` /
`createWarehouse` / `updateWarehouse`; `listInventoryLocations` / `getInventoryLocation` /
`createInventoryLocation` / `updateInventoryLocation`; `listRegisters` / `getRegister` /
`createRegister` / `updateRegister`; `listStorefrontSettings` / `getStorefrontSettings` /
`upsertStorefrontSettings`; `getReturnSettings` / `updateReturnSettings`; and device governance
`listDevices` / `getDevice` / `revokeDevice` / `assignDevice`. `getContext().access.settings`
carries independent `{ canRead, canManage }` UI guidance.

The server enforces every mutation-safety rule: tenant `slug`/`status` are read-only and
`defaultCurrency` locks once orders exist; brand/branch/warehouse/register `code` and an inventory
location's parent + `locationType` are immutable after creation; register `sellingCurrency` and a
storefront's `currency` lock once the first POS / online order exists; deletion is lifecycle-only
(activate/deactivate/archive). Device private-key material is never exposed — enrollment and key
rotation stay device-side. The canonical POS context (`getPosContext`) now carries server-owned
`business.tenant` and per-register `branch` identity (incl. tax identifier and receipt footer) for
receipt rendering. See `docs/settings/operational-settings-core.md` in the API repository.

## Storefront merchandising (0.29.0)

Additive MINOR. Tenant client: catalog sales `listSales` / `getSale` / `createSale` / `updateSale` /
`setSaleStatus` / `deleteSale` (`promotions.read` / `promotions.manage`); home-page content
`getStorefrontContent` / `updateStorefrontContent` / `createStorefrontHeroImageIntent`
(`catalog.author`). Public client: `getPublicStorefrontContent({ tenantId, brandId? })`.

Contract changes: `PublicProductPrice.compareAtAmountMinor` (optional, original price while on sale;
`amountMinor` is the price actually charged online); `PublicProduct.offers` (optional live Buy-X-Get-Y
offers); `PromotionBenefitType` gains `"buy_x_get_y"` with `buyQuantity` / `getQuantity` on create and
detail (online-only). See [storefront merchandising](../../docs/catalog/storefront-merchandising.md).
