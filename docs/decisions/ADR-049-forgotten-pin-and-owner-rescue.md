# ADR-049: Forgotten till PIN, and the owner rescue

- Status: proposed (2026-12-17); built, waiting for the owner's OK to ship
- Changes: [ADR-045](ADR-045-own-accounts-and-one-time-setup.md) (closes its "lone owner" known limit)
- SDK `0.87.0`, migration `20261223120000_pin_recovery_owner_rescue.sql`

## Context

Staff have no email addresses, so nobody can be sent a reset link. Before this ADR:

- the till sign-in had no "forgot PIN" at all: a forgotten PIN meant finding a manager, who signed in and
  changed it on the Team page;
- the recovery code could only reset the Admin Mobile password;
- an owner who lost the password **and** the recovery code could not be helped by anyone in the shop,
  because only an owner may reset an owner (migration `20261203190000`). With one owner, the shop was locked
  out of its own management for good, short of hand-editing the database.

## Decision

The till's PIN pad gets a **Forgot your PIN?** link (also on the "type your username" step). It offers three
ways back in. All three are public API calls checked by the server. None of them signs anyone in: afterwards
the person signs in with the new PIN as usual.

1. **A manager is here** — `POST /api/v1/auth/reset-pin` `{ managerUsername, managerPin, username, newPin }`.
   The manager's PIN is checked exactly like a sign-in (same lockout), the API resolves the manager's own
   authorization, and then runs the Team page's `setPin`: `staff.manage`, never more than the manager holds,
   only an owner resets an owner. A cashier is refused with 403 `MANAGER_REQUIRED`.
2. **I have my recovery code** — `POST /api/v1/auth/recover-pin` `{ username, recoveryCode, newPin }`. Same
   attempt counting as the password recovery. The code is used up and a **new code is returned, shown once**,
   so the person is never left without one (they may have forgotten the password too).
3. **I'm the owner and lost my recovery code** — the rescue, for owners only:
   - The till asks `POST /api/v1/auth/rescue-code` `{ username }` and shows a 20-character **request code**
     (`XXXXX-XXXXX-XXXXX-XXXXX`).
   - The owner calls Shifted and reads it out. **Shifted checks that the caller really is the owner** (call back
     on the number on file, or in person), then runs
     `node tools/owner-rescue-gen.mjs <REQUEST-CODE> <username> [--hours N]` and sends back the **rescue key**.
   - The owner types the key with a new PIN: `POST /api/v1/auth/rescue` `{ username, rescueKey, newPin }`. The
     owner gets the new PIN and a new recovery code (shown once). With that code, Admin Mobile's
     "I forgot my password" sets a new password. An owner with no app password gets one nobody knows,
     which that code then replaces.

### How the rescue key is bound

- The key is signed with the **licence key pair** (Ed25519, [ADR-046](ADR-046-shop-licence-activation-key.md)):
  `typ: "zee-owner-rescue"`, `product: "zee"`, `req`, `user`, `iat`, `exp`. A licence key can never be used
  as a rescue key, nor the other way round. Keys are refused after `exp`, and anything older than 48 hours
  is refused whatever its `exp` says.
- The request code is an HMAC (keyed with the server's `POS_AUTH_SIGNING_KEY`) of the business, the username
  and a **marker**: a SHA-256 of the owner's current PIN, password and recovery-code verifiers
  (`staff_private.account_rescue_marker`). So:
  - it reveals nothing. Every username gets a code, owners or not, and without the server's key nobody can
    tell an owner's code from anyone else's;
  - a key works **once**: using it changes the PIN and the recovery code, so the marker changes. The database
    re-checks the marker under a row lock (`account_rescue_apply`), so two uses at the same time cannot both
    succeed;
  - a key made for one shop or one owner never fits another;
  - a key also stops working if the owner changes their PIN or password in the meantime.
- Only an active member holding the protected Owner role can be rescued (`account_rescue_state`). Managers
  and cashiers use options 1 and 2.

### Expired licence

The five recovery calls (`/auth/recover`, `/auth/recover-pin`, `/auth/reset-pin`, `/auth/rescue-code`,
`/auth/rescue`) stay open on an expired (read-only) licence, like signing in. They still need an activated
till.

## Consequences

- A forgotten PIN no longer needs a manager to sign in and open the Team page. All the existing rules
  (owner-only for owners, no escalation, offline PIN enrolments revoked by the PIN-change trigger) still
  apply, because every path changes the same `staff_pos_pin_credentials` row.
- **Shifted becomes the last resort for a lone owner.** The rescue is only as safe as Shifted's check that
  the caller is the owner. That is a phone/support procedure, not code. Every key made is logged in
  `tools/keys/rescues-issued.jsonl` (git-ignored, beside the licence log). Advice to shops is unchanged: keep the
  recovery code safe, or have a second owner.
- The POS needs the server for all three. The Forgot PIN screen says so when the till is offline.
- Admin Mobile has no new screen. Its "I forgot my password" text now points a lone owner to the till.

## Responsible files

- API: `src/accounts/{service,repository,rescue,errors}.ts`, `src/pos/pos-auth-service.ts`
  (`resetPinAtSignIn`), `src/authentication/server-authorization-boundary.ts` (`contextForVerifiedIdentity`),
  `src/licensing/license.ts` (`verifyShiftedSignature`), routes `app/api/v1/auth/{recover-pin,reset-pin,
rescue-code,rescue}`, `tools/owner-rescue-gen.mjs`.
- POS: `src/renderer/auth/ForgotPin.tsx` (and its link in `LocalLogin.tsx`), strings `forgotPin.*`.

## Testing

- `pnpm test` (unit: `tests/accounts/service.test.ts`: recovery-code PIN, request codes, forged, foreign,
  expired and used rescue keys).
- `pnpm test:onboarding` also runs `database/tests/pin_recovery.sql` on a disposable database (single use,
  marker, lockouts cleared, owner-only, grants).
- `pnpm test:pos:auth:client` (real HTTP, F1–F4: manager reset and its refusals, recovery code twice,
  the full owner rescue through to a new Admin Mobile password). The isolated server checks signatures
  against a throwaway key pair via `COMMERCE_TEST_SIGNING_PUBLIC_KEY`, which is honoured **only** when
  `COMMERCE_LICENSE_CHECK=off` (test servers).
- POS: `src/renderer/auth/ForgotPin.test.tsx`.

## Known limits

- `rescue-code` is public and unthrottled (it is one database read plus an HMAC). Like the rest of the sign-in
  surface, a real deployment should rate-limit in front of the API (ADR-045).
- If the server's `POS_AUTH_SIGNING_KEY` changes between the request and the key, the request code changes
  and the owner has to read out a new one.
