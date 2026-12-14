// Applies the SQL files in database/migrations, oldest first, and remembers which have run.
//
// Each file runs in one transaction together with its history row: it is either applied and recorded, or
// not applied at all. A file that changes after it was applied stops the run, because databases that
// already have it would silently differ. Two runs at once wait for each other.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

export const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
export const MIGRATIONS_DIRECTORY = join(ROOT, "database/migrations");
const LOCK_KEY = 4_821_903_377;

const HISTORY = `
create schema if not exists commerce_migrations;
create table if not exists commerce_migrations.applied (
  version text primary key,
  name text not null,
  checksum text not null,
  applied_at timestamptz not null default now()
);`;

/** @param {string} [directory] */
export function readMigrations(directory = MIGRATIONS_DIRECTORY) {
  const migrations = readdirSync(directory)
    .filter((file) => file.endsWith(".sql"))
    .sort()
    .map((file) => {
      const match = /^(\d{14})_([a-z0-9_]+)\.sql$/u.exec(file);
      if (!match) throw new Error(`Unexpected migration file name: ${file}`);
      const sql = readFileSync(join(directory, file), "utf8");
      // Line endings differ between Windows and Linux checkouts; the migration does not.
      const checksum = createHash("sha256").update(sql.replaceAll("\r\n", "\n")).digest("hex");
      return { version: match[1], name: match[2], sql, checksum };
    });
  const versions = new Set(migrations.map(({ version }) => version));
  if (versions.size !== migrations.length)
    throw new Error("Two migrations have the same version number.");
  return migrations;
}

/**
 * @param {string} ownerUrl connection string of the role that owns the schema
 * @param {{ directory?: string, log?: (line: string) => void }} [options]
 */
export async function migrate(ownerUrl, options = {}) {
  const log = options.log ?? (() => {});
  const migrations = readMigrations(options.directory);
  const client = new pg.Client({
    connectionString: ownerUrl,
    application_name: "commerce-migrate",
  });
  await client.connect();
  try {
    await client.query("select pg_advisory_lock($1)", [LOCK_KEY]);
    await client.query(HISTORY);
    const { rows } = await client.query(
      "select version, checksum from commerce_migrations.applied",
    );
    const applied = new Map(rows.map((row) => [row.version, row.checksum]));
    const known = new Set(migrations.map(({ version }) => version));
    const unknown = [...applied.keys()].filter((version) => !known.has(version));
    if (unknown.length > 0)
      throw new Error(`The database is newer than this code. Unknown: ${unknown.join(", ")}`);
    const newest = [...applied.keys()].sort().at(-1) ?? "";
    for (const { version, name, checksum } of migrations) {
      if (applied.has(version) && applied.get(version) !== checksum)
        throw new Error(`Migration ${version}_${name} was changed after it was applied.`);
      if (!applied.has(version) && version < newest)
        throw new Error(`Migration ${version}_${name} is older than one already applied.`);
    }
    const pending = migrations.filter(({ version }) => !applied.has(version));
    for (const { version, name, sql, checksum } of pending) {
      try {
        await client.query("begin");
        await client.query(sql);
        await client.query(
          "insert into commerce_migrations.applied (version, name, checksum) values ($1, $2, $3)",
          [version, name, checksum],
        );
        await client.query("commit");
      } catch (error) {
        await client.query("rollback");
        throw new Error(`Migration ${version}_${name} failed: ${error.message}`, { cause: error });
      }
      // A migration may change session settings; the next one starts clean.
      await client.query("reset all");
      log(`Applied ${version}_${name}`);
    }
    return { applied: pending.map(({ version }) => version), total: migrations.length };
  } finally {
    await client.end();
  }
}
