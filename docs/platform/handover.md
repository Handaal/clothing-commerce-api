# Collaborator hand-over

**Updated:** 2026-12-14. Start here if you are picking up the Clothing Commerce Platform. This page tells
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

**All work is in Git.** Everything up to **SDK 0.79.0** (December 14) is on `main` through these pull
requests. Start every new change from an up-to-date `main`.

| Repository   | Branch                    | Pull request into `main`                                                                                       | SDK               |
| ------------ | ------------------------- | -------------------------------------------------------------------------------------------------------------- | ----------------- |
| API          | `feat/home-promise-boxes` | [Handaal/clothing-commerce-api#43](https://github.com/Handaal/clothing-commerce-api/pull/43)                   | source `0.79.0`   |
| POS          | `feat/home-promise-boxes` | [Handaal/clothing-commerce-pos#18](https://github.com/Handaal/clothing-commerce-pos/pull/18)                   | vendored `0.79.0` |
| Admin Mobile | `feat/home-promise-boxes` | [Handaal/clothing-commerce-admin-mobile#29](https://github.com/Handaal/clothing-commerce-admin-mobile/pull/29) | vendored `0.79.0` |
| Storefront   | `feat/home-promise-boxes` | [Handaal/clothing-commerce-storefront#12](https://github.com/Handaal/clothing-commerce-storefront/pull/12)     | vendored `0.79.0` |

- **Done:** the shop runs end to end. Catalog, stock, suppliers, till sales (cash, card, InstaPay, wallet,
  split, instalments), returns and refunds, cash drawer shifts, manager approvals, customer balances,
  staff, attendance and payroll, expenses, reports, an activity report, the website with cash on delivery in
  English and Arabic, and an owner phone app.
- **Latest round (0.79.0):** a walk through the shop as customer, cashier, manager and owner, and the fixes
  for what it found. See [recent work](recent-work.md#role-audit-fixes--december-14-sdk-0790).
- **Not done:** there is no production environment, no online card payment, and the app has not been tested
  on real printers or built for the phone stores. The full list is in [what to do next](#7-what-to-do-next).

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

**Updating an existing copy:** after `git pull`, run `pnpm install --frozen-lockfile` in every repository and
apply new migrations (`pnpm exec supabase migration up --local`) **before** using the new API code. The API
reads the new columns straight away, so an API on an older database answers 500 (for example "website
orders" on the till). Back up first if the database holds anything you need.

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

These suites are **out of date, not broken code**, and still need rewriting or deleting:
`test:pos:offline:returns-client` and `test:pos:offline:adr042-client` (offline returns and stock partitions were turned off),
the POS `run-offline-returns-acceptance.mjs` for the same reason, and three checks in `test:online:integration` (written
before the website linked itself to the shop and before customers with one phone number became one person). In Admin Mobile,
`pnpm test:runtime` needs its own disposable server and is not part of the normal checks.

Two traps worth knowing. The plain `*:persistence` suites run as a database superuser, so they hide missing
permissions: also run a `*:http`, `*:rls` or `*:integration` suite when a database function reads a new table
or locks a row. And on Windows, files may change only in their line endings; check `git diff` before
committing.

## 5. Changing the API contract

1. Add a migration in `supabase/migrations/` (append-only: never edit one that is already committed).
2. Update the Zod schemas in `src/contracts/`, the service/route, and `src/openapi/document.ts`.
3. Bump `packages/sdk/package.json`, the version test in `packages/sdk/src/index.test.ts`, and
   `packages/sdk/README.md`; add the client methods in `packages/sdk/src/index.ts`.
4. `pnpm openapi:generate && pnpm sdk:pack` writes `artifacts/shifted-clothing-commerce-sdk-<v>.tgz`.
5. In each app: copy the tarball to `vendor/`, delete the old one, update `package.json`, run
   `pnpm install`, and update the SHA-256 in its pin test (`tests/boundaries.test.ts` in the POS,
   `src/sdk-artifact.test.ts` in Admin Mobile) and the version in its README.
6. Update the version in the root, POS, Admin Mobile and Storefront READMEs. The SDK README is part of the
   packed file, so finish it **before** packing: any later edit changes the SHA-256.
7. Record the change in [recent work](recent-work.md) and [current V1 state](current-v1-state.md).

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
- **Approvals:** the instant-discount limit applies to everyone except the holder of the protected Owner role.
  A discount approval covers the amount the manager saw; a bigger discount needs a new one. A cashier may
  start a return, and a manager approves it on the spot with their till PIN.
- **Money is never guessed:** a refund goes back the way the customer paid, and what is returned on an
  instalment sale first comes off what they still owe.
- **Save buttons appear only after a change** (POS `SaveBar`), and each app asks before losing typed work.
- The owner's running apps are development servers on the real shop database. Work that needs a migration
  belongs in a separate copy until the migration is applied.
- One commit per repository per change; do not open new PRs unless agreed. Each repository's
  `AGENTS.md` has its own rules; read it first.

## 7. What to do next

In this order. Nothing here blocks daily use of the shop on one computer.

**The owner decides or fills in (no code):**

1. Website content: replace the test texts, test products and repeated photos, and fill in the WhatsApp number
   (Website › Site text). Turn on the Arabic website there when the Arabic texts are ready.
2. Set the shop's time zone to Africa/Cairo (Settings › Business) so a day starts and ends at the right hour.
3. Turn on "Allow manual refunds" (Settings › Returns & refunds), or tills can take goods back but not record
   the money handed over.
4. Enter cost prices: profit leaves out every item without one, and says so.
5. Pricing rules to confirm: website sale prices do not apply at the till; items already on sale still count in
   "buy X get Y" offers; website orders count as sales as soon as they are placed, before they are confirmed.

**Development, before a public launch:**

6. **Security review** of the own sign-in (passwords, PINs, recovery codes, sessions) and the licence check.
7. **Hosting and deployment:** no environment, domain, HTTPS, monitoring or off-site backups exist yet.
8. **Online payment:** pick a provider; only cash on delivery works today.
9. **Tax and fiscal rules:** receipts can show VAT lines, nothing more.
10. **Phone app builds:** there is no `eas.json` or iOS bundle identifier. Face ID and Android alerts only work in
    an installed build, not in Expo Go. A few Expo packages are a patch version behind (`npx expo install --check`).

**Development, smaller:**

11. Try by hand on real hardware: thermal printer, label printer, barcode scanner, a real phone.
12. Rewrite or remove the out-of-date suites listed in [checks before you push](#4-checks-before-you-push).
13. Admin Mobile cannot give a till sign-in to a person who was added without one; the POS can.
14. The site-link gap for businesses created before 2026-12-02: see
    [open work](current-v1-state.md#open-work-and-deferred-decisions).
15. The dev fixture scripts (`scripts/provision-dev-*.mjs`) still expect Clerk; make them work with own accounts.
16. Some HTTP routes are missing from `openapi/openapi.json`; the
    [API inventory](implemented-api-inventory-2026-12-13.md) lists them.

## 8. Where things are documented

| Topic                       | Document                                                                             |
| --------------------------- | ------------------------------------------------------------------------------------ |
| Whole-platform snapshot     | [current-v1-state.md](current-v1-state.md)                                           |
| Changes since late November | [recent-work.md](recent-work.md)                                                     |
| Every feature, by app       | [implemented-capabilities](implemented-capabilities-2026-12-13.md)                   |
| Every HTTP route            | [implemented-api-inventory](implemented-api-inventory-2026-12-13.md)                 |
| Architectural decisions     | `docs/decisions/ADR-*.md` (ADR-042 offline POS, 043 PINs, 045 accounts, 046 licence) |
| Domain guides               | `docs/<area>/` (catalog, inventory, orders, returns, reporting, pos, …)              |
| POS details                 | POS `README.md` and `docs/current-client-work.md`                                    |
| Admin Mobile details        | Admin Mobile `README.md` and `docs/current-client-work.md`                           |
| Storefront details          | Storefront `README.md`                                                               |
