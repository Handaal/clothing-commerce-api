# ADR-048: Hosted server, one licence per till, and self-updating POS

- Status: accepted (2026-12-15, owner decision)
- Changes: [ADR-046](ADR-046-shop-licence-activation-key.md) (the machine code now belongs to each till
  computer, not to the server's computer)

## Context

Zee Store goes live with the POS only. The API and its PostgreSQL database run on Shifted's VPS (Hostinger),
not on the shop's computer, and the website and Admin Mobile join the same server later, so they find every
record the tills made. A machine code of the server would license nothing the client owns, and on Linux it
would change when the VPS plan changes.

## Decision

1. **One key per till computer, the Modar way.** The POS reads its own computer's code (Windows
   `MachineGuid`, salted and hashed exactly as `src/licensing/fingerprint.ts`, so the codes match) and shows
   it on its activation screen. Shifted runs
   `node tools/license-gen.mjs <CODE> "<shop>" [--exp YYYY-MM-DD | --days N]` and sends the key back. The POS
   checks the key itself (offline too) and keeps it in `licence.json` in its data folder. A new computer, or
   a second till, needs its own key.
2. **The server checks it too.** Every call from a till (`X-Client-Type: pos-desktop`) carries
   `X-Device-Licence`; `proxy.ts` verifies the signature. No key: only licence, health and setup answer.
   After the end date: read-only, as before. Offline the till refuses sales, payments, new customers,
   attendance and returns itself once the end date has passed.
3. **The shop's licence** (what Admin Mobile and the storefront are held to) is the best key any till has
   brought; the server remembers till keys in `.data/license.json` (`{ tills: [...] }`; the old single-key
   file is still read). Phones and the website never need a key of their own.
4. **Too-old tills are told to update.** A till sends its SDK version in `X-Client-Version`. Below
   `MINIMUM_POS_SDK_VERSION` (`src/http/client-version.ts`, or `COMMERCE_MIN_POS_SDK`) the server answers
   426 `CLIENT_UPGRADE_REQUIRED`, and the POS shows only its update screen. Raise the minimum only for a
   change that older tills cannot work with; additive changes never need it.
5. **The POS updates itself** (electron-updater, generic provider) from `https://<server>/updates/pos/`. It
   checks on start and every 4 hours, downloads in the background, and installs when it is closed, never
   while sales made offline are still waiting to be sent. Its local database is kept across updates.
6. **The server** is `deploy/` in this repository: Docker Compose project `zee` (containers `zee-db`,
   `zee-api`, `zee-updates`, volumes `zee-db`, `zee-data`, network `zee`, folder `/opt/zee`). HTTPS and its
   certificate come from the server's existing Traefik, which reads routing labels on Zee's own containers;
   Traefik's settings and the other sites on the server are never changed. Address for now:
   `zee.186.241.18.173.sslip.io` (a later own domain only needs a new `SITE_ADDRESS` and a POS update). See
   [releasing.md](../development/releasing.md).

## Consequences

- The private signing key never goes to the server; only this computer can make keys.
- A deterrent, not unbreakable: whoever can change the POS's code can remove its check.
- Every release goes API first (migrations only add), then the POS.
