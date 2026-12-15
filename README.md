# Clothing Commerce API

[Guided shop setup](docs/development/guided-shop-setup.md) connects branches, stockrooms, tills,
accounts and policies with saved progress and actual POS-readiness checks (SDK 0.63.0).

[First-business self-service](docs/decisions/ADR-044-first-business-self-service.md) adds explicit,
authenticated business/owner creation and SDK 0.62.0. `pnpm test:onboarding` validates it in an
owned disposable project; no development or archived data is reset.

The API owns the commerce domain, tenant authorization, PostgreSQL migrations, HTTP/OpenAPI
contracts and `@shifted/clothing-commerce-sdk`. The three independent clients consume packed SDK
artifacts rather than importing this repository's source.

**Current baseline: 2026-12-15, SDK source 0.82.0.** Hosting and releases: [docs/development/releasing.md](docs/development/releasing.md). Read
[current V1 state](docs/platform/current-v1-state.md) for repository/version status and
[recent work](docs/platform/recent-work.md) for the November/December integration slices and
verification evidence. All of it is in Git; nothing is waiting on one computer. These guides do not claim release, deployment, or
production acceptance. New collaborators: [hand-over guide](docs/platform/handover.md).

Current capabilities include catalog/media/publication, stock operations, mixed-brand POS/online
orders, connected tenders/installments/discounts, guest COD and delivered/cash-collected confirmation,
returns/refunds, refused deliveries, expenses, an activity report, customer/supplier balances and reminders, staff/attendance/payroll, operational
settings, and reporting/CSV exports. Reporting adds current-cost profitability, business insights,
and tenant-local sales per day. Latest migrations add numeric channel order numbers, configurable
low-stock levels, and reversible product archive.

- [Product lifecycle](docs/catalog/product-lifecycle.md): archive/reactivate while retaining history;
  reactivation stays unpublished.
- [Customer balances](docs/customers/customer-balances.md): phone merge aliases, paydowns and reminders.
- [Reporting](docs/reporting/reporting-core.md): canonical money/time/currency definitions and estimates.
- [Connected POS sale](docs/pos/connected-pos-sale-v1.md): server-authoritative pricing and exact replay.
- [LAN development](docs/development/lan-development.md): run all components for a phone on Wi-Fi.

Every app signs in with the platform's own accounts (ADR-045): Admin Mobile with username + password, the
POS with username + PIN and server tokens (ADR-043). There is no Clerk. Storefront uses public guest endpoints. The API re-resolves tenant
membership/scopes per request; the database role `service_role` is transport, never application authorization.

## Boundaries and ownership

This repository owns authentication integration, authorization, tenancy,
commerce business rules, background work, external integrations, the database schema, append-only
migrations, and seed tooling. It does not own a storefront, POS interface, or mobile management UI.
All three clients call this API and never access privileged database tables directly.

The Zod schemas in `src/contracts` are the transport source of truth. They generate
`openapi/openapi.json` and are bundled into `@shifted/clothing-commerce-sdk`. The small Next.js
application exists only to host Route Handlers; no visual frontend is included.

## Technology

TypeScript, Next.js Route Handlers, Zod, plain PostgreSQL 17 through `pg`, standard `fetch`,
tsup, Vitest, ESLint, Prettier, and pnpm. There is no Supabase ([ADR-047](docs/decisions/ADR-047-plain-postgresql-no-supabase.md)).
Foundational persistence and RLS use append-only PostgreSQL migrations under
`database/migrations`.

## Install and develop

Requirements: Node.js 24+, pnpm 10.33.1, Git, and Docker for the local database and the database tests.

```bash
pnpm install --frozen-lockfile
pnpm db:start   # creates or starts the database, writes its address to .env, applies migrations
pnpm dev
```

The API listens at `http://localhost:3000` by default. Verify
`http://localhost:3000/api/v1/health`.

## Environment

Copy `.env.example`: the database address (`pnpm db:start` fills it in), the till signing key and the allowed origins. The shop is activated with a
key made for this computer's machine code ([ADR-046](docs/decisions/ADR-046-shop-licence-activation-key.md)). All server credentials are validated at composition; secrets must never use a public
environment prefix. Unit, authorization, persistence, and RLS tests require no production credentials. See [Local authentication](docs/development/authentication-local.md).

## Quality and build

