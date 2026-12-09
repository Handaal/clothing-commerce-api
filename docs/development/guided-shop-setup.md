# Guided shop setup

Setup runs **once per installation**, from the POS or from Admin Mobile, and either app can continue where
the other stopped ([ADR-045](../decisions/ADR-045-own-accounts-and-one-time-setup.md)). It sets up the whole
business except stock: products and stock are added afterwards in Inventory.

## Stages

| Stage    | What the owner sets                                                                              |
| -------- | ------------------------------------------------------------------------------------------------ |
| Business | Setup code, business name, phone, optional legal name/tax ID/email; then the owner's account     |
| Shop     | Shop name, home brand, address, the shop's stock area, and an optional separate warehouse        |
| Tills    | One or more tills, the receipt footer, returns (on/off, window, manual refunds), low-stock alert |
| Team     | Cashiers and managers: name, username, PIN, monthly salary, optional Admin app password          |
| Review   | Everything above, each with Change; Finish is permanent                                          |

Country, currency and time zone are fixed at Egypt · EGP · Cairo time: the platform works in Egyptian
pounds only. A warehouse is never used as a shop or a till's stock source.

## How it works

`GET /api/v1/setup` (no sign-in) tells an app whether to show "create the business", "sign in and continue
setup" or the normal sign-in. It answers only the phase. `POST /api/v1/setup` creates the business and its
owner (see ADR-045). Everything after that uses the signed-in owner:

- `GET /api/v1/settings/setup` returns the saved stages, the current records, the team's readiness and a
  `version`.
- `POST /api/v1/settings/setup/steps` saves one stage with `expectedVersion`. A save against an older
  version is refused with 409; the apps then reload ("changed on another device") instead of overwriting.
  An exact replay returns the first answer. A tenant advisory lock serializes saves.
- `POST /api/v1/settings/setup/complete` finishes setup after re-checking the current facts.

Reading needs tenant-wide `settings.read`, `staff.read`, `staff.manage`, `catalog.read` and
`inventory.read`; saving also needs `settings.manage`. The HTTP boundary supplies the verified tenant and
actor; a stage body cannot name either. Staff screens for people without these grants say the owner must
finish setup.

The Team stage creates accounts with the normal staff operations (`createPosLogin`, `setCompensation`,
`setStaffPassword`). The apps choose the server role from the assignable catalog: the smallest role that
can sell (`orders.create`, `orders.fulfill`, `orders.read`, `payments.capture`, `inventory.issue`), with
`staff.manage` only for managers. A person can continue only when every listed account can use a till:
the five checks match `PosSaleService` on the shop and its stock location. Inactive or unlinked accounts
are reported as blocked. The readiness answer never contains a PIN or password verifier.

## The apps

- **Admin Mobile** (`src/onboarding`): a horizontal five-stage line that fits a phone without scrolling,
  one stage per screen, English/Arabic, light/dark and reduced motion.
- **POS** (`src/renderer/setup`): a vertical stage list on the left (right in Arabic) showing each saved
  value ("Shop · Nasr City", "Tills · 2 tills"). Only reached stages can be opened. A till that cannot
  reach the server never offers setup; it keeps asking every 15 seconds.

After finishing, the POS asks which till this computer is, and the website links itself to the business
within a minute.

## Validation

`pnpm test:setup` owns a disposable Supabase project. Unit and UI tests cover the stage bodies, versioned
saves, replay, the 409 reload, blocked accounts, server-checked completion and Arabic text parity. On the
local machine, create a new empty database with `node .runtime/new-empty-database.mjs` (after
`.runtime/database.ps1 -Action stop`); it writes a new setup code to `.runtime/SETUP-CODE.txt`. Never reset
or change the archived volumes.
