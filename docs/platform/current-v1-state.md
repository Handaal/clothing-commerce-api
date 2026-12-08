# Clothing Commerce Platform — Current V1 State

**Reviewed:** 2026-12-02. **Scope:** the four local working trees in the Zee workspace.
This is an implementation and handoff snapshot, not a release or production-readiness declaration.
Uncommitted features are included because they are the current continuation baseline. Remote merge
status was not reverified during this review; do not describe these working trees as merged.

Read this file, the target repository's `AGENTS.md`, and the relevant domain guide before editing.
[Recent work](recent-work.md) records the latest migrations, SDK additions, client work, and evidence.
The [superseded state snapshot](history/state-before-2026-12-02.md) preserves earlier phase history.

## Repository and SDK baseline

| Repository   | Local branch                      | Reviewed HEAD | SDK               |
| ------------ | --------------------------------- | ------------- | ----------------- |
| API          | `feat/pos-pin-provider`           | `837b51a`     | source `0.68.0`   |
| POS          | `feat/pos-pin-login`              | `7466dfe`     | vendored `0.68.0` |
| Admin Mobile | `feat/mobile-ui-refresh-sdk-0.19` | `9b16e48`     | vendored `0.68.0` |
| Storefront   | `feat/home-hero-redesign`         | `427f721`     | vendored `0.68.0` |

These commits date to November 26. Substantial later work is uncommitted in every repository;
preserve it when branching or preparing changes. Branch names retain older feature/version names.
The prior API `0.61.0` artifact and the then-POS/Admin Mobile vendored copies had identical SHA-256 hashes.
On December 3 all three clients moved to `0.66.0` (order confirmation and receipt design); the tarball's
SHA-256 is `305e39706dd3eaa06f305a3b3098fbc87aa880e8af6b888fb38e42dc5238cf00`. On December 7 all three moved to
`0.68.0` (storefront-control audit fixes, see [recent work](recent-work.md)); SHA-256
`a0161523d25905f76d4023c179ed2e527c51387be3f98aa0ef5f10970ce171b3`.

The workspace root is a container, not a Git repository. Commit, branch, and push within each repo.
All four require Node >= 24 and pnpm 10.33.1. There are no cross-repository source imports or workspace
dependencies: the API owns the packed `@shifted/clothing-commerce-sdk` contract.

## Ownership and authentication

| Component    | Responsibility                                                               | Authentication                                                                      |
| ------------ | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| API          | Domain rules, tenant authorization, database migrations, HTTP/OpenAPI, SDK   | Verifies its own app sessions and POS-native tokens, then re-resolves authorization |
| Admin Mobile | Owner/manager operations, website content, first-business setup              | Username + password (`app_…` session token), ADR-045                                |
| POS          | Cashier desktop, durable local commands, bounded emergency offline sale/sync | POS-native username/PIN (ADR-043); first-business setup with the setup code         |
| Storefront   | Published catalog, browser cart, guest checkout and after-purchase requests  | Public API context; guest checkout and number/phone tracking                        |

Supabase service-role credentials are server transport credentials, never application authorization.
Every client uses the API; none accesses privileged business tables directly. The POS keeps tokens,
keys, and SQLite in Electron main behind fixed typed preload operations.

## Current implemented capabilities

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
- Cashier discounts are connected-only and applied after the winning promotion; any operator who
  can sell can currently discount. There is no role-specific discount cap or manager-approval flow.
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

## Open work and deferred decisions

The [V1 scope inventory](v1-scope-backlog.md) reconciles the original requirements with implemented
features and remaining acceptance/production work; it does not remove earlier requirements.

- Mobile global search currently renders failed reads as empty results.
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
Test ownership and reset behavior: [local Supabase](../development/supabase-local.md).
