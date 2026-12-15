# ADR-046: Shop licence by machine code and activation key

- Status: accepted (2026-12-09, owner decision); the machine code is per till computer since
  [ADR-048](ADR-048-hosted-server-till-licences-updates.md) (2026-12-15)
- Replaces: the setup code of [ADR-045](ADR-045-own-accounts-and-one-time-setup.md) (`COMMERCE_SETUP_CODE`)

## Decision

Zee is licensed per shop, the same way as the Modar cafe POS, but Zee and Modar never share anything: Zee
has its own Ed25519 key pair, its own machine-code salt, and its keys carry `typ: "zee-license"` and
`product: "zee"`. A Modar key can never unlock Zee, nor the other way round.

1. **Machine code** = the computer the API runs on (the shop's main computer), not a till or a phone. On
   Windows it is a salted SHA-256 of the registry `MachineGuid`, cut to 20 characters and shown as
   `XXXXX-XXXXX-XXXXX-XXXXX` (`src/licensing/fingerprint.ts`). Reinstalling Windows or moving to another
   computer changes it, and the shop then needs a new key.
2. **Activation key** = `base64url(JSON payload).base64url(Ed25519 signature)`, with `fp` (the machine code),
   `iat`, optional `name` (licensed to) and optional `exp` (end date). No end date means it never ends. Made
   by Shifted with `tools/license-gen.mjs`; the private key stays in the git-ignored `tools/keys/`.
3. **The API checks it**, once for every till and phone: the root `proxy.ts` runs before every `/api` call
   (`src/licensing/license.ts`, `licenseGate`). Without a valid key only `GET/POST /api/v1/license`,
   `/api/v1/health` and `GET/POST /api/v1/setup` answer; everything else is 403 `LICENSE_REQUIRED` (the
   storefront included). After the end date the shop is **read-only** (as in Modar): reading and signing in
   still work, changes are 403 `LICENSE_EXPIRED`. The key is saved in `.data/license.json` beside the API
   (`COMMERCE_LICENSE_FILE` overrides) and checked again at most once a minute.
4. **Setup asks for the activation key instead of the setup code.** `POST /api/v1/setup` carries
   `activationKey`; the API checks that it was made for this computer, saves it, and creates the business.
   Asking for the key itself (not only "is the computer activated") keeps setup protected: someone on the
   shop's network cannot create the business before the owner.
5. **Renewal**: the owner pastes the new key on the POS (Settings → Licence, or the banner shown in the last
   7 days and after the end date). Admin Mobile shows the status, the machine code and the same notice, and
   accepts the key in its own first setup step; a signed-out phone on a shop with no key says to activate
   on the POS.
6. No limits on tills, branches or phones for now; a later key can add them.

## Consequences

- One key per shop, whatever the number of tills and phones.
- The tills' offline outbox keeps sales refused for licence reasons and sends them after renewal (never
  "needs review").
- Deterrent, not unbreakable: anyone who can edit the API's code on that computer can remove the check.
- Isolated test servers set `COMMERCE_LICENSE_CHECK=off`; nothing else should.
- **Never run `tools/license-keygen.mjs` again** once keys have been issued: a new pair invalidates every key.
  Back up `tools/keys/` (the private key and `licenses-issued.jsonl`).
