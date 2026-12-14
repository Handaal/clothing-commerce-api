# Zee system capabilities and implemented features

**Code review date:** December 13, 2026. **Scope:** all four repositories in the Zee workspace, including existing uncommitted changes.

> Written on SDK 0.78.0, before the December 14 fixes. SDK 0.79.0 added routes and features on top; see
> [recent work](recent-work.md#role-audit-fixes--december-14-sdk-0790).

Zee implements a clothing retail platform with a central commerce API, a desktop POS, a mobile management app, and a customer storefront. The channels share products, stock, customers, orders, and commercial rules through the API and its SDK.

This report describes implementation visible in the checked-out source. It does not assert that every feature is deployed, enabled on the shop database, released, or verified on real hardware. No application code or shop data was changed for this review, and no application test suite or live transaction was run. Source handlers, services, contracts, migrations, client screens, and existing tests were inspected; historical test results were not presented as fresh results.

## 1. Implementation baseline

| Component    | Implemented responsibility                                                   | Reviewed revision            | Current SDK       |
| ------------ | ---------------------------------------------------------------------------- | ---------------------------- | ----------------- |
| Commerce API | Domain rules, authorization, persistence, versioned HTTP endpoints, SDK      | `f1e2eb7` plus local changes | Source `0.78.0`   |
| Desktop POS  | Cashier sales, local durability, bounded offline operation, management desks | `7df357b` plus local changes | Vendored `0.78.0` |
| Admin Mobile | Owner/manager operations, reports, website management                        | `5a7f826` plus local changes | Vendored `0.78.0` |
| Storefront   | Public browsing, cart, guest COD checkout, tracking and return requests      | `6737e9c` plus local changes | Vendored `0.77.0` |

The manifests are newer than the December 9 handover and several READMEs. The API currently contains **210 versioned route files and 264 explicitly exported HTTP operations**, excluding OPTIONS. The generated OpenAPI document lists **184 paths and 230 operations**. The [endpoint inventory](implemented-api-inventory-2026-12-13.md) records every source route and identifies the 34 operations absent from OpenAPI. These counts include compatibility and deliberately disabled endpoints; they are not a count of enabled user features.

The database has migrations for the described features, including uncommitted delivery/COD and split-refund changes. Their presence does not establish that they have been applied to the shop database. Some filenames carry dates after this review date; they are treated as source artifacts, not evidence of future deployment.

**Evidence:** [SDK manifest](../../packages/sdk/package.json), [SDK client surface](../../packages/sdk/src/index.ts), [API routes](../../app/api/v1), [database migrations](../../database/migrations).

## 2. Feature availability by channel

“Manage” means the relevant authorized workflow exists; it does not give every account access. POS management sections depend on the operator's capabilities, and the API rechecks permissions.

| Capability                                    | Desktop POS                    | Admin Mobile                       | Customer storefront                         |
| --------------------------------------------- | ------------------------------ | ---------------------------------- | ------------------------------------------- |
| First business and guided setup               | Create/continue                | Create/continue                    | Automatically uses linked business          |
| Product and variant management                | Manage                         | Manage                             | Published product browsing                  |
| Categories, collections, vendor labels        | Manage                         | Manage                             | Navigation and filtering                    |
| Photos and publication                        | Manage                         | Manage                             | Public imagery and published products       |
| Stock receipt, count adjustment, transfer     | Manage online                  | Manage online                      | Availability indicators                     |
| Retail checkout                               | Connected and bounded offline  | No cashier checkout                | Guest online COD                            |
| Cash/card/InstaPay/wallet tender recording    | Yes, including splits          | Balance payment management         | COD only                                    |
| Installments and customer balances            | Checkout and balance workflows | Balance workflows                  | No installment checkout                     |
| Online order confirmation/shipping/collection | Manage                         | Manage                             | Track progress                              |
| Accepted returns and refund settlement        | Connected workflow             | Management workflow                | Submit requests only                        |
| Promotions and voucher codes                  | Manage; apply at checkout      | Manage                             | Apply eligible online offers/codes          |
| Online item sales and website content         | Manage                         | Manage                             | Display and shop                            |
| Supplier purchases, dues and payments         | Manage                         | Manage                             | None                                        |
| Staff, attendance and payroll                 | Management plus cashier clock  | Manage                             | None                                        |
| Cash shifts and cash in/out                   | Operate and report             | Read drawer reports                | None                                        |
| Business reports                              | Yes                            | Yes                                | No internal reports                         |
| CSV datasets                                  | Yes                            | Download/share                     | None                                        |
| PDF/Excel presentation exports                | Desktop export framework       | No equivalent report generator     | None                                        |
| New online-order push notifications           | In-app order attention         | Native phone push plus badges      | None                                        |
| Arabic and English                            | Yes                            | Yes                                | Yes, including optional Arabic shop content |
| Biometric sign-in/app lock                    | No equivalent phone lock       | Supported phones                   | No customer account                         |
| Database backups and support logs             | Backup controls and log export | Limited shared settings visibility | None                                        |

## 3. Business installation, setup and licensing

- One business is created per installation. Business creation is available from POS or Admin Mobile and creates the first owner account.
- Setup collects business information and the owner's name, username, till PIN and mobile-app password, and exposes a recovery code.
- Five resumable stages cover **Business, Shop, Tills, Team and Review**. The guided model supports one initial shop, multiple tills and an optional warehouse; its till limit is 20.
- Setup saves carry an expected version. If the other app saves first, stale changes are refused and the client reloads the latest state.
- Completion checks actual required configuration and account access, rather than merely checking completed form pages.
- Business, brand, branch, warehouse, inventory location, register and device are separate entities. The wider settings model supports additional organizational records after setup.
- A completed business is linked to the website automatically. Storefront deployment configuration can optionally pin its business/home brand or restrict browsing to the home brand.
- Machine-bound licensing uses a machine code and signed activation key. The server verifies the key locally using Ed25519; key-generation tools exist for the issuer.
- Licence status includes activation, expiry, days remaining and renewal warnings. POS offers activation/renewal screens; Mobile exposes setup/status notices.
- The API licence gate restricts unactivated installations and makes an expired installation read-only, with explicit exceptions for licence/setup/health and sign-in operations. The gate has a configuration switch intended for isolated tests.

The older setup-code and Clerk onboarding descriptions are superseded by the current activation-key and own-account implementation.

**Evidence:** [setup contracts](../../src/contracts/management/shop-setup.ts), [setup service](../../src/onboarding/shop-setup-service.ts), [licensing](../../src/licensing/license.ts), [API licence gate](../../proxy.ts), [POS setup](../../../clothing-commerce-pos/src/renderer/setup), [Mobile setup](../../../clothing-commerce-admin-mobile/src/onboarding).

## 4. Accounts, roles and access control

- Admin Mobile signs in with username and password; POS signs in with username and PIN. Storefront checkout is public and guest-based.
- Password/PIN verification uses one-way verifiers, with failed-attempt/lockout handling. POS PINs are numeric and at least four digits.
- Mobile account sessions support logout, changing passwords, recovery-code password recovery, and issuing a new recovery code.
- Staff can exist without any sign-in, or have a POS account. Authorized management can maintain names/profiles, usernames, PINs, app passwords and account status.
- Built-in Owner, Manager and Cashier roles and assignable resource scopes exist. Role assignment is implemented; arbitrary role/permission authoring is not an implemented management feature.
- Permission checks are coupled to tenant/resource scope. Catalog work can be brand-scoped, selling and some order operations branch-scoped, and inventory work location-scoped. Reporting requires tenant-wide reporting permission.
- Owner protections prevent removal of the final active owner and restrict assigning Owner or changing another owner's access/credentials.
- POS role and server role changes are synchronized rather than leaving a manager with cashier server rights, or the reverse.
- Staff may be deactivated and later reactivated. Deactivated staff can also be deleted: unused records are erased; records referenced by history are hidden and stripped of sign-in/salary data while historical references remain. Self-deletion is refused.
- POS has a separate override password for authorized approvals. It is distinct from the normal PIN and Mobile password.
- Mobile supports optional biometric-assisted sign-in and an app lock on supported phones, with relocking after a minute in the background. Web does not offer the native biometric workflow.
- Mobile sessions use SecureStore on phones; POS tokens and keys stay in Electron main behind a typed preload bridge. UI visibility is guidance, while API checks remain authoritative.

**Evidence:** [account service](../../src/accounts/service.ts), [POS authentication](../../src/pos/pos-auth-service.ts), [authorization](../../src/authorization), [staff service](../../src/staff/service.ts), [staff removal migration](../../database/migrations/20261213120000_delete_deactivated_staff.sql), [Mobile app lock](../../../clothing-commerce-admin-mobile/src/auth/AppLock.tsx).

## 5. Clothing catalog and product lifecycle

- Create and edit products with names, descriptions, slugs, style codes and organizational brand ownership.
- Create variants with unique SKUs, display labels and product-local structured option selections, such as size and colour; up to three options are supported per selection.
- Maintain variant option combinations, colour swatches and option-value display order.
- Set currency-specific base prices and current unit costs. Replacing an active price preserves the earlier price record; historical orders keep their original pricing snapshots.
- Search and inspect products/variants; POS selling supports SKU and barcode lookup. Mobile has camera-based scanning controls on phones, with camera permission and torch support.
- Separate internal lifecycle (**draft, active, archived**) from website publication (**unpublished, published**).
- Publishing requires an active product with an active priced variant. Products may remain available in-store without being published online.
- Archiving preserves identity, stock records and sales history and automatically unpublishes. Reactivation clears archive metadata but does not automatically republish.
- Publication status is returned in management product data and shown in the clients, including filters/hidden-product indications.
- Manage hierarchical categories and product category membership; category pages include descendant categories.
- Maintain category size guides, including website presentation with the selected size highlighted.
- Manage manually curated collections, ordered product membership, collection descriptions/slugs, lifecycle and covers.
- Manage customer-facing vendor/brand labels and assign them to products. These labels are distinct from the organizational brand ownership model.

Barcode lookup/scanning does not imply that a full barcode-label design/printing system exists. Likewise, no rule-driven smart-collection engine was established by this review.

**Evidence:** [catalog write contracts](../../src/contracts/management/catalog-management.ts), [catalog service](../../src/catalog/catalog-management-service.ts), [category service](../../src/catalog/category-service.ts), [collection service](../../src/catalog/collection-management-service.ts), [Mobile scanner](../../../clothing-commerce-admin-mobile/src/ui/BarcodeScanner.tsx).

## 6. Product photos and catalog imagery

- Upload product photos through server-authorized upload intents with server-selected storage destinations.
- Register media references with alternate text, ordering, primary-image status and optional variant association.
- Update/reorder photos and archive unwanted media references.
- Upload/select category images, collection covers and home hero images, including a separate portrait/mobile hero image.
- Mobile can pick photos from the device; POS has photo and catalog-image management panels.
- Storefront resolves media references through the configured public media host/proxy and preserves references in cart snapshots.
- The API provisions its product-photo storage bucket when needed. Actual upload and rendering still depend on reachable configured storage/media services.

**Evidence:** [catalog image handling](../../src/catalog/catalog-image.ts), [media route](../../app/api/v1/products/[productId]/media), [image contracts](../../src/contracts/management/catalog-images.ts), [POS photo panel](../../../clothing-commerce-pos/src/renderer/website/PhotosPanel.tsx), [Mobile image picker](../../../clothing-commerce-admin-mobile/src/catalog/device-image-picker.ts).

## 7. Inventory and stock operations

- Track stock per canonical variant and inventory location through an append-only movement ledger and balance projection.
- Read balances and register availability, with product/variant details and authorized location filtering.
- Receive stock, including supplier-associated receipt workflows.
- Reconcile stock to a physical counted quantity using an expected balance version. Concurrent/stale counts are rejected; an unchanged count has a durable replay result without creating a false movement.
- Transfer stock between two locations atomically; source and destination authorization are both checked.
- Domain services also implement one-time opening stock and explicit stock issue primitives. These are internal service capabilities, rather than separate general-purpose management HTTP endpoints in the current route set.
- Sales/fulfillment issue stock and restocking returns add stock through the shared inventory mechanisms.
- Online checkout uses stock reservations. Cancellation releases eligible reservations; fulfillment performs the custody/stock movement.
- Inventory mutations use transactional validation, lifecycle checks and idempotent commands. Clients do not overwrite authoritative quantities.
- Business-wide low-stock threshold is configurable from 1 to 1,000, default 5; positive stock through the threshold is low and nonpositive stock is out of stock.
- Management views distinguish low/out-of-stock products and exclude archived products from relevant live-stock totals while preserving historical stock.
- The product lifecycle view brings together receipts, counts, transfers, issues, sales, shipping, returns and catalog history.

The earlier Website/POS stock partition and per-till stock-grant design is retired. Compatibility routes/types remain, but setup/allocation changes are explicitly refused; the current model shares stock across channels. Offline projected stock is advisory and can require reconciliation.

**Evidence:** [inventory service](../../src/inventory/inventory-service.ts), [inventory management contracts](../../src/contracts/management/inventory.ts), [retired channel boundary](../../src/inventory/channel-service.ts), [online order operations](../../src/orders/online-order-operations-service.ts), [inventory ledger documentation](../inventory/inventory-persistence.md).

## 8. Connected POS selling

- Sign in an operator, select an authorized business/register, and derive branch, stock location and selling currency from server context.
- Browse category cards and products, choose variant/size/colour, search SKU/barcode, inspect stock, and disable known unavailable choices.
- Build a cart, combine duplicate variants, adjust quantities, remove lines and clear the cart.
- Hold and resume carts per register; held carts use local browser storage.
- Request an authoritative quote, apply/remove a promotion code, show automatic/winning promotions, and re-quote when the basket changes.
- Apply an instant percentage or fixed discount after the winning promotion, optionally recording a reason. The server revalidates it and stores discount allocations for reporting/refunds.
- Record cash, card, InstaPay or wallet tenders, including split payments of up to four tenders. Cash supports received amount and change.
- Capture or match a customer using name and normalized international phone.
- Sell on installments using a positive deposit and a linked customer; record the remaining balance and optionally a promised payment reminder after connected sale acceptance.
- Complete the order, its payment records, fulfillment/stock effects and sale receipt through an atomic server operation.
- Reject stale prices/promotion totals and require the cashier to review rather than silently charging a changed amount.
- Persist connected-sale intent/recovery state in Electron main, preserve the same idempotency key for uncertain outcomes, and recover interrupted receipts/acknowledgements.
- Use register keyboard shortcuts, including F12 for payment, plus English/Arabic layout, themes and optional tap sound.

Card/InstaPay/wallet entries record the cashier's confirmation that an external payment succeeded. The POS does not itself process those payments through a gateway or terminal integration.

**Evidence:** [sale contract](../../src/contracts/pos.ts), [POS sale service](../../src/pos/pos-sale-service.ts), [POS application](../../../clothing-commerce-pos/src/renderer/App.tsx), [payment modal](../../../clothing-commerce-pos/src/renderer/checkout/PayModal.tsx), [durable connected sales](../../../clothing-commerce-pos/src/main/sales).

## 9. Cashier shifts, cash drawer and approvals

- Count opening cash before selling, then make a blind closing count when ending the cashier's shift.
- A shift belongs to the cashier account. Shifts have running numbers, till/cashier identity, opening/closing timestamps and business-day end/overdue information.
- Configure the business-day start hour; cashier selling is gated when the day ends until the shift is handled. A forgotten shift can be closed as not counted when the next one starts.
- Record cash in and cash out with a reason, including a durable local queue before synchronization.
- Calculate expected drawer cash from the opening count, attributable cash sales/paydowns, refunds and cash movements, and compare it with the counted close to show over/short.
- Include later-synchronized activity in the server report rather than freezing an incorrect early total.
- Show shift summaries: sales/refunds by method, net amounts, discounts, items and counts. Filter drawer reports by register or cashier.
- Print/reprint shift reports and optionally clock out everyone when closing, subject to attendance-management permission.
- Configure an instant-discount limit and optional refund approval requirement.
- Request another authorized manager's approval using username plus override password. Approval is scoped to its operation, short-lived, one-use and protected by failed-attempt lockout.
- Current discount enforcement exempts the protected Owner role; managers are also subject to the configured limit and cannot approve their own discount. Refund approval has its own management exemption rules.
- Mobile can read drawer counts, variance, shift summaries and cash movement lines, and manage the relevant business settings.

**Evidence:** [cash-shift service](../../src/cash-shifts/service.ts), [shift contracts](../../src/contracts/pos-cash-shifts.ts), [approval enforcement](../../src/pos/approvals.ts), [POS drawer](../../../clothing-commerce-pos/src/renderer/cash-drawer), [Mobile drawer report](../../../clothing-commerce-admin-mobile/src/reporting/CashDrawerScreen.tsx).

## 10. Offline POS and synchronization

Offline behavior is bounded by a server-issued grant and installed device state. A new installation must connect and be commissioned before it can operate offline. It is not an unrestricted offline copy of the management system.

| Offline capability                      | Implemented behavior and limits                                                                                                                                            |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Catalog and stock                       | Cached catalog/prices and projected inventory; projections do not establish global availability                                                                            |
| Sale acceptance                         | SQLite transaction durably stores sale, lines, tender, receipt and exact signed sync command before reporting completion                                                   |
| Tender recording                        | Cash and manually confirmed noncash/split tender recording exist; no payment-provider processing is performed offline                                                      |
| Customer selection/capture              | Cached customer selection and a signed new-customer command with dependency handling for later sales/payments                                                              |
| Installments                            | Implemented, but require a known customer and a grant with a positive offline-credit allowance; the default allowance is zero                                              |
| Balance paydowns                        | Signed durable customer-payment commands with projected-balance checks and later server validation                                                                         |
| Attendance                              | Signed provisional clock events; the UI distinguishes queued events from server-confirmed attendance                                                                       |
| Cash shifts                             | Local opening/closing counts and cash movements synchronize in order                                                                                                       |
| Existing order viewing                  | Cached order/detail reads where available; online mutations remain connected                                                                                               |
| Local activity/review                   | Device activity log, durable outbox status, recovery and review remain accessible                                                                                          |
| Offline PIN unlock                      | Device-bound enrollment/authorization implementation; server flag `POS_OFFLINE_PIN_V2=enabled` and valid commissioning are required                                        |
| Emergency voucher codes                 | Cached voucher-policy path; disabled by default, requires server flag `POS_OFFLINE_CACHED_VOUCHERS=enabled` and per-voucher eligibility                                    |
| Generic operation intents               | Signed API/sync infrastructure supports provisional intents and policy-based server disposition; the generic form component is not wired into the current management desks |
| Returns/refunds                         | Explicitly disabled offline                                                                                                                                                |
| Stock/supplier/staff/website management | Normal management desks require connection; retained modules do not make them generally available offline                                                                  |

Additional durability mechanisms include device keys/credential rotation, immutable signed payloads, exact idempotent replay, lease recovery, bounded retry/backoff, dependency ordering, and reconciliation/conflict records. Accepted-sale acknowledgement is a separate durable fact from synchronization. Startup surfaces an unacknowledged committed sale before allowing another sale, helping prevent duplicate ringing after a crash.

The Review desk combines server conflict information with local command review. Local projected deductions remain until a sufficiently recent server snapshot incorporates the synced event. Failed or reconciled operations remain visible rather than being silently discarded.

**Evidence:** [server offline boundary](../../src/pos/offline-service.ts), [bootstrap policy](../../src/pos/postgres-offline-pos-repository.ts), [offline feature switches](../../src/config/auth-environment.ts), [offline contracts](../../src/contracts/pos.ts), [local acceptance](../../../clothing-commerce-pos/src/main/offline/offline-service.ts), [sync worker](../../../clothing-commerce-pos/src/main/offline/sync-worker.ts), [offline cashier](../../../clothing-commerce-pos/src/renderer/offline/cashier.tsx), [desk availability](../../../clothing-commerce-pos/src/renderer/offline/desk-capabilities.ts).

## 11. Orders, shipping and COD operations

- Share one canonical POS/online order model with immutable sale-time product/pricing facts.
- Support orders containing several organizational brands, while preserving brand attribution per line and a home brand at order level.
- List/search/filter orders and inspect customer, items, payment, fulfillment, returns and receipt information.
- Use channel-specific order-number sequences for POS and online orders.
- Place online orders as pending COD orders with server-owned prices, promotion redemption, delivery charge and stock reservations.
- Record customer confirmation before shipping; an unconfirmed online order cannot be fulfilled.
- Fulfill selected line quantities from the reserved stock location and track partial/full shipping.
- Cancel eligible unfulfilled online orders and release reservations.
- Explicitly mark fully shipped COD orders delivered and their cash collected. Shipping alone does not establish payment collection.
- Keep order lifecycle, fulfillment and payment state distinct instead of treating them as one status.
- Refresh open operational lists and attention signals through client polling/focus refresh and post-write refresh events.

No courier booking, carrier-label generation, live courier tracking feed or integrated delivery-provider API was established. The public progress display reflects the platform's own order/fulfillment/payment facts.

**Evidence:** [order service](../../src/orders/order-service.ts), [online operations](../../src/orders/online-order-operations-service.ts), [fulfillment service](../../src/fulfillments/fulfillment-service.ts), [POS orders](../../../clothing-commerce-pos/src/renderer/orders/OrdersDesk.tsx), [Mobile order detail](../../../clothing-commerce-admin-mobile/src/orders/OrderDetailScreen.tsx).

## 12. Returns and refunds

- Evaluate return eligibility centrally using order state, fulfilled/returned quantities, captured money and business return policy.
- Configure whether returns are enabled, the return window, allowed reasons, manual refunds and maximum manual-refund amount.
- Measure the return window from the latest fulfillment when available, falling back to placement.
- Accept line quantities with reasons and explicit **restock** or **non-restock** disposition. Restocking requires an authorized destination location.
- Persist immutable accepted-return records, source/actor information, amounts, stock effects and refund state.
- Calculate refunds using the original net sale economics, including discounts and prior returns, rather than current catalog prices.
- Initiate pending refunds separately from accepting merchandise; authorized manual-confirmed creation/settlement requires policy permission and a settlement reference.
- Apply configured POS manager approval requirements where applicable.
- Current SDK 0.78 source supports split-tender refunds: the refundable ceiling includes captured payments, refund parts are allocated back across payments in tender order, and detail/eligibility exposes each part and its remaining amount.
- Cash, COD, card, InstaPay and wallet manual refund records are represented. A permitted manual settlement attests the whole return's refund together; gateway-type `electronic` settlement remains unsupported through this manual path.
- POS and Mobile show refund parts/methods and settlement state. A pending refund is not shown as already paid.
- Public return requests can be approved, declined or marked completed, with staff notes. Request status does not itself restock merchandise or refund money.

An “exchange” preference on a customer request is recorded intent, not evidence of an atomic exchange-sale workflow. No automated payment-provider refund integration is implemented.

The split-refund migration and related client changes are local work in this snapshot; application to the shop database and live behavior were not verified in this review.

**Evidence:** [returns contracts](../../src/contracts/management/returns.ts), [returns service](../../src/returns/service.ts), [split-refund migration](../../database/migrations/20261216120000_split_payment_refunds.sql), [POS return desk](../../../clothing-commerce-pos/src/renderer/returns/ReturnDesk.tsx), [Mobile refund detail](../../../clothing-commerce-admin-mobile/src/returns/ReturnDetailScreen.tsx).

## 13. Customers, installments and collection follow-up

- Maintain customer identity/contact information, lookup by phone, order history and balance/payment history.
- Create/match customers from checkout using normalized phone numbers.
- Consolidate eligible same-phone duplicates into a survivor and preserve aliases so historical/offline IDs still resolve. Distinct verified identities are not automatically merged.
- Track installment debt from partial POS payment and subsequent paydowns.
- Record authorized customer payments with optional cash/card/InstaPay/wallet method information; an absent historical method remains unknown.
- Show outstanding balances, owing-only filters, next promised payment date, overdue state and last-payment information.
- Create, edit, complete and delete payment reminders. Pending reminders close automatically when the balance reaches zero.
- Surface overdue balances on Mobile Home and in POS customer workflows.
- Open WhatsApp locally with a prepared balance reminder; no server-scheduled WhatsApp message is sent.
- Keep later balance collections separate from merchandise sales so paying an old debt is not counted as a new sale.

**Evidence:** [customer read service](../../src/customers/customers-read-service.ts), [customer money service](../../src/customers/customers-ar-service.ts), [customer contracts](../../src/contracts/management/customers.ts), [POS customers](../../../clothing-commerce-pos/src/renderer/customers/CustomersDesk.tsx), [Mobile balances](../../../clothing-commerce-admin-mobile/src/customers/CustomerBalance.tsx).

## 14. Suppliers, purchasing and payables

- Create/edit supplier records and active/inactive status, and inspect receipt/purchase/payment history.
- Record a multi-line supplier purchase into an authorized receiving location, with quantity, unit cost, line total, initial payment and purchase history.
- Commit the purchase's inventory receipt and financial facts together, so a failure rolls back both.
- Preserve purchase-time cost facts and compute money owed from purchases, initial payments and later supplier payments.
- Record standalone supplier payments with no-dues/overpayment guards.
- Display later payments against purchases oldest-first for comprehension; no permanent invoice-allocation ledger is implied.
- Show supplier dues and create/update/delete follow-up reminders with due date, optional amount, lead days and pending/done status.
- Compute due/overdue follow-up using the business timezone and provide supplier receipt reports/CSV datasets.

This is operational purchasing/payables. Purchase orders, supplier invoice processing, goods-in-transit workflows, FIFO/weighted-average valuation and a historical COGS ledger are not implemented by this feature.

**Evidence:** [supplier service](../../src/suppliers/service.ts), [supplier contracts](../../src/contracts/management/suppliers.ts), [supplier money design](../suppliers/supplier-money.md), [POS supplier desk](../../../clothing-commerce-pos/src/renderer/suppliers/SuppliersDesk.tsx), [Mobile supplier detail](../../../clothing-commerce-admin-mobile/src/suppliers/SupplierDetailScreen.tsx).

## 15. Staff attendance, leave and payroll

- Maintain employees with or without system access and keep compensation separate from sign-in credentials.
- Clock in/out with optional branch context and inspect personal/recent attendance and management attendance lists.
- Authorized managers can add, edit or remove manual attendance entries.
- Record mid-shift leave and return, with elapsed minutes; configure a leave grace period and deduction rate beyond grace.
- Configure normal hours and shift duration, plus each employee's base salary, overtime rate and currency.
- Calculate worked minutes/hours/days, normal/overtime hours, base pay, overtime amount, bonuses, deductions, leave deductions and net pay.
- Create/remove bonus or deduction adjustments, with reason, date and optional hours.
- Configure a monthly payroll cycle and anchor day, inspect the previous completed cycle's due amount, and record that it was paid with an optional note.
- Clock out all open staff attendance entries, optionally limited to a branch, with management permission.
- POS provides the cashier clock and team/payroll desk; Mobile provides attendance/payroll management and reports. Cashiers do not gain workforce-management rights merely because the local UI has a staff section.
- Offline clock capture is provisional and synchronized; it is not a disconnected payroll authority.

Payroll payment marking records an operational fact. It does not establish bank payroll disbursement, statutory payroll filing or a full HR/leave-accrual system.

**Evidence:** [attendance service](../../src/attendance/service.ts), [attendance/payroll contracts](../../src/contracts/management/attendance-payroll.ts), [payroll cycles](../../src/contracts/management/payroll-cycle.ts), [POS staff workspace](../../../clothing-commerce-pos/src/renderer/staff), [Mobile payroll](../../../clothing-commerce-admin-mobile/src/attendance/PayrollScreen.tsx).

## 16. Promotions, voucher codes and online sale prices

These are separate commercial mechanisms: online item sale prices, the best eligible promotion, and connected POS instant discounts.

- Create/edit/activate/deactivate promotions and codes; delete never-used promotions or archive those with sale history.
- Support percentage and fixed-amount benefits, automatic or code activation, order/product/variant targeting, minimum subtotal, maximum discount, start/end dates and channel/brand/branch restrictions.
- Support online Buy-X-Get-Y offers with configured buy/free quantities.
- Track global/code redemption limits and usage; maintain per-channel policies/limits and offline-policy fields where supported.
- Evaluate a non-consuming quote and select one greatest eligible promotion saving. Entering a code does not force it to beat a better automatic promotion.
- Re-evaluate and redeem atomically at checkout/sale, preserving sale-time promotion/adjustment snapshots.
- Keep a brand-scoped offer confined to that brand's lines even in a mixed-brand cart.
- Return code hints for a missed minimum or no eligible items, allowing clients to explain why no saving applied.
- Author online item sales for all products, a collection or selected products, with percentage/fixed reduction and optional dates.
- Choose the lowest applicable sale price rather than stacking item sales. Online sale prices do not change POS base pricing.
- Keep sale results above zero; percentage item sales are below 100%. Percentage sale prices round down to a whole major currency unit when that still leaves a positive price; fixed-amount sales retain their exact calculation.
- Show original/sale prices, discount badges, offer chips and overlap guidance in the relevant management/customer views.
- Apply connected POS manual discounts after the promotion, with approval policy as described above.

Item sales and promotions are different layers. “One winning promotion” should not be interpreted as a universal prohibition on a code applying to an already reduced online item price. Gift cards, loyalty points and a general rewards program are not implemented here.

**Evidence:** [promotion contracts](../../src/contracts/management/promotions.ts), [promotion service](../../src/promotions/service.ts), [item-sale contracts](../../src/contracts/management/sales.ts), [merchandising service](../../src/merchandising/service.ts), [sale rounding](../../database/migrations/20261211120000_round_sale_prices.sql), [POS website sales](../../../clothing-commerce-pos/src/renderer/website/SalesPanel.tsx).

## 17. Customer storefront: discovery and shopping

- Responsive English/Arabic shopping website with right-to-left layout, persisted language selection, accessible controls and real not-found pages.
- Home page with configurable hero, category shopping, new arrivals, best sellers, curated picks, featured collections, brand note and email signup. Empty sections hide when no suitable content exists.
- Hero supports split/full-image layout, portrait image and a chosen product/photo/label with optional displayed price.
- Browse published products, collection pages, category trees and vendor/brand pages, including mixed-brand browsing by default.
- Search overlay with instant compact results and a full search page. Ranking covers names, categories/ancestors, options and descriptions, with plural/spacing tolerance, typo fallback, Arabic spelling normalization and common bilingual garment/colour terms.
- Filter by category, size, colour, price, stock and sale; sort by featured/newest/price and best selling when rankings exist. Filter state lives in shareable URLs, and size/colour matching is on the same variant.
- Product cards show relevant discount, offer, best-seller and low-stock badges and available/sold-out sizes.
- Product pages provide media, breadcrumbs, actual variant resolution, size/colour swatches, size guides, stock hints, delivery/returns information, optional WhatsApp enquiry and related products.
- Cart page/drawer with quantity changes, product links preserving selection, optional suggestions and free-delivery progress.
- Browser cart persistence is versioned and scoped to the storefront context. Display snapshots are convenience only; final commerce facts come from the API.
- Server-rendered pages, canonical/Open Graph metadata configuration, constrained media handling and 60-second data revalidation are present. Freshness helpers refresh rebuilt content; performance/SEO quality was not benchmarked in this review.

**Evidence:** [storefront pages](../../../clothing-commerce-storefront/app), [browser/filter logic](../../../clothing-commerce-storefront/src/storefront/browse.ts), [search logic](../../../clothing-commerce-storefront/src/storefront/search.ts), [variant picker](../../../clothing-commerce-storefront/src/components/variant-picker.tsx), [home selection](../../../clothing-commerce-storefront/src/storefront/home.ts), [cart domain](../../../clothing-commerce-storefront/src/cart/domain.ts).

## 18. Guest checkout, delivery and after-purchase self-service

- Checkout without a customer login, collecting contact/address details and a configured delivery area.
- Server-owned COD enablement, selling currency, fulfillment location, zones/fees and free-delivery threshold.
- Selecting a delivery area triggers a fresh quote; checkout displays the authoritative merchandise, discount, delivery fee and total.
- With no configured zones, the existing flow supports a free-text region and zero delivery fee; this is not evidence that a courier integration exists.
- Promotions/code application and price changes are revalidated before placing the order; changed totals require review.
- Browser contact/address conveniences, first-error focus, mobile-sized inputs and reload-surviving confirmation/recovery behavior.
- Exact-request checkout recovery saves the frozen request and idempotency key before submission, retries the same uncertain order, and blocks replacement intent while the result is unresolved.
- Recovery is scoped to the tab's session storage and expires after 24 hours; it is not cross-device recovery. Corrupt/expired recovery markers require care before another order is placed.
- Confirmation uses immutable accepted receipt information and can open a prepared WhatsApp confirmation message.
- Public tracking uses order number plus checkout phone. Lookup is posted rather than putting the phone in a URL, exposes a limited customer projection and rate-limits repeated failed attempts.
- Tracking reflects placed, confirmed, partly shipped, shipped, delivered or cancelled state, quantities and financial summary.
- Eligible customers can request a return, selecting quantities, reason, refund/exchange preference and note. Requests reserve the requestable quantities and await staff handling; they do not execute a refund/restock.

**Evidence:** [checkout service](../../src/checkout/checkout-service.ts), [public tracking contracts](../../src/contracts/storefront/after-purchase.ts), [storefront checkout components](../../../clothing-commerce-storefront/src/checkout), [order tracker](../../../clothing-commerce-storefront/src/components/order-tracker.tsx), [delivery loader](../../../clothing-commerce-storefront/src/storefront/delivery.ts).

## 19. Website management, Arabic content and customer signup

- Manage publication, online item sales, promotions, product photos, online orders, delivery/COD settings, return requests and subscriber lists from authorized POS/Mobile screens.
- Edit home hero copy/images/product, featured products/collections and curated headings, with stale-save conflict detection for home content.
- Edit store name, page titles/description, promo bar, home labels, brand note, signup copy, empty-store text, footer, contact details/hours, FAQ, Terms and Shipping & Returns pages.
- Render managed body text as safe paragraphs, bullets and links rather than arbitrary HTML.
- Add optional Arabic product/category/collection names and descriptions, vendor/offer names and hero/picks text. Arabic storefront views use them where present and fall back to the original fields elsewhere.
- Maintain a separate Arabic site-text document; UI translations and shop-authored translations are distinct.
- Edit/hide home promise boxes for COD, delivery, returns and help. Current SDK 0.77 code substitutes configured fee/threshold/return-window facts and suppresses boxes that contradict explicit disabled COD/return settings.
- Show the home/website brand explicitly in delivery/COD settings and warn when managing a different brand.
- Collect email signups through the storefront, with a honeypot field for simple bots; list and remove signups in management tools.

The content controls do not constitute a drag-and-drop page builder. Signup capture does not implement newsletter campaign delivery or a marketing automation service.

**Evidence:** [website content contracts](../../src/contracts/management/storefront-content.ts), [site-text contracts](../../src/contracts/storefront/site-text.ts), [Arabic translation contracts](../../src/contracts/storefront/translations.ts), [POS website desk](../../../clothing-commerce-pos/src/renderer/website/WebsiteDesk.tsx), [Mobile website screens](../../../clothing-commerce-admin-mobile/src/storefront), [home promise boxes](../../../clothing-commerce-storefront/src/storefront/promise-boxes.ts).

## 20. Dashboards, notifications, reports and exports

Mobile Home provides today/owner overview signals, overdue balances, navigation order/stock counts and grouped global search across products, orders and customers. Client caches and refresh sequencing reduce stale displays, and supported writes invalidate related summaries. Search is a read/navigation feature, not a mutation workflow.

Native Mobile push notifications are implemented for new online orders. Phones register an Expo token and locale when authorized to read orders, unregister on sign-out, and open the orders view when a notification is tapped. The API claims each order alert once and treats sending as best-effort so delivery failure does not fail checkout. Push requires permission, a configured Expo project and a supported native environment; web and Android Expo Go are excluded by the client.

| Report family     | Implemented information                                                                                |
| ----------------- | ------------------------------------------------------------------------------------------------------ |
| Summary           | Sales, accepted returns and refund KPIs grouped by currency, plus stock counts                         |
| Sales             | Time trends and breakdown by channel, brand, POS branch, till or operator, with day/week/month buckets |
| Products/variants | Quantity, gross sales, discount allocation and net sales; stock with no period sales                   |
| Inventory         | Current balances and period movement views, including receipts/transfers/adjustments                   |
| Returns           | Accepted return quantities/value, product/variant views and refund state                               |
| Promotions        | Redemption/discount performance from recorded transactions                                             |
| Suppliers         | Supplier-associated receipt activity                                                                   |
| Profitability     | Current selling price versus current unit cost, with missing costs represented                         |
| Insights          | Payment mix, time/category/customer patterns, cancellations, stock and customer-balance indicators     |
| Daily sales       | Business-day rows, tender/payment mix, top items, returns/refunds and estimated profit                 |
| Product lifecycle | Product search/list and timeline of catalog, stock, sale, shipping, cancellation and return events     |
| Cash drawer       | Shift number, cashier/till, counts, expected cash, variance, movements and shift summary               |
| Workforce         | Attendance/payroll views with salary, overtime, bonus/deduction and leave deductions                   |

- Reports use business timezone/date semantics and the configured business-day boundary in affected sales/daily/insight reporting.
- Currency groups remain separate. Merchandise net and delivery fees are distinct.
- Profit and stock-value views based on current unit costs are estimates; they do not reconstruct historical acquisition cost/COGS.
- Canonical API CSV exports cover **sales-products, inventory-movements, returns and supplier-receipts**, bounded to 366 calendar days and 50,000 rows. Oversize requests fail explicitly rather than silently truncating.
- Mobile downloads CSV on web or opens the native share sheet. POS also has a local presentation-export framework for PDF and Excel, including configurable presentation and applicable desk/report tables.
- POS has a local-only offline summary; it is separate from company-wide authoritative reports.

**Evidence:** [reporting service](../../src/reporting/service.ts), [report contracts](../../src/contracts/management/reporting.ts), [CSV contracts and bounds](../../src/contracts/management/reporting-export.ts), [POS reports](../../../clothing-commerce-pos/src/renderer/reports/ReportsDesk.tsx), [POS export framework](../../../clothing-commerce-pos/src/renderer/export), [Mobile Home](../../../clothing-commerce-admin-mobile/src/home), [push sender](../../src/notifications/push-alerts.ts), [Mobile push](../../../clothing-commerce-admin-mobile/src/notifications/push.ts).

## 21. Receipts and printer support

- Render receipts from accepted server/durable local sale facts, preserving original totals, discounts, payment methods, customer/cashier identity and change.
- Share one business receipt design with bilingual header/footer notes and switches for logo, branch/address/contact, tax number, order number/date/cashier/customer, item details/SKU and barcode.
- Provide a live receipt/shift preview and automatic-print configuration; preserve legacy branch-footer fallback where applicable.
- Optionally display VAT included in the total using a configured rate. This is receipt presentation, not a complete tax-calculation/fiscal-compliance engine.
- Print 58 mm or 80 mm rasterized ESC/POS receipts, including Arabic, through network, Windows raw printer or serial/COM transport.
- Detect Windows printers/serial ports and keep printer connection configuration per till.
- Fall back to the system print dialog when a receipt printer is not configured; print/reprint sale and shift reports where available.

Printer code exists, but this review did not exercise a physical thermal printer or establish fiscal certification.

**Evidence:** [receipt design](../../src/contracts/common/receipt-design.ts), [POS receipt composition](../../../clothing-commerce-pos/src/renderer/receipt/compose.ts), [receipt rasterization](../../../clothing-commerce-pos/src/renderer/receipt/raster.ts), [printer transports](../../../clothing-commerce-pos/src/main/printing/transports.ts), [receipt settings](../../../clothing-commerce-pos/src/renderer/receipt/ReceiptPage.tsx).

## 22. Operational settings, backups and local audit/support

- Read business identity and locale information; update supported business fields, including contacts, timezone/currency configuration, tax identifier, stock threshold, business-day start, approval settings and receipt settings, subject to server safety rules.
- Create/update brands, branches, warehouses, inventory locations and registers; assign carried brands to branches and configure receiving/fulfillment/selling relationships.
- Manage return policy, storefront routing/COD and delivery settings.
- List devices, update assignments, revoke devices and rotate enrolled POS credentials through the appropriate surfaces.
- Configure manual/daily automatic PostgreSQL backups to a folder on the API computer, retain the last configured number, and inspect run success/failure/history.
- Backups use a local Docker database container and `pg_dump`; the scheduler runs while the API is running. This is not a managed cloud backup or an implemented restore wizard.
- POS keeps a bounded local activity log with actor, section, action, severity and details, and exposes filtering/summary/export workflows. It is device-local rather than a universal server audit stream.
- Export a support bundle containing version/platform information, recent activity, printer configuration, offline sync status and pending drawer metadata. The support builder does not include PINs, passwords, tokens or keys.
- Preserve language/appearance preferences, including Mobile System/Light/Dark themes and reduced-motion behavior.

**Evidence:** [settings service](../../src/settings/service.ts), [settings contracts](../../src/contracts/management/settings.ts), [backup service](../../src/backups/service.ts), [backup scheduler entry](../../instrumentation.ts), [POS activity store](../../../clothing-commerce-pos/src/main/activity/store.ts), [support export](../../../clothing-commerce-pos/src/renderer/settings/support-bundle.ts).

## 23. Shared engineering capabilities

- Versioned `/api/v1` transport and a TypeScript SDK published locally as reviewed tarballs, with explicit client-version/tenant/auth headers and runtime request/response validation.
- API-owned Zod contracts, OpenAPI generation and typed client methods; consumer artifact/hash checks guard their vendored SDK pins.
- Separate public storefront projections from management reads; public data omits privileged catalog/account information.
- Tenant isolation, database RLS and scoped server authorization; service-role credentials are server transport rather than application permission.
- Integer minor-unit monetary contracts, immutable commercial snapshots, stable error codes and request identifiers.
- Transactional inventory/money workflows, append-only migrations and replay-safe mutation mechanisms where defined.
- Secure Electron main/preload/renderer separation, context isolation, sandboxing, disabled renderer Node integration and named IPC operations.
- Unit, boundary, authorization, OpenAPI/SDK, isolated persistence/RLS/HTTP and packaged-runtime/recovery test tooling is present across the repositories. Test availability is distinct from a fresh pass for this working tree.

**Evidence:** [contracts](../../src/contracts), [SDK transport](../../packages/sdk/src/index.ts), [HTTP boundaries](../../src/http), [tenant security](../security/tenant-rls.md), [POS security](../../../clothing-commerce-pos/src/main/security.ts), [API test scripts](../../package.json).

## 24. Important boundaries and incomplete/deferred areas

| Area                        | Accurate interpretation of the current implementation                                                                                                |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Deployment/readiness        | Local source contains substantial implemented features; deployment, applied migrations, release gates and production acceptance were not established |
| SDK/spec alignment          | POS/Mobile pin 0.78, storefront pins 0.77; 34 source HTTP operations are absent from generated OpenAPI                                               |
| Electronic payments         | Manual tender/refund records exist; no selected, integrated payment gateway or verified production webhook flow was found                            |
| Offline                     | Bounded grant/policy-controlled operations; offline returns, general management and automatic connected promotions are unavailable                   |
| Channel stock pools         | Retired; surviving contracts/routes do not make stock partitioning active                                                                            |
| Provisional intents         | API/infrastructure and an unmounted form exist; not a delivered general offline management interface                                                 |
| Accounting                  | Customer A/R, supplier A/P, payroll calculations and estimated profit; no general ledger, historical COGS or accounting-grade inventory valuation    |
| Tax/fiscal                  | Tax identity and included-VAT receipt lines; no full tax jurisdiction/rate engine, fiscal receipt certification or statutory filing                  |
| Procurement                 | Atomic supplier purchases/receipts; no purchase-order or supplier-invoice lifecycle                                                                  |
| Customer accounts           | Guest commerce and order-number/phone tracking; no shopper account/password/wishlist/loyalty program established                                     |
| Communications              | New-order phone push and user-opened WhatsApp links; no scheduled debt-message service, newsletter sender or general campaign engine                 |
| Delivery                    | Zones, fees and manual operational states; no carrier integration established                                                                        |
| Content                     | Structured copy/images/translations; no visual page-layout builder or arbitrary receipt designer                                                     |
| Administration              | Business-scoped management and built-in role assignment; no platform super-admin console or custom permission editor                                 |
| Physical/runtime acceptance | Thermal printing, native push/biometrics, backup/restore and the full packaged offline/recovery matrix were not exercised in this review             |

The main documentation drift is material: older summaries still describe SDK 0.72, no discount-approval flow, till-owned shifts, and narrower offline behavior. The source reviewed here contains later implementations. This report uses current code to resolve those discrepancies without treating a retained historical module, a test fixture or an endpoint summary as proof of an enabled feature.
