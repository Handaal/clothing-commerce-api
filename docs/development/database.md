# The local database and test isolation

The platform runs on plain PostgreSQL 17 in one Docker container, defined in
[`database/compose.yaml`](../../database/compose.yaml). Why there is no Supabase any more:
[ADR-047](../decisions/ADR-047-plain-postgresql-no-supabase.md).

## Running it

```powershell
pnpm db:start     # creates or starts it, prepares the roles, applies new migrations
pnpm db:status    # is it running, and which migrations are applied
pnpm db:migrate   # only applies new migrations
pnpm db:stop      # stops it; the data stays
```

The first `db:start` makes random passwords and writes `DATABASE_URL`, `DATABASE_OWNER_URL` and
`DATABASE_ADMIN_PASSWORD` to the untracked `.env`. The container is `clothing-commerce-db`, reachable
from this computer only (port 5433), and its data is in the Docker volume of the same name. **Removing
that volume deletes the shop.** Nothing in this repository does that.

| Login            | Used by                              | May do                                                             |
| ---------------- | ------------------------------------ | ------------------------------------------------------------------ |
| `commerce_api`   | the running API                      | nothing by itself; switches to `service_role` for each transaction |
| `postgres`       | `db:migrate`, backups without Docker | owns the schema; not a superuser                                   |
| `commerce_admin` | `db:start` only                      | superuser, for creating the roles                                  |

`database/bootstrap.sql` creates these and the roles the migrations refer to (`anon`, `authenticated`,
`service_role`). It can be run any number of times.

## Migrations

`scripts/migrations.mjs` applies the files of `database/migrations` in order, each in its own
transaction together with its entry in `commerce_migrations.applied`. It refuses to continue when an
applied file was changed, when a new file is older than one already applied, and when the database is
newer than the code. Two runs at the same time wait for each other.

## Photos

Photos are files in `MEDIA_DIRECTORY` (default `.data/media`), served by the API at `/media`. They are
**not** in the database; the daily backup copies them separately (below). Uploading needs
`API_PUBLIC_URL`, the address the phone and the POS reach the API at: on a shop network
`http://<this computer's address>:3000`. Change it together with the phone app's address when the
computer gets another one.

## Backups

The daily backup runs `pg_dump` inside the database container (`DATABASE_BACKUP_CONTAINER`). Where the
API has no access to Docker, set `DATABASE_BACKUP_URL` to the owner login and install the PostgreSQL 17
client tools. Restore into an empty database with `pg_restore --exit-on-error -d commerce`.

Each backup also brings `zee-photos`, beside the dumps, up to date with every photo. Photos never change
after upload, so only new ones are copied and none is deleted there. To restore them, copy the contents of
`zee-photos` into `MEDIA_DIRECTORY`. When the photos cannot be copied, the dump is still kept and the
backup is shown as failed with the reason.

## Moving a shop that still runs on Supabase

`scripts/move-from-supabase.mjs` copies all rows and photos once and compares every table afterwards.
It only reads the old database. Read its header first.

## Tests never touch this database

Every database suite starts its own PostgreSQL container with a random `rt-<hex>` name, checks that name
before each action, and removes only that container (`scripts/isolated-database.mjs`,
`scripts/returns-test-resources.mjs`). Child processes get a cleaned environment, so a `DATABASE_URL` in
your shell cannot redirect a test. `pnpm test:database` covers the database module, the migration tool
and a backup that is restored and compared. Why this is strict: [test isolation](phase-2m-test-isolation.md).

If a suite is interrupted, remove only the container it named. Do not prune Docker.