```bash
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm test:authorization
pnpm test:authorization:integration
pnpm test:persistence
pnpm test:catalog:persistence
pnpm test:inventory:persistence
pnpm test:inventory:operations:persistence
pnpm test:rls
pnpm test:catalog:rls
pnpm test:inventory:rls
pnpm test:inventory:operations:rls
pnpm test:catalog:concurrency
pnpm test:inventory:concurrency
pnpm test:inventory:operations:concurrency
pnpm test:inventory:operations:integration
pnpm test:orders:persistence
pnpm test:orders:rls
pnpm test:orders:concurrency
pnpm test:orders:integration
pnpm test:fulfillment:persistence
pnpm test:fulfillment:rls
pnpm test:fulfillment:concurrency
pnpm test:fulfillment:integration
pnpm build
pnpm sdk:pack
```

`test:persistence` requires a running Docker engine. It starts a temporary PostgreSQL 17.6
container, applies migrations and constraint tests twice from an empty schema, and removes the
container. It uses no production credentials.

`test:rls` creates a disposable database, applies migrations and runs 87 pgTAP
assertions using the real `authenticated`, `anon` and `service_role` roles. The current isolated
harness never resets/stops the shared development project. See
[the local database](docs/development/database.md) for ownership and cleanup behavior.

`test:catalog:persistence` applies the complete history twice and runs 47 Product/Variant,
identifier, option, merchandising, and pricing invariants per cycle. `test:catalog:rls` runs 43
catalog-specific pgTAP assertions in an isolated database. `test:catalog:concurrency` runs a
deterministic two-session regression proving the Tenant-scoped category advisory lock blocks
concurrent same-Tenant reparents from committing a cycle. See
[Catalog testing](docs/development/catalog-testing.md).

`test:inventory:persistence` applies the complete history twice and runs 54 inventory ledger,
balance-projection, reconciliation, idempotency-fingerprint, privilege-boundary, and rejection
invariants per cycle. `test:inventory:rls` runs 30 inventory-specific pgTAP assertions in an isolated
database. `test:inventory:concurrency` runs a deterministic seven-scenario regression
proving the balance row lock prevents overselling and duplicate balance creation, that opposing
multi-key operations (including absent-row creation) serialize without deadlock, and that concurrent
idempotent submissions apply stock once while a conflicting payload is rejected. See
[Inventory testing](docs/development/inventory-testing.md).

Phase 2C adds the inventory application service boundary (`src/inventory/`): the intent-named
commands `getInventoryBalance`, `setOpeningStock`, `adjustInventory`, `receiveInventory`,
`issueInventory`, and `transferInventory`, authorized through Phase 1D against the target
`InventoryLocation`(s) and translated into the sanctioned ledger functions — the raw ledger stays
internal. `test:inventory:operations:persistence` and `test:inventory:operations:concurrency` cover
the two new hardened functions (`record_opening`, `record_count_adjustment`), the generic `issue`
exit, and the opening/stale-count races on disposable PostgreSQL; `test:inventory:operations:rls` and
`test:inventory:operations:integration` are the isolated-database grant/metadata and end-to-end suites
(Linux CI authoritative). See [inventory operations](docs/inventory/inventory-operations.md) and
[inventory authorization](docs/inventory/inventory-authorization.md).

`test:authorization` runs the deterministic staff identity and application-authorization suite.
It verifies provider mapping, lifecycle, Permission/AccessScope coupling, resource ownership,
protected Roles, and the privileged-operation gate without a database.

`test:authorization:integration` provisions a disposable database and exercises the
real privileged authorization repository. It requires Docker but no cloud credentials.

`sdk:pack` creates the artifact for `packages/sdk/package.json` (currently `artifacts/shifted-clothing-commerce-sdk-0.61.0.tgz`). During registry bootstrap,
that exact tarball is copied into each client repository's `vendor/` directory and locked by pnpm.
This makes every client independently cloneable and testable without a sibling checkout. After a
private registry is approved, clients replace the vendored artifact locator with an explicit
registry version and upgrade independently.

## Release and deployment responsibility

API and SDK versions are released from this repository. The documented API deployment target uses a
Docker image for an approved Hostinger KVM VPS; local review does not verify deployment status. SDK releases use semantic
versioning and will publish privately (for example GitHub Packages). API, SDK, POS, storefront, and
mobile releases remain independent.

