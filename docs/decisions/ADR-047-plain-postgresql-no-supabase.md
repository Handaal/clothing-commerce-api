# ADR-047: Plain PostgreSQL, no Supabase

- Status: accepted, 2026-12-14
- Replaces the Supabase parts of ADR-004 and ADR-011

## Context

Of everything Supabase runs (about ten containers), the API used two parts: the HTTP layer in front of
PostgreSQL, and the photo storage. All business rules were already in our own migrations and code, and
sign-in has been our own since ADR-045. Each shop had to run, update and back up the whole stack.

## Decision

The API talks to PostgreSQL directly, and photos are files in a folder.

- `src/database` is a small client with the same calls the repositories already used (`from`, `select`,
  filters, `rpc`), so no business code changed. Every call is one transaction as `service_role` with the
  same limits as before: 8 seconds, 1,000 rows, ten connections. PostgreSQL builds the JSON, so values
  look exactly as they did.
- The migrations are unchanged. `scripts/migrations.mjs` applies them and `database/bootstrap.sql`
  creates the roles they expect.
- `src/merchandising/media-storage.ts` signs uploads, stores photos and serves them at `/media`.

## Consequences

- One container instead of ten. Any PostgreSQL 17 with ICU works, on this computer or hosted.
- The public API contract and the SDK did not change.
- Photos must be copied along with database backups.
- An upload is now checked to be a real image by its content, not by what it claims to be.
- Queries with very long `in` lists no longer fail on the length of a web address.
- `effective_cache_size` and `extra_float_digits` are set to the values used before, so that reports keep
  the same order for equal rows.
