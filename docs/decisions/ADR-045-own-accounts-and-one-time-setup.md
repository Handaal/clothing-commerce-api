# ADR-045: Own accounts everywhere, one business per installation, five-stage setup

Accepted December 2, 2026 at the owner's request. Supersedes ADR-044 (first-business setup for Clerk
accounts) and the Clerk parts of ADR-012/ADR-034. ADR-043 (POS-native username/PIN, no Clerk in the POS)
stays and is extended to Admin Mobile.

## Context

Zee Store receives the platform with an empty database and sets up its own business. The owner asked for:

- setup available on the POS and in Admin Mobile, but done **once**, from either app;
- the whole business set up in setup (details, shop, tills, accounts), **except stock**, which comes later;
- the storefront already connected once hosted, never set up by the shop;
- Clerk removed now, so every app signs in with accounts this platform owns.

## Decision

### Accounts

One account = one identity + one `pos_pin` provider binding. Each account has a **username** (2-31 small
letters, digits, `.`, `-`, `_`), a **PIN** for tills (digits only, at least 4, no maximum, ADR-043) and,
optionally, a **password** for Admin Mobile (at least 10 characters, must not contain the username).
Staff still never have emails. Authorization is unchanged: membership, role and scope decide what anyone
can do; having a password only lets that person sign in to the app.

- `POST /api/v1/auth/login` (username + password) returns an opaque `app_…` session token. Tokens are
  stored only as hashes, last 30 days, and slide at most once an hour. `POST /api/v1/auth/logout` ends one.
- `POST /api/v1/auth/recover` (username + recovery code + new password) resets a forgotten password.
  The owner gets a single-use recovery code right after creation; `POST /api/v1/me/recovery-code` (with the
  current password) issues a new one and `POST /api/v1/me/password` changes the password, which signs out
  the account's other phones.
- `POST /api/v1/staff/{membershipId}/password` sets or removes another member's app password. It requires
  authority over everything that member can do.
- Sign-in and recovery attempts are counted before the secret is checked, under a row lock, for known
  and unknown usernames alike. Every 5 failures lock that username for 30 s, 1 min, 2 min … up to 15 min.
  **Known limit:** anyone can keep a username locked for up to 15 minutes at a time, and there is no
  per-network throttle. A real deployment should add rate limiting in front of the API.
- POS tills keep their HS256 shift tokens from ADR-043. Clerk configuration (`CLERK_*`) is no longer read.

### One business per installation

`GET /api/v1/setup` (no sign-in) answers only `{ phase: "new" | "in_progress" | "completed" }` and reveals
nothing else. `POST /api/v1/setup` with an Idempotency-Key creates the business, its owner account (name,
username, password and PIN) and the owner's admin membership, and returns the tenant ID. The app then
signs the owner in and asks for the one-time recovery code. It required the installation's
**setup code**, `COMMERCE_SETUP_CODE`; since 2026-12-09 it requires the **activation key** instead
([ADR-046](ADR-046-shop-licence-activation-key.md)). A wrong key answers 403 `INVALID_ACTIVATION_KEY`, and
any attempt after a business exists 409 `BUSINESS_SETUP_COMPLETED`.
A retry with the same key and body returns the first answer. The platform is EGP-only, so the business is
always created as Egypt · EGP · Africa/Cairo.

The setup code is handed to the owner with the installation (`.runtime/SETUP-CODE.txt` locally). It is
only useful while no business exists.

### Five setup stages

Business → Shop → Tills → Team → Review. Stock is not part of setup. Endpoints are unchanged
(`GET /api/v1/settings/setup`, `POST …/steps`, `POST …/complete`); migration
`20261202210000_single_setup_stages.sql` reshapes the steps:

- **Business**: created by `POST /api/v1/setup`; later edits go through Settings.
- **Shop**: one shop (branch + home brand + shop stock location) and an optional separate warehouse.
- **Tills**: one or more tills in that shop, the receipt footer, returns (on/off, window, manual refunds)
  and the low-stock threshold.
- **Team**: the owner plus cashiers and managers, each with a username, PIN and monthly salary; a person
  may also get an app password. Every listed person must be able to use a till before continuing.
- **Review**: finishing is permanent. Afterwards everything is changed in Settings.

Saves carry `expectedVersion`; a save made against an older version gets 409 and the app reloads ("changed
on another device"). Each app shows the same progress: a horizontal five-stage line on mobile and a
vertical stage list with each saved value on the POS. Either app can continue where the other stopped.
Businesses that traded before guided setup existed are treated as completed.

### Storefront

`GET /api/v1/storefront/site` names the business the website serves: the first one to finish setup.
The storefront follows it by itself within a minute (SDK 0.64). `STOREFRONT_TENANT_ID` can still pin a
specific business. Until setup finishes the website says the shop is being set up.

## Consequences

- No third-party identity provider. Password storage, recovery, session lifetime and throttling are now
  this platform's responsibility. **A dedicated security review is required before launch.**
- The archived development database's Clerk owner cannot sign in to Admin Mobile. An existing POS admin
  can be given an app password through `setStaffPassword`.
- SDK 0.65.0 carries the account, setup and password operations. The POS, Admin Mobile and storefront all
  vendor it.
- Roles for new accounts are picked by the clients from the assignable catalog: the smallest role that can
  sell, with `staff.manage` only for managers (POS `pickPosRole`, mobile `pickGuidedSetupRole`).
- Changing a person between cashier and manager on the POS (`PATCH /api/v1/pos/staff-logins/{membershipId}`)
  also moves their server role, in the same transaction (migration `20261203120000`). It uses the same rule as
  new accounts, keeps the access scope and any extra roles, never picks Owner, and never grants more than the
  caller holds. The owner cannot be made a cashier (403); the last manager cannot be lost (409
  `LAST_POS_ADMIN`); 409 `POS_ROLE_UNAVAILABLE` means there is no suitable role. Accounts whose POS role was
  changed before this migration are not corrected automatically: change the role and back again.
- Assigning or removing roles directly (Admin Mobile's Staff screen) moves the POS role too, in the same
  transaction (migration `20261203130000`): gaining a role with `staff.manage` makes the POS account a
  manager, losing the last one makes it a cashier, and other roles leave it alone. The cashier's saved POS
  sections are kept. 409 `LAST_POS_ADMIN` refuses to leave the POS without a manager. The till shows the new
  screens at the person's next sign-in. Admin Mobile can remove any role except Owner, and the server refuses
  to remove Owner (403, migration `20261203170000`). Removing a role never adds one: to make a Manager a
  cashier on the phone, assign Cashier first, then remove Manager. The POS does both in one step.
- Only an owner can give out the Owner role or suspend or deactivate an owner (403 `OWNER_REQUIRED`), and the
  last active owner can never be suspended or deactivated, not even by themselves (409 `LAST_OWNER`).
  Migration `20261203180000`; the assignable-role list offers Owner only to owners. Anyone who manages staff
  can reactivate an owner.
- Only an owner can reset another owner's till PIN or app password (403 `OWNER_REQUIRED`, migration
  `20261203190000`). Owners change their own: the password and, for people who manage staff, the till PIN are
  under Admin Mobile's My sign-in. A lone owner who loses both the password and the recovery code cannot be
  helped by a manager. Since [ADR-049](ADR-049-forgotten-pin-and-owner-rescue.md), Shifted can rescue them with
  a signed, single-use rescue key from the till's **Forgot your PIN?**. Keeping the recovery code safe, or
  having a second owner, is still the better plan.