## Documentation index

**New collaborator? Start with the [hand-over guide](docs/platform/handover.md)** (setup, first run,
where the work stands, what to do next). **Then the canonical platform state:**
[`docs/platform/current-v1-state.md`](docs/platform/current-v1-state.md) — reviewed local state,
current SDK/client versions, implemented behavior, open issues, and dated validation evidence.
It is the single "read first" reference for continuing the reviewed local work or starting a new phase.

Use this README as the map; detailed design and operational guidance live under `docs/`.

| Topic                      | Start here                                                                                                                                                                                                                                                               | Covers                                                                                                                                      |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| System architecture        | [System context](docs/platform/system-context.md), [repository boundaries](docs/platform/repository-boundaries.md)                                                                                                                                                       | Service ownership, polyrepo boundaries, and client/API relationships                                                                        |
| Phase 1C-A architecture    | [Foundational persistence architecture](docs/architecture/phase-1c-a-foundational-persistence.md), [domain diagram](docs/architecture/phase-1b-domain-diagram.md)                                                                                                        | Design decisions, ownership, invariants, and Phase 1C-B deferrals                                                                           |
| Architecture decisions     | [Decision records](docs/decisions/)                                                                                                                                                                                                                                      | Accepted/proposed ADRs, including database ownership and physical schema choices                                                            |
| API and contracts          | [API versioning](docs/platform/api-versioning.md), [SDK contract strategy](docs/platform/sdk-contract-strategy.md)                                                                                                                                                       | `/api/v1` compatibility, Zod/OpenAPI ownership, and SDK generation                                                                          |
| Foundational database      | [Foundational schema guide](docs/database/foundational-schema.md)                                                                                                                                                                                                        | Plain-language table meanings, relationships, constraints, and limitations                                                                  |
| Catalog domain             | [Catalog domain](docs/catalog/catalog-domain.md), [catalog persistence](docs/catalog/catalog-persistence.md)                                                                                                                                                             | Product/Variant/options, identifiers, merchandising, pricing, lifecycle, and RLS                                                            |
| Inventory domain           | [Inventory domain](docs/inventory/inventory-domain.md), [inventory persistence](docs/inventory/inventory-persistence.md)                                                                                                                                                 | Operation/movement ledger, balance projection, concurrency, idempotency, and RLS                                                            |
| Inventory operations       | [Inventory operations](docs/inventory/inventory-operations.md), [inventory authorization](docs/inventory/inventory-authorization.md)                                                                                                                                     | Phase 2C application commands, permissions/scopes, results, errors, and idempotency                                                         |
| Fulfillment domain         | [Fulfillment domain](docs/fulfillment/fulfillment-domain.md), [persistence](docs/fulfillment/fulfillment-persistence.md), [authorization](docs/fulfillment/fulfillment-authorization.md), [inventory integration](docs/fulfillment/fulfillment-inventory-integration.md) | Phase 2E immutable physical execution, two-authority + composite proof, atomic inventory issue, idempotency/concurrency, cancellation guard |
| Connected POS sale         | [Connected POS Sale V1](docs/pos/connected-pos-sale-v1.md)                                                                                                                                                                                                               | Phase 2H register context, atomic cash sale, price confirmation, authorization, idempotency, and tax/device deferrals                       |
| Offline POS sale           | [Offline POS V1](docs/pos/offline-pos-v1.md)                                                                                                                                                                                                                             | Device enrollment, bounded grants, canonical signatures, historical prices, ingestion, replay, and reconciliation                           |
| Migrations                 | [Migration guide](docs/database/migrations.md)                                                                                                                                                                                                                           | Authoritative history, adding/reviewing/testing migrations, and rollback philosophy                                                         |
| Docker                     | [Docker strategy](docs/docker/strategy.md), [database testing](docs/docker/database-testing.md), [the local database](docs/development/database.md)                                                                                                                      | Fast PostgreSQL tests, RLS tests, CI, and production direction                                                                              |
| Testing                    | [Development testing guide](docs/development/testing.md), [catalog testing](docs/development/catalog-testing.md), [inventory testing](docs/development/inventory-testing.md)                                                                                             | Unit, authorization, contract drift, catalog/inventory persistence/RLS, build, SDK                                                          |
| Development and releases   | [SDK release guide](docs/development/sdk-release.md)                                                                                                                                                                                                                     | Local commands and the current vendored SDK release workflow                                                                                |
| Identity and authorization | [Identity and authorization](docs/security/identity-and-authorization.md), [local authentication](docs/development/authentication-local.md)                                                                                                                              | Own-account trust boundary, internal identity, Permission/scope evaluation, and operations                                                  |
| Tenant security and RLS    | [Tenant RLS](docs/security/tenant-rls.md), [tenant isolation strategy](docs/architecture/tenant-isolation-strategy.md)                                                                                                                                                   | Implemented application authorization plus database backstop and threat model                                                               |
| Future deployment          | [Deployment boundaries](docs/platform/deployment-boundaries.md), [Docker strategy](docs/docker/strategy.md#intended-production-boundary)                                                                                                                                 | Intended Hostinger KVM/Docker Compose direction; no deployment exists yet                                                                   |
| Troubleshooting            | [Database-test troubleshooting](docs/docker/database-testing.md#troubleshooting), [testing troubleshooting](docs/development/testing.md#troubleshooting-by-layer)                                                                                                        | How to isolate Docker, PostgreSQL, migration, SQL-test, build, and contract failures                                                        |

## Current implementation boundary

Phase 2N adds [Supplier management V1](docs/suppliers/supplier-management-core.md): tenant-owned
suppliers, active/inactive lifecycle, explicit permissions, optional linkage to canonical receiving,
and immutable supplier receipt history. Unit cost and procurement workflows remain deferred.
Run `pnpm test:suppliers:persistence` and `pnpm test:suppliers:integration` using the existing
ownership-validated disposable infrastructure. The additive SDK release is `0.9.0`.

Phase 2O adds [Staff management core](docs/staff/staff-management-core.md): a Staff projection over the
existing identity + membership + RBAC model with membership lifecycle (active/suspend/revoke), role and
access-scope assignment, a subset-of-own anti-escalation rule, and last-staff-admin lockout protection.
Add-staff links an already-provisioned identity (no invitations; staff have no emails). It is operational access management, **not** an HR/payroll system. Assignment options come
from two canonical read-only catalogs — `GET /api/v1/staff/assignable-roles` (filtered to roles whose
permissions the caller already holds) and `GET /api/v1/staff/assignable-scopes` — never from assignments
other staff already hold; role, scope and scope-target **authoring stays deferred**. Run
`pnpm test:staff:persistence` and `pnpm test:staff:rls`. The additive SDK release is `0.11.0`. Phase 2O
remains in progress until Admin Mobile integration of this surface and its runtime acceptance merge.

Phase 2P adds [Promotions V1](docs/promotions/promotions-core.md): shared Storefront/POS quote and
redemption semantics, immutable Order discount allocation, Returns on the net paid basis, and tenant
Promotion/code management. SDK `0.12.1` additionally exposes optional, permission-derived
`getContext().access.promotions` guidance for Admin navigation and read-only UX; API authorization
remains authoritative.

The repository now owns catalog, append-only inventory, canonical Orders, immutable Fulfillments, the
management API, Connected POS Sale V1, and the Phase 2I Offline POS server boundary. A connected cash checkout composes its POS Order, captured
Payment, full Fulfillment, and inventory issue atomically from a server-trusted Register context.
Staff authorization (own accounts since ADR-045) remains the privileged human boundary; signed offline ingestion uses
previously issued device authority. Production payment-gateway, customer authentication, tax-engine,
loyalty, production Docker image/Compose, and deployment work remain deferred. Fiscal/tax compliance
must be completed before a production deployment where required.

### Historical Phase 2A/2B boundary

Phase 2A adds tenant-owned Product, ProductVariant, identifier, option, Category, Collection, and
base-price persistence plus deny-by-default RLS. Phase 2B adds the inventory foundation — the
append-only operation/movement ledger, the transactionally maintained on-hand balance projection
keyed by `ProductVariant + InventoryLocation`, the private atomic mutation path, and inventory RLS —
without any sales, receiving, returns, transfer, purchasing, costing, or reservation workflow.
Clerk-backed staff authorization remains the privileged boundary. There is still no catalog/public
auth endpoint, Permission seed, customer authentication, order/payment workflow, storefront/POS UI,
production Docker image/Compose file, or deployment.
