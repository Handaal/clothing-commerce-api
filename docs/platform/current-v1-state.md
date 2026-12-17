# Clothing Commerce Platform — Current V1 State

**Reviewed:** 2026-12-14. **Scope:** the four repositories in the Zee workspace.
This is an implementation and handoff snapshot, not a release or production-readiness declaration.
Everything through SDK 0.79.0 is in Git; see the table below. A new collaborator should start with the
[hand-over guide](handover.md).

Read this file, the target repository's `AGENTS.md`, and the relevant domain guide before editing.
[Recent work](recent-work.md) records the latest migrations, SDK additions, client work, and evidence.
The [superseded state snapshot](history/state-before-2026-12-02.md) preserves earlier phase history.

## Repository and SDK baseline

| Repository   | Branch                    | Pull request into `main`                                                                                       | SDK               |
| ------------ | ------------------------- | -------------------------------------------------------------------------------------------------------------- | ----------------- |
| API          | `feat/home-promise-boxes` | [Handaal/clothing-commerce-api#43](https://github.com/Handaal/clothing-commerce-api/pull/43)                   | source `0.79.0`   |
| POS          | `feat/home-promise-boxes` | [Handaal/clothing-commerce-pos#18](https://github.com/Handaal/clothing-commerce-pos/pull/18)                   | vendored `0.79.0` |
| Admin Mobile | `feat/home-promise-boxes` | [Handaal/clothing-commerce-admin-mobile#29](https://github.com/Handaal/clothing-commerce-admin-mobile/pull/29) | vendored `0.79.0` |
| Storefront   | `feat/home-promise-boxes` | [Handaal/clothing-commerce-storefront#12](https://github.com/Handaal/clothing-commerce-storefront/pull/12)     | vendored `0.79.0` |

The cash drawer (SDK 0.69.0, migration `20261208120000`) was pushed on 2026-12-09; see
[recent work](recent-work.md#cash-drawer-count-per-shift--december-8-sdk-0690). Branch names retain
older feature/version names.

SDK history: on December 3 all three clients moved to `0.66.0` (order confirmation and receipt design;
SHA-256 `305e39706dd3eaa06f305a3b3098fbc87aa880e8af6b888fb38e42dc5238cf00`); on December 7 to `0.68.0`
(storefront-control audit fixes; SHA-256 `a0161523d25905f76d4023c179ed2e527c51387be3f98aa0ef5f10970ce171b3`);
on December 8 to `0.69.0` (cash drawer; SHA-256
`235f55de476f3e1ff5a96ea5e0916ebeefb064942d2d89ddcc4575d59e739121`); on December 9 to `0.70.0` (cashier
shifts and the business day; SHA-256 `744fb455dfffaae9f545f9c2b5ab92785f1e369ec9f41aedc11caef2f5d5a7c2`, migration `20261209120000`); then to `0.71.0` (shift report, cash in/out, approvals, backups; SHA-256
`932b88efa9ef616bf9acfd1562d9ead3f64af380bf4dc80f0c3471176dcd04a8`, migration `20261210120000`) and `0.72.0` (shop licence). December 10 to 14: `0.73.0` to `0.79.0`, listed with their
migrations in [recent work](recent-work.md#december-10-to-14-sdk-0730-to-0790). The `0.79.0` file has SHA-256
`03e072723b973685fed15184f0073e75675a357669d85b4f72fc19da985eba88`.
`0.80.0` (shift length and shifts per day; migration `20261218120000`; POS and Admin Mobile only) has SHA-256
`04dd62bd63e54942575fae32ddda4000f2c6c4b491f902d27ed3a90396440820`.
`0.81.0` (card, InstaPay and wallet on order details; no migration; POS and Admin Mobile only) has SHA-256
`c8faff2251ee45b9bc29dec50aeced52b3da05d553a10c6f52f1ede0ef326280`.
`0.82.0` (a licence key per till computer, too-old tills told to update, ADR-048; no migration; POS and Admin
Mobile only) has SHA-256 `e9922fe6a5a8b7f09037a0d03300c3b350b11b1866a4528800578e126efcfa8f`.
`0.83.0` (hosted server keeps backups, tills copy them and the photos to their own computer; no migration; POS only)
has SHA-256 `9742d49f7fb56911b43e769fce70b2a0b570ed2ae7db0e64a2777d714c8ac8d1`.
`0.84.0` (installments with nothing paid now, "لم يدفع"; tills are never forced to update; every till gets an
offline policy; migrations 20261219120000 and 20261220120000; POS only) has SHA-256
`0a2992cba9fd3d17ff1fbcf98c837081f53b03c1db109e5ba905f651360a6bd0`.
`0.85.0` (a product photo can be tied to one colour, so the website shows each colour's own photos; migration
20261221120000; POS, Admin Mobile and Storefront) has SHA-256
`f101f413661404de5083b4110296e591648c3e4fcb54a3ef132dfb1e949cefe0`.
`0.86.0` (staff advance, "سلفة": cash out of the drawer for a staff member, with or without a sign-in, is
deducted from their pay for that day's pay period, and undoing it on the till removes the deduction;
`GET /api/v1/pos/cash-shifts/advance-staff`; migration 20261222120000; POS only) has SHA-256
`dc91bf5353034a513ea508e92c415474dda99f27b4b815f4a33df840de592322`.
`0.87.0` (Forgot your PIN? on the till: a manager at the till, the recovery code, or Shifted's signed owner
rescue key, ADR-049; migration 20261223120000; POS only) has SHA-256
`cdef4da9ed877a9ac3d7f4439f37d57144fdf2104adf0ab5dac793da4399002b`.

The workspace root is a container, not a Git repository. Commit, branch, and push within each repo.
All four require Node >= 24 and pnpm 10.33.1. There are no cross-repository source imports or workspace
dependencies: the API owns the packed `@shifted/clothing-commerce-sdk` contract.

## Ownership and authentication

| Component    | Responsibility                                                               | Authentication                                                                      |
| ------------ | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| API          | Domain rules, tenant authorization, database migrations, HTTP/OpenAPI, SDK   | Verifies its own app sessions and POS-native tokens, then re-resolves authorization |
| Admin Mobile | Owner/manager operations, website content, first-business setup              | Username + password (`app_…` session token), ADR-045                                |
| POS          | Cashier desktop, durable local commands, bounded emergency offline sale/sync | POS-native username/PIN (ADR-043); first-business setup with the activation key     |
| Storefront   | Published catalog, browser cart, guest checkout and after-purchase requests  | Public API context; guest checkout and number/phone tracking                        |

The database login (`DATABASE_URL`) is a server transport credential, never application authorization.
Every client uses the API; none accesses privileged business tables directly. The POS keeps tokens,
keys, and SQLite in Electron main behind fixed typed preload operations.

## Current implemented capabilities

- **Daily shop operations (SDK 0.79.0):** refused deliveries, courier and tracking number, receiving a whole
  delivery at once, shop expenses, a till sign-in for existing staff, an activity report with "worth a look"
  items, end-of-day and cash-difference phone alerts, and customers cancelling their own unconfirmed order.
  Migration `20261217120000`; see [recent work](recent-work.md#role-audit-fixes--december-14-sdk-0790).

- **Split refunds (SDK 0.78.0):** a return on a sale paid several ways creates one refund per payment, given
  back the way it was paid. See [returns](../returns/returns-refunds-core.md).

- **Arabic website (SDK 0.73.0, 0.75.0, 0.77.0):** owner-written Arabic for site text, products, categories,
  collections, brands and offers, switched on by the owner (off by default), and editable promise boxes. See
  [site text](../catalog/storefront-site-text.md).

- **Phone features (SDK 0.76.0):** barcode scanning, offline notice, cached photos, device unlock and new-order
  alerts in Admin Mobile.

- **Shop licence (SDK 0.72.0):** machine code and activation key,
  [ADR-046](../decisions/ADR-046-shop-licence-activation-key.md); one key per till computer, a hosted server,
  too-old tills told to update and a self-updating POS since SDK 0.82.0,
  [ADR-048](../decisions/ADR-048-hosted-server-till-licences-updates.md).

- **Shift report, cash in/out, approvals, backups (SDK 0.70.0, 0.71.0):** see [cash drawer](../pos/cash-drawer-shifts.md).

- **Cash drawer count per shift:** the POS asks for the cash in the drawer before the first sale and
  again to end the shift (online or offline); POS and Admin Mobile reports show expected vs counted
  cash per shift and flag over / short. SDK 0.69.0 and migration `20261208120000`; see
  [POS cash drawer](../pos/cash-drawer-shifts.md).

- **Order confirmation and receipt design:** website orders are confirmed with the customer before they
  can ship, and each business designs its thermal receipt in the POS or Admin Mobile. SDK 0.66.0 and
  migrations `20261203150000` and `20261203160000`; see [recent work](recent-work.md).

- **Automatic website link and photo storage:** the first business to complete shop setup is linked to the
  website permanently, so no tenant/brand IDs are configured. The API creates the photo bucket on first
  upload. SDK 0.64.0 and migration `20261202180000`; see
  [site link and media](../storefront/site-link-and-media.md).

- **Own accounts, one business per installation:** Clerk is gone. Every app signs in with this platform's
  accounts: one username, a password for Admin Mobile and a PIN for tills. The business is created once,
  from the POS or Admin Mobile, with the installation's one-time setup code; afterwards setup only
  continues. SDK 0.65.0 and migrations `20261202200000` and `20261202210000`; see
  [ADR-045](../decisions/ADR-045-own-accounts-and-one-time-setup.md). Own sign-in needs a dedicated
  security review before launch.

- **Guided shop setup:** five resumable stages in both apps (Business, Shop, Tills, Team, Review), with
  one shop, many tills and an optional warehouse. Stock is added after setup. Saves are versioned so the
  two apps can take turns. See [operational setup](../development/guided-shop-setup.md). The earlier
  nine-step mobile wizard (SDK 0.63.0) and Clerk first-business flow (ADR-044, SDK 0.62.0) are
  superseded.

- **Catalog:** product/variant authoring, options and swatches, categories/collections, prices,
  barcodes, media, website publication, vendors, and merchandising. Product archive force-unpublishes;
  reactivation clears archive metadata but stays unpublished until an explicit publish.
  See [catalog management](../catalog/catalog-management.md),
  [product lifecycle](../catalog/product-lifecycle.md), and
  [options/categories](../catalog/options-and-categories.md).
- **Inventory:** append-only movements, location balances, receive/adjust/transfer, register
  availability, and one business low-stock threshold (1–1000, default 5). Zero or negative on hand
  is out of stock; positive quantities through the threshold are low. Archived products remain
  historical stock records and are excluded from client live-stock totals when lifecycle data is available.
- **Orders and payments:** canonical POS/online orders may mix brands. Each line keeps its brand;
  `orders.brand_id` is the home brand. Connected POS supports cash, manual tender methods/splits,
  installments, promotions, and cashier discounts. Online COD supports fulfillment, cancellation,
  and explicit delivered/cash-collected confirmation. Recording a manual payment method does not
  integrate an electronic payment processor. See [orders](../orders/order-domain.md),
  [POS sale](../pos/connected-pos-sale-v1.md), and [after purchase](../storefront/after-purchase.md).
- **Customer and supplier money:** customer identity/phone deduplication, debts, payments and promised
  payment reminders; supplier purchase/payment/dues/reminder workflows. Cost facts and estimated
  profit exist, but there is no historical COGS or inventory-valuation accounting ledger.
  See [customer balances](../customers/customer-balances.md) and [supplier money](../suppliers/supplier-money.md).
- **Returns:** canonical eligibility, immutable return records, explicit restock disposition and
  refund state, with authorized management/POS workflows. A website return request itself moves
  neither stock nor money. Provider settlement remains distinct from a pending refund.
- **Staff and settings:** staff without sign-in or POS PIN accounts, role/scope assignment,
  compensation, attendance, payroll, operational configuration, and device governance. The old
  client Add Staff flow based on email lookup has been replaced; compatibility APIs may remain.
- **Reporting:** summary, sales, product/inventory/return/promotion/supplier reports, bounded CSV
  exports, item profitability, business insights, and sales per day. Currency groups stay separate;
  tenant timezone defines report days; merchandise net excludes delivery fees. Profit based on current
  unit costs is explicitly estimated. See [reporting](../reporting/reporting-core.md).
- **Storefront:** mixed-brand browsing/cart, category and vendor navigation, filtering/search,
  sale/offer display, delivery zones/fees, guest COD checkout with exact-request recovery, tracking,
  return requests, sign-ups, editable site text, and configurable hero images/product.

## Decisions and invariants to preserve

- One product/variant, inventory, order, and customer domain across channels. Tenant, brand,
  branch, warehouse, location, and register remain distinct.
- API/database transactions enforce inventory, money, lifecycle, and idempotency. Client previews
  and UI permission checks never authorize a mutation. Preserve RLS and deny-by-default tenancy.
- Mixed-brand orders are approved; branch brand carriage is not a sale gate. See
  [ADR-024](../decisions/ADR-024-canonical-order-and-channel-model.md).
- **Online-first POS is the current offline scope.** Bounded emergency offline cash sales and sync
  remain. Channel stock partitions, per-till stock grants, offline returns, and reserved offline voucher
  quotas are superseded/disabled, even where historical schema, routes, or tests remain.
  [ADR-042 section 13](../decisions/ADR-042-PROPOSED-channel-stock-pools-and-offline-pos-scope.md)
  overrides its earlier proposal. [ADR-043](../decisions/ADR-043-pos-native-accounts-no-clerk-in-pos.md)
  defines the POS-native sign-in scope.
- Accepted local sales survive failure and replay with their original signed intent and key.
  Server acceptance, sync, and cashier acknowledgement are separate durable facts.
- Cashier discounts are connected-only and applied after the winning promotion. The owner sets the biggest
  discount staff may give alone; it covers everything taken off by hand, vouchers included, and applies to managers
  too. Only the protected Owner role is exempt. Above it, another manager or the owner approves.
- A discount approval is single-use and covers up to the amount the approver saw. Approvers pick their name and
  type their till PIN.
- Cash taken out of a drawer can never be more than the drawer holds.
- What is returned on a sale with a balance first reduces what the customer owes; only the rest is handed back.
- Salaries are monthly. Any other period pays its share by day, from the day the person was employed.
- A refused delivery is a closed order (`status` cancelled plus `deliveryRefusedAt`), never a sale or a return.
- The activity report is read from the records the actions wrote. It is not a separate log and cannot be cleared.
- POS override passwords follow the owner decision of December 1: minimum four characters, no
  maximum or extra composition rules. This differs from the earlier ADR proposal.
- Product archive is reversible; reactivation never republishes automatically. Order history,
  inventory movements, and product/variant identity are retained.

## Verification recorded on December 2

| Check                           | Result                                     |
| ------------------------------- | ------------------------------------------ |
| TypeScript and lint             | Passed in all four repositories            |
| API unit suite                  | 555 passed                                 |
| API authorization suite         | 59 passed                                  |
| Storefront unit suite           | 249 passed                                 |
| Admin Mobile unit suite         | 993 passed                                 |
| POS unit suite                  | 523 passed, 7 skipped                      |
| Catalog management/reactivation | Isolated PostgreSQL acceptance passed      |
| Business settings persistence   | Passed twice from an empty isolated schema |
| Reporting persistence           | Passed twice from an empty isolated schema |
| Customer balances/phone merge   | Isolated PostgreSQL assertions passed      |

Storefront and mobile initially had timing-sensitive failures under concurrent load; their full
suites passed on rerun with `--maxWorkers=2`. Total: 2,379 passing unit/authorization tests.
The local development database had no pending migration through `20261202120000_product_reactivation.sql`.
Full release validation, the complete HTTP/RLS matrix, native-device acceptance, and packaged
Electron recovery gates were not rerun. This evidence is scoped to the reviewed working trees.

## Verification recorded on December 8 (SDK 0.69.0 working trees)

| Check                                | Result                                                        |
| ------------------------------------ | ------------------------------------------------------------- |
| Format, lint, typecheck              | Passed in all four repositories                               |
| API unit suite                       | 598 passed                                                    |
| API live cash-drawer HTTP acceptance | 6 passed (isolated harness, `pnpm test:pos:cash-shifts:http`) |
| POS unit suite                       | 588 passed, 7 skipped                                         |
| Admin Mobile unit suite              | 1050 passed                                                   |
| Storefront unit suite                | 258 passed                                                    |

Not rerun: full release validation, the other isolated persistence/HTTP suites, and a hands-on run of the
cash drawer screens in the packaged Electron app.

## Verification recorded on December 14 (SDK 0.79.0)

| Check                                                       | Result                                                               |
| ----------------------------------------------------------- | -------------------------------------------------------------------- |
| Format, lint, typecheck, build                              | Passed in all four repositories                                      |
| API unit, authorization, OpenAPI, external contracts        | 661, 55, 16 and 22 passed                                            |
| POS unit suite                                              | 628 passed, 7 skipped                                                |
| Admin Mobile unit suite                                     | 1110 passed                                                          |
| Storefront unit suite                                       | 294 passed                                                           |
| API isolated database, RLS, concurrency and HTTP suites     | Passed, except the out-of-date ones named in the hand-over           |
| POS packaged acceptance (origin, SQLite, recovery, offline) | Passed                                                               |
| Every fix by hand on a copy of the shop                     | Passed in the POS, the website and the web version of the mobile app |

Not checked: real printers, a real phone, photo uploads, messages sent on WhatsApp, and the new POS screens while offline.

## Open work and deferred decisions

The ordered list for whoever continues is in the [hand-over](handover.md#7-what-to-do-next).

The [V1 scope inventory](v1-scope-backlog.md) reconciles the original requirements with implemented
features and remaining acceptance/production work; it does not remove earlier requirements.

- **Site-link migration gap:** for a business created before December 2, `20261202210000` marks setup
  completed by insert after `20261202180000` ran its site-link backfill, so `settings_private.storefront_site`
  stays empty and `/storefront/site` returns null. New installations are not affected. The owner's local
  database was patched by hand; no migration fixes it yet.
- The mobile notification follow-up is fixed: counts are scoped to the tenant client/access and
  hidden immediately during changes; every new scope silently baselines its first successful order
  read. Late previous-scope responses are ignored. Related SDK-confirmed stock/order actions now
  clear cached summaries and refresh the badges immediately; request sequencing rejects older
  in-flight reads. Hook and SDK/cache regressions cover scope and action refresh.
- Production payment-provider selection/integration, tax/fiscal requirements, deployment
  hardening, and production operational acceptance remain to be completed or verified.
- Historical COGS/valuation, procurement/Purchase Orders, a visual website/receipt layout builder,
  and role/permission authoring are not implied by the delivered reporting/settings features.
- Runtime acceptance for the changed staff-creation flow and the complete current system still
  needs refresh; older phase acceptance notes are historical evidence.

## Continuing work

1. Inspect local diffs and the relevant source before using a historical phase restriction.
2. Use the SDK version actually pinned by each client and the API's current Zod/OpenAPI contract.
3. Keep database migrations append-only. Test them on owned disposable resources; do not reset
   the shared development database to run a test suite.
4. Reuse the current working branches unless the task calls for a new branch. Fetch/inspect remote
   history before branching or merging, and preserve all existing local changes.
5. Deliver coherent vertical slices with relevant tests and documentation. Do not treat a passing
   local review as evidence that an uncommitted change is released.

Startup and phone testing: [LAN development](../development/lan-development.md).
Test ownership and reset behavior: [the local database](../development/database.md).
