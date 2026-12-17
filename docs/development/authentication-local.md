# Local sign-in and authorization

Every app signs in with the platform's own accounts ([ADR-045](../decisions/ADR-045-own-accounts-and-one-time-setup.md)).
There is no external identity provider. The Clerk-era guide is kept in
[history](history/authentication-local-clerk-before-2026-12-02.md).

| App          | How a person signs in                           | Token                                                |
| ------------ | ----------------------------------------------- | ---------------------------------------------------- |
| Admin Mobile | Username + password (`POST /api/v1/auth/login`) | Opaque `app_…`, stored hashed, 30 days               |
| POS          | Username + PIN at the till (ADR-043)            | HS256 shift token signed with `POS_AUTH_SIGNING_KEY` |
| Storefront   | Nobody: public guest API                        | None                                                 |

Signing in only proves who someone is. Membership, role and access scope still decide every operation, and
the API re-resolves them on each request.

## Environment

Set these in the API's `.env` (see `.env.example`). Never give them a `NEXT_PUBLIC_`, `VITE_` or
`EXPO_PUBLIC_` name.

| Variable                        | Purpose                                                            |
| ------------------------------- | ------------------------------------------------------------------ |
| `DATABASE_URL`                  | Database address with the API login (`commerce_api`)               |
| `API_PUBLIC_URL`                | Address the apps reach the API at; photo uploads are sent there    |
| `MEDIA_DIRECTORY`               | Folder with the shop photos (default `.data/media`)                |
| `POS_AUTH_SIGNING_KEY`          | base64 of at least 32 random bytes; signs till sign-ins            |
| `COMMERCE_LICENSE_FILE`         | Optional; where the activation key is saved (`.data/license.json`) |
| `COMMERCE_LICENSE_CHECK`        | `off` only on disposable test servers (ADR-046)                    |
| `COMMERCE_CORS_ALLOWED_ORIGINS` | Exact browser/Electron origins allowed to call the API             |

`CLERK_*` values are no longer read; `.runtime/new-empty-database.mjs` removes them.

## A new local business

1. `.runtime/database.ps1 -Action stop`, then `node .runtime/new-empty-database.mjs`. This keeps every
   existing database (the archive included), starts a new empty one, points the API at it and writes a new
   setup code to `.runtime/SETUP-CODE.txt`.
2. Start the apps (`.runtime/start-apps.ps1`). Open the POS or Admin Mobile: both show **Create your
   business** while `GET /api/v1/setup` answers `new`.
3. Enter the setup code, the business details, and the owner's name, username, PIN and app password. Write
   down the recovery code that follows.
4. Continue the five stages in either app (see [guided shop setup](guided-shop-setup.md)).

To go back to a saved database: stop the running one and `node .runtime/new-empty-database.mjs --use <project>`.

## Passwords, recovery and lockout

- Password: at least 10 characters and must not contain the username. PIN: digits only, at least 4.
- Forgotten password: **I forgot my password** in Admin Mobile takes the username, the recovery code and a new
  password (`POST /api/v1/auth/recover`). Each code works once; **More → My sign-in** creates a new one.
- A manager can set or remove someone's app password from Staff (`setStaffPassword`).
- Forgotten till PIN ([ADR-049](../decisions/ADR-049-forgotten-pin-and-owner-rescue.md)): **Forgot your PIN?**
  on the till's sign-in screen. A manager at the till sets it with their own username + PIN
  (`POST /api/v1/auth/reset-pin`), or the person's recovery code sets it and a new code comes back
  (`POST /api/v1/auth/recover-pin`).
- An owner who lost the password, PIN and recovery code: the same screen shows a request code; Shifted checks
  it is the owner and runs `node tools/owner-rescue-gen.mjs <REQUEST-CODE> <username>`; the rescue key sets a
  new PIN and recovery code once (`POST /api/v1/auth/rescue`).
- Every 5 failed attempts lock that username for 30 s, then 1, 2, 4 … up to 15 minutes. Unknown usernames
  are counted the same way, so the answer never reveals whether a username exists.

## Commands

```powershell
pnpm test:authorization
pnpm test:pos:auth:client
pnpm test:website:http
pnpm typecheck
pnpm test
```

## Troubleshooting

- **401 `INVALID_CREDENTIALS`:** wrong username or password, or the account has no app password yet.
- **429 `ACCOUNT_LOCKED`:** wait for the lock to pass; it is per username.
- **403 `LICENSE_REQUIRED`:** the shop has no activation key on this computer. Read the machine code from
  `GET /api/v1/license` (or the POS) and make a key: `node tools/license-gen.mjs <MACHINE-CODE> "<shop>"`.
- **403 `INVALID_ACTIVATION_KEY` at setup:** the key was made for another machine code.
- **409 `BUSINESS_SETUP_COMPLETED`:** this installation already has its business; sign in instead.
- **The archived database's owner cannot sign in to Admin Mobile:** it was a Clerk account. Give an
  existing POS admin an app password instead.

## Before production

Own sign-in moves password storage, recovery, session lifetime and throttling into this platform. It needs
a dedicated security review, network-level rate limiting in front of the API, secret-manager injection and
key rotation before launch.
