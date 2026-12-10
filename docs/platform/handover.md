# Collaborator hand-over

**Updated:** 2026-12-09. Start here if you are picking up the Clothing Commerce Platform. This page tells
you how to get it running, where the work stands, and what to do next. For detail, follow the links.

## 1. What the platform is

One shop's commerce system: a central API and three apps that use it.

| Repository                       | What it is                                                     | Stack                   |
| -------------------------------- | -------------------------------------------------------------- | ----------------------- |
| `clothing-commerce-api`          | All business rules, database, HTTP API, and the SDK            | Next.js + Supabase      |
| `clothing-commerce-pos`          | Cashier desktop app for the shop, works offline for cash sales | Electron + Vite + React |
| `clothing-commerce-admin-mobile` | Owner/manager phone app (products, stock, orders, reports)     | Expo / React Native     |
| `clothing-commerce-storefront`   | Customer website: catalog, cart, cash-on-delivery checkout     | Next.js                 |

All four live on GitHub under `Handaal/`. Clone them side by side into one folder (the owner calls it
`Zee`); that folder is **not** a Git repository, so commit and push inside each repository only.

The API builds the SDK package `@shifted/clothing-commerce-sdk`. The three apps never import API source:
they install a packed copy (`vendor/shifted-clothing-commerce-sdk-<version>.tgz`) pinned in their
`package.json`, checked by an SHA-256 test. See [SDK workflow](#5-changing-the-api-contract).

## 2. Where the work stands

| Repository   | Merged branch                     | Merged pull request into `main`                                                                                |
| ------------ | --------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| API          | `feat/pos-pin-provider`           | [Handaal/clothing-commerce-api#40](https://github.com/Handaal/clothing-commerce-api/pull/40)                   |
| POS          | `feat/pos-pin-login`              | [Handaal/clothing-commerce-pos#16](https://github.com/Handaal/clothing-commerce-pos/pull/16)                   |
| Admin Mobile | `feat/mobile-ui-refresh-sdk-0.19` | [Handaal/clothing-commerce-admin-mobile#24](https://github.com/Handaal/clothing-commerce-admin-mobile/pull/24) |
| Storefront   | `feat/home-hero-redesign`         | [Handaal/clothing-commerce-storefront#10](https://github.com/Handaal/clothing-commerce-storefront/pull/10)     |

- Everything up to **SDK 0.69.0** (the cash drawer count per shift, December 8) is merged into `main`
  in all four repositories; work from `main`. **SDK 0.70.0** (shifts per cashier and the business day)
  and **SDK 0.71.0** (shift report, cash in/out, manager approvals, backups; both December 9) are local and
  uncommitted, as is **SDK 0.72.0** (shop licence: machine code + activation key, ADR-046; private key in the
  git-ignored `tools/keys/`, back it up); their two migrations are not yet on the shop database. Latest feature: [POS cash drawer](../pos/cash-drawer-shifts.md)
  and [recent work](recent-work.md#cashier-shifts-and-the-business-day--december-9-sdk-0700).
- Not merged, released, or deployed anywhere. There is no production environment yet.

[Current V1 state](current-v1-state.md) is the full snapshot: features, decisions, test evidence, open work.
[Recent work](recent-work.md) explains each change since late November, with its migration and SDK version.

## 3. Get it running on your machine

Requirements: Node 24+, pnpm 10.33.1, Docker Desktop, Git. On Windows use PowerShell.

```powershell
cd clothing-commerce-api
pnpm install --frozen-lockfile
pnpm exec supabase start            # full local Supabase; applies every migration on first start
pnpm exec supabase status           # copy the API URL and service_role key from here
Copy-Item .env.example .env         # then fill SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY,
                                    # POS_AUTH_SIGNING_KEY, COMMERCE_CORS_ALLOWED_ORIGINS
pnpm dev                            # http://localhost:3000/api/v1/health
```

Then in each app repository: `pnpm install --frozen-lockfile`, copy `.env.example` to `.env` (the API
address is `http://localhost:3000`), and `pnpm dev`. Run the storefront on port 3001
(`pnpm dev --port 3001`) so it does not clash with the API. Set the API's allowed origins to
`COMMERCE_CORS_ALLOWED_ORIGINS=http://localhost:3001,http://127.0.0.1:5173,http://127.0.0.1:4173`
(storefront, POS in development, packaged POS), plus `http://localhost:8081` for Admin Mobile on the
web. Each README's configuration section explains its values. To use a
phone on the same Wi-Fi, see [LAN development](../development/lan-development.md).

The `supabase start` above is fine on **your own** machine. On the owner's machine the local database
holds real shop data: there, never run `supabase start/reset/stop` in the repository and never prune
Docker volumes. The owner uses a private helper (`Zee/.runtime/database.ps1`) that is not in Git.

### First run: create the business

There are no seed scripts that work today (the old fixture scripts need Clerk, which was removed; see
[the note](../development/commerce-fixture.md)). Instead:

1. Open the POS or Admin Mobile. Both show **Create your business** with this computer's machine code.
   Make an activation key for it: `node tools/license-gen.mjs <MACHINE-CODE> "<shop>"` (needs the private
   key in `tools/keys/`, from the owner; see [ADR-046](../decisions/ADR-046-shop-licence-activation-key.md)).
2. Paste the activation key, then enter the business
   details, and the owner's name, username, PIN (for tills) and password (for the phone app).
   Write down the recovery code.
3. Finish the five setup stages (Business, Shop, Tills, Team, Review) in either app.
4. Add products and stock. The storefront links itself to the business within a minute.

Sign-in: Admin Mobile uses username + password; the POS uses username + PIN; the storefront has no
sign-in. See [local authentication](../development/authentication-local.md) and ADR-045.

## 4. Checks before you push

In every repository you touched:

```powershell
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
```

The API also has slower suites that each start their own throwaway database in Docker (they never touch
your dev database). Run the ones for the area you changed, e.g. `pnpm test:pos:cash-shifts:http`,
`pnpm test:reporting:persistence`, or all of them with `pnpm test:all`. See
[testing](../development/testing.md) and [local Supabase](../development/supabase-local.md).

## 5. Changing the API contract

1. Add a migration in `supabase/migrations/` (append-only: never edit one that is already committed).
2. Update the Zod schemas in `src/contracts/`, the service/route, and `src/openapi/document.ts`.
3. Bump `packages/sdk/package.json`, the version test in `packages/sdk/src/index.test.ts`, and
   `packages/sdk/README.md`; add the client methods in `packages/sdk/src/index.ts`.
4. `pnpm openapi:generate && pnpm sdk:pack` writes `artifacts/shifted-clothing-commerce-sdk-<v>.tgz`.
5. In each app: copy the tarball to `vendor/`, delete the old one, update `package.json`, run
   `pnpm install`, and update the SHA-256 in its pin test (`tests/boundaries.test.ts` in the POS,
   `src/sdk-artifact.test.ts` in Admin Mobile) and the version in its README.
6. Record the change in [recent work](recent-work.md) and [current V1 state](current-v1-state.md).

More: [SDK release](../development/sdk-release.md), [SDK consumption](../sdk/consumption.md).

## 6. House rules the owner cares about

- **Plain wording in the apps.** Shop staff use them: no technical terms ("sync", "tenant", "idempotent").
- **Every screen in English and Arabic.** POS strings: `src/renderer/shell/i18n.tsx`; Admin Mobile:
  `src/i18n/catalog.ts`. Arabic layouts are right-to-left.
- **The API decides.** Prices, stock, money, permissions and order rules live in the API and database.
  Apps may preview, never decide.
- **The POS keeps its secure Electron boundary:** the screen code reaches the computer only through
  fixed preload functions. Offline sales are saved first and sent later with the same id.
- Orders are numbered 1… for the shop (POS) and 2… for the website.
- Staff never have email addresses; there are staff with no sign-in and staff with a POS username + PIN.
- One business per installation. A cart may mix brands.
- One commit per repository per change; do not open new PRs unless agreed. Each repository's
  `AGENTS.md` has its own rules; read it first.

## 7. What to do next

1. **Apply the cash drawer migration** `20261208120000` to the owner's shop database, only with their
   approval, then restart the database stack so the new schema is exposed.
2. **Owner decisions to confirm** for the cash drawer: one shift per till (not per cashier), the cashier
   does not see the expected amount before counting, and a forgotten open shift is closed "not counted".
   Cash in/out of the drawer (paying a supplier, a bank drop) is not built.
3. **Fix the site-link migration gap** (businesses created before 2026-12-02 get no website link): see
   [open work](current-v1-state.md#open-work-and-deferred-decisions).
4. **Security review of the own sign-in** (passwords, PINs, recovery codes, sessions) before any launch.
5. **Not verified by hand:** printing on a real thermal printer, the product lifecycle report with real
   history, the cash drawer screens in the packaged POS app.
6. **Before launch:** payment provider, tax/fiscal rules, deployment and hosting, production acceptance.
   See the [V1 scope inventory](v1-scope-backlog.md).
7. Update the dev fixture scripts (`scripts/provision-dev-*.mjs`) for own accounts so a sample shop can be
   seeded without clicking through setup.

## 8. Where things are documented

| Topic                       | Document                                                                |
| --------------------------- | ----------------------------------------------------------------------- |
| Whole-platform snapshot     | [current-v1-state.md](current-v1-state.md)                              |
| Changes since late November | [recent-work.md](recent-work.md)                                        |
| Architectural decisions     | `docs/decisions/ADR-*.md` (ADR-042 offline POS, 043 PINs, 045 accounts) |
| Domain guides               | `docs/<area>/` (catalog, inventory, orders, returns, reporting, pos, …) |
| POS details                 | POS `README.md` and `docs/current-client-work.md`                       |
| Admin Mobile details        | Admin Mobile `README.md` and `docs/current-client-work.md`              |
| Storefront details          | Storefront `README.md`                                                  |
