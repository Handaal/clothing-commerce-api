# SDK consumption and handoff

The API owns `@shifted/clothing-commerce-sdk`: Zod contracts generate OpenAPI and are bundled with
validated SDK methods. Current source is `0.64.0`; Admin Mobile vendors `0.63.0`, POS vendors `0.61.0` and Storefront
`0.64.0` as of December 2. See [current V1 state](../platform/current-v1-state.md) and
[recent additions](../platform/recent-work.md).

## Authentication and client boundaries

The SDK uses standard `fetch`, owns tenant/idempotency headers, validates responses, and obtains
bearer tokens only from the configured provider. It contains no Clerk UI or service-role credential.

- Admin Mobile supplies a Clerk session token.
- POS main owns its POS-native username/PIN session and protected access token. Renderer access
  goes through the app's existing protected transport/preload boundary; never expose a raw token.
- Public Storefront reads/guest checkout use the configured public tenant/home-brand context,
  with no privileged management session or direct database access.

Illustrative connected-sale call inside a trusted authenticated adapter:

```ts
import { createCommerceClient } from "@shifted/clothing-commerce-sdk";

const client = createCommerceClient({
  baseUrl: apiOrigin,
  client: { type: "pos-desktop", version: "0.1.0" },
  getToken: async () => currentAccessToken,
});
const tenant = client.withTenant(tenantId);
const context = await tenant.getPosContext();
const register = context.registers[0];
const sale = await tenant.createPosSale({
  idempotencyKey: commandKey,
  registerId: register.registerId,
  expectedTotalMinor: confirmedQuote.totalMinor,
  cashReceivedMinor: 6000,
  lines: [{ variantId, quantity: 2 }],
});
```

The named variables stand for the app's existing validated state. Production POS uses its durable
main-process sale workflow, not an ad hoc renderer call. Persist a command/key before sending and
retry an uncertain sale with that same intent/key. `PRICE_CHANGED` requires review of a fresh quote.
Connected tender/installment/manual-discount fields are intent; the server derives prices,
authorization, inventory routing and final money. Offline signed commands are a separate contract.

## Packaging and client upgrades

```powershell
pnpm openapi:generate
pnpm sdk:pack
Get-FileHash artifacts/shifted-clothing-commerce-sdk-0.61.0.tgz -Algorithm SHA256
```

Pack output follows `packages/sdk/package.json`. Copy the new tarball to each affected consumer's
`vendor/`, change its relative `file:vendor/...` dependency, and update its lockfile. Do not use a
sibling source import, absolute dependency or workspace link. Clients upgrade independently when
adopting a contract; deploy required server/database changes before sending newly supported intent.

The reviewed 0.61.0 artifact hash was
`ed2636c81a9101705c3a5a43893b36cffea44e27a554268b783a88423de4b3ad`, identical across API/POS/mobile.
Never overwrite a released version with different bytes; version and re-vendor a changed contract.

`pnpm test:sdk` typechecks/builds/tests/packs, then installs only the tarball into an isolated
consumer to prove ESM/CJS imports, strict declarations, and transitive Zod resolution. This gate
creates/updates the local build/pack artifacts; it was not rerun by the December 2 review.
Its ordinary API/SDK unit tests and typechecking were included in that review's checks.

See [ADR-036](../decisions/ADR-036-sdk-distribution-and-consumption.md) for distribution ownership,
[connected POS sales](../pos/connected-pos-sale-v1.md) for transactions and recovery,
[ADR-043](../decisions/ADR-043-pos-native-accounts-no-clerk-in-pos.md) for sign-in, and
[ADR-042](../decisions/ADR-042-PROPOSED-channel-stock-pools-and-offline-pos-scope.md) section 13
for the current bounded emergency-offline scope.
