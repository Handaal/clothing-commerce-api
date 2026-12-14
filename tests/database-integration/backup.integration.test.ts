import { spawnSync } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import pg from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import { createBackupDump, DockerPgDump, LocalPgDump } from "../../src/backups/service";

const { DATABASE_TEST_ADMIN_URL: adminUrl, DATABASE_TEST_CONTAINER: container } = process.env;
if (!adminUrl || !container)
  throw new Error(
    "Run this suite through pnpm test:database; it requires the disposable database.",
  );

const admin = new pg.Client({ connectionString: adminUrl });
let folder: string;

beforeAll(async () => {
  await admin.connect();
  folder = await mkdtemp(path.join(tmpdir(), "backup-test-"));
});
afterAll(async () => {
  await admin.end();
  await rm(folder, { recursive: true, force: true });
});

/** Counts and checksums of every table, to compare a database with its restored copy. */
async function contents(database: string) {
  const url = new URL(adminUrl!);
  url.pathname = `/${database}`;
  const client = new pg.Client({ connectionString: url.href });
  await client.connect();
  try {
    const { rows } = await client.query(`
      select format('%I.%I', schemaname, tablename) as name from pg_tables
      where schemaname not in ('pg_catalog', 'information_schema') order by 1`);
    const result: string[] = [];
    for (const { name } of rows) {
      const { rows: sums } = await client.query(
        `select count(*) || ' ' || coalesce(md5(string_agg(t::text, '' order by t::text)), '') as sum from ${name} t`,
      );
      result.push(`${name} ${sums[0].sum}`);
    }
    return result;
  } finally {
    await client.end();
  }
}

it("makes a backup that restores to the same database", async () => {
  await admin.query(`insert into public.tenants (slug, display_name, default_timezone, default_currency)
    values ('backup-test', 'قميص "shop"', 'Africa/Cairo', 'EGP')`);
  const dump = new DockerPgDump(container);
  expect(await dump.available()).toBe(true);
  const file = path.join(folder, "copy.dump");
  await dump.write(file);

  await admin.query("drop database if exists restored with (force)");
  await admin.query("create database restored owner postgres");
  const restore = spawnSync(
    "docker",
    [
      ...["exec", "-i", container, "pg_restore", "--exit-on-error"],
      ...["-U", "commerce_admin", "-d", "restored"],
    ],
    { input: await readFile(file), windowsHide: true },
  );
  expect(restore.stderr.toString()).toBe("");
  expect(restore.status).toBe(0);
  const original = await contents("commerce");
  expect(original.length).toBeGreaterThan(100);
  expect(await contents("restored")).toEqual(original);
});

it("says so when there is no database container, and reports why a backup failed", async () => {
  const missing = new DockerPgDump("no-such-database-container");
  expect(await missing.available()).toBe(false);
  await expect(missing.write(path.join(folder, "never.dump"))).rejects.toThrow(/container/i);
  expect(await readdir(folder)).toContain("copy.dump");
});

it("uses the owner's login instead of Docker when it is set", () => {
  expect(createBackupDump({})).toBeInstanceOf(DockerPgDump);
  expect(createBackupDump({ DATABASE_BACKUP_URL: " " })).toBeInstanceOf(DockerPgDump);
  const DATABASE_BACKUP_URL = "postgresql://postgres:secret@db.example.test/commerce";
  expect(createBackupDump({ DATABASE_BACKUP_URL })).toBeInstanceOf(LocalPgDump);
});
