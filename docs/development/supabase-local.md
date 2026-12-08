# Local Supabase development and test isolation

The shared development project is `clothing-commerce-api`, configured in `supabase/config.toml`.
It may contain manually entered shop data. Test suites must own separate disposable resources.
This guide reflects the restored isolated runners as of December 2, 2026; old shared-reset
instructions no longer describe `test:rls` or `test:catalog:rls`.

## Environment responsibilities

| Environment           | Owner and purpose                                                                                |
| --------------------- | ------------------------------------------------------------------------------------------------ |
| Shared local Supabase | Manually running API/clients, storage, existing identities and business data                     |
| Disposable PostgreSQL | Per-run `rt-<hex>` containers, no published port, tmpfs, migration/persistence/concurrency proof |
| Disposable Supabase   | Unique `rt-<hex>` project/workdir/ports for real API roles, RLS and HTTP integration             |

Node >= 24, pnpm 10.33.1 and Docker are required. The repository pins the Supabase CLI in
`package.json`; tests use local fixtures and do not need production/cloud credentials.

## Running the actual application

### Archived data and fresh local testing (December 2)

The owner requested a completely empty database, including business and owner access. The original
`clothing-commerce-api` Docker containers are now stopped; their database and media volumes are
retained. The active local development stack is a separate `clothing-commerce-fresh-*` project on
the same ports. No business fixtures or identities were provisioned in it. Database migrations,
system permissions and infrastructure metadata remain necessary for the application to run.

From the Zee workspace root, inspect `.runtime/active-database.json` for the authoritative project
and workdir. Use the explicit active-project helper rather than the repository's default commands:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .runtime/database.ps1 -Action status
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .runtime/database.ps1 -Action start
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .runtime/database.ps1 -Action migrate
```

The helper copies current migrations into the active workdir before start/migrate. `stop` retains
data volumes. Do not run the repository's hard-coded development provisioners unchanged: they
target the archived original container. New business/owner provisioning needs an explicit active
project target. The first-business setup screen now provides the supported path: apply migration
`20261202140000`, sign in to Admin Mobile with an eligible Clerk account, and explicitly create
the new business. See [ADR-044](../decisions/ADR-044-first-business-self-service.md).
Clerk accounts live outside this local database and were not deleted.

The workspace's `database-archives/20261202174724/README.md` documents the snapshot and restoration.
It contains a PostgreSQL dump/globals, cold volume archives, original environment configuration,
migrations, checksums, and the full POS profile including its local queues and keys. Recovery was
verified by booting a restored database copy without network access and matching 167 application,
auth and storage table counts. These are private local artifacts and must not be committed or shared.
The storefront currently has an unprovisioned placeholder tenant and no brand binding; replace
those ignored environment values when a new business is provisioned. A changed context also
starts a fresh browser cart. Reload native/mobile clients after switching databases; their external
Clerk sign-in can remain, but it grants no local business membership.

`pnpm supabase:start` intentionally starts a minimal database-only stack. The application also
needs PostgREST/Kong, and media needs Storage. See [LAN development](lan-development.md) for a
full local app startup and phone-reachable origins.

```powershell
docker ps --filter name=clothing-commerce-api
pnpm supabase:status
```

Status can print local credentials. Keep output private and out of versioned files.
`supabase/config.toml` defines PostgreSQL 17, port 54322, disabled seeds and the exact exposed
schemas required by server RPC repositories. API/storage ordinarily use port 54321.

Private schema exposure is discoverability, not authorization: privileges, hardened
SECURITY DEFINER entrypoints, non-login writer/reader roles and RLS still enforce the boundary.
Keep the schema list synchronized with server usage and `tests/postgrest-schema-exposure.test.ts`.

## Test commands and ownership

```powershell
pnpm test:persistence
pnpm test:catalog:management
pnpm test:settings:persistence
pnpm test:reporting:persistence
pnpm test:rls
pnpm test:catalog:rls
```

Persistence runners apply migrations in their own PostgreSQL container and clean up that container.
Some reset their owned schema for a second fresh pass; that is not a reset of development data.

`scripts/test-rls.mjs` and `test-catalog-rls.mjs` now delegate to
`scripts/isolated-supabase-suite.mjs`: unique temporary project/workdir, explicit CLI workdir,
sanitized child environment, loopback/binding guards and ownership-verified cleanup through
`returns-test-resources.mjs`. They run 87 and 43 pgTAP assertions respectively. They do not
reset or stop `clothing-commerce-api`, call shared `supabase stop`, or prune unrelated resources.
Other restored RLS/integration wrappers use the same boundary; inspect a runner before extending it.

`test:dev:provisioning` and `test:dev:commerce-fixture` remain disabled/fail-closed because their
child provisioners target the shared container. `test:online:integration` has an isolated runner
but is excluded from the green aggregate gate while fixtures/expectations are reconciled.
The `package.json` `__comment:test:all` documents the authoritative suite membership.

## Explicitly destructive development commands

`pnpm supabase:reset` runs `supabase db reset --local --no-seed` against the configured shared
project. `pnpm supabase:stop` uses `supabase stop --no-backup`. These are database lifecycle
operations, not prerequisites for running tests or starting the clients. Use them only for an
explicitly intended disposable reinitialization after dealing with any data that must be retained.
The current app startup/review does not require either command.

Never point a test at a remote database, supply production credentials to its environment, remove
ownership/binding guards, or rewrite an applied migration to correct a newer rule. Add an
append-only migration and extend the relevant isolated proof.

## December 2 evidence and troubleshooting

Catalog management/reactivation, settings (twice), reporting (twice), and customer balance/phone
merge assertions passed on disposable PostgreSQL. Local development migration inspection showed
no pending migration through `20261202120000`. The full Supabase RLS/HTTP matrix was not rerun.

Docker unavailable/image pull failures are environment failures, not permission bypass requests.
A missing private RPC/schema requires checking the applied migrations and configured schema
exposure, then its grants; do not disable RLS to make a repository call succeed. If cleanup is
interrupted, use the runner's ownership-aware resources tooling, not broad Docker pruning.

For the original data-loss incident and guard rationale, see
[test isolation](phase-2m-test-isolation.md).
