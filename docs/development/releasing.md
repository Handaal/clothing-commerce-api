# Releasing Zee (hosted server + Shifted POS)

The server runs on the VPS in `/opt/zee` ([ADR-048](../decisions/ADR-048-hosted-server-till-licences-updates.md)).
Everything is shipped from this computer in Git Bash with `deploy/ship.sh`; SSH uses the host `zee-vps`
from `~/.ssh/config` (key `~/.ssh/zee_vps_ed25519`).

## A new licence key

```
node tools/license-gen.mjs XXXXX-XXXXX-XXXXX-XXXXX "Zee Store"            # no end date
node tools/license-gen.mjs XXXXX-XXXXX-XXXXX-XXXXX "Zee Store" --days 365
node tools/license-gen.mjs XXXXX-XXXXX-XXXXX-XXXXX "Zee Store" --exp 2027-12-31
```

The code comes from the till's activation screen (or Settings → Licence). One key per till computer.
Back up `tools/keys/` and never rerun `tools/license-keygen.mjs`.

## Releasing a fix

1. Fix on a branch, tests green, merge to `main` (each repository on its own).
2. **API first** (if it changed): on `main`, `deploy/ship.sh api`. It uploads the committed code, builds its image on the server, and on the server `zee.sh update` makes a backup, applies new migrations, switches, checks
   health and goes back by itself if the new version does not start. Migrations must only add (new tables,
   new optional columns), so the previous API and older tills keep working.
3. **POS** (if it changed): raise `version` in the POS `package.json`, then in the POS repository:
   ```
   COMMERCE_API_URL=https://<server> COMMERCE_MEDIA_BASE_URL=https://<server>/media pnpm build:installer
   ```
   and from the API repository `deploy/ship.sh pos ../clothing-commerce-pos/release`. Tills pick it up
   within 4 hours (or on their next start) and install it when they are closed.
4. Only when a server change would break older tills: raise `MINIMUM_POS_SDK_VERSION`
   (`src/http/client-version.ts`) in the same release. Older tills then show "This POS needs an update".

## On the server

```
/opt/zee/zee.sh status      # what runs, which version, migrations, HTTPS
/opt/zee/zee.sh backup      # also runs every night at 03:30; keeps the newest 14
/opt/zee/zee.sh rollback    # the version before the last update
```

Backups are in `/opt/zee/backups` (database dump + photos/licences). Restore a dump with `pg_restore` into
`zee-db`. Secrets are in `/opt/zee/.env` (made by `zee.sh install`; never commit it).

**Backups on the shop's computers (SDK 0.83).** Besides zee.sh's nightly copy, the API makes its own backups
into the `zee-backups` volume (Settings → Backups on the POS: daily when switched on, and Back up now). Each
till that has a folder chosen there keeps a copy of the newest one, with every photo, on its own computer:
right after Back up now, and every hour while a manager is signed in.
