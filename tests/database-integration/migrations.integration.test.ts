import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { migrate, readMigrations } from "../../scripts/migrations.mjs";

const { DATABASE_TEST_OWNER_URL: ownerUrl, DATABASE_TEST_ADMIN_URL: adminUrl } = process.env;
if (!ownerUrl || !adminUrl)
  throw new Error(
    "Run this suite through pnpm test:database; it requires the disposable database.",
  );

const url = new URL(ownerUrl);
url.pathname = "/migration_tests";
const admin = new pg.Client({ connectionString: adminUrl });
let directory: string;

const run = () => migrate(url.href, { directory });
const file = (version: number, name: string, sql: string) =>
  writeFileSync(join(directory, `${20260101000000 + version}_${name}.sql`), sql);

async function tables(): Promise<string[]> {
  const client = new pg.Client({ connectionString: url.href });
  await client.connect();
  const { rows } = await client.query(
    "select tablename from pg_tables where schemaname = 'public' order by 1",
  );
  await client.end();
  return rows.map(({ tablename }) => tablename);
}

beforeAll(() => admin.connect());
afterAll(() => admin.end());
beforeEach(async () => {
  await admin.query("drop database if exists migration_tests with (force)");
  await admin.query("create database migration_tests owner postgres");
  directory = mkdtempSync(join(tmpdir(), "migrations-"));
  return () => rmSync(directory, { recursive: true, force: true });
});

describe("migrations", () => {
  it("applies each file once, in order, and only new ones later", async () => {
    file(2, "second", "alter table a add column b int;");
    file(1, "first", "create table a (id int);");
    expect((await run()).applied).toHaveLength(2);
    expect((await run()).applied).toEqual([]);
    file(3, "third", "create table c (id int);");
    expect((await run()).applied).toEqual(["20260101000003"]);
    expect(await tables()).toEqual(["a", "c"]);
  });

  it("leaves nothing behind from a file that fails, and can be run again", async () => {
    file(1, "good", "create table a (id int);");
    file(2, "bad", "create table half (id int); select 1 / 0;");
    await expect(run()).rejects.toThrow(/20260101000002_bad failed/);
    expect(await tables()).toEqual(["a"]);
    file(2, "bad", "create table whole (id int);");
    await run();
    expect(await tables()).toEqual(["a", "whole"]);
  });

  it("refuses a changed, older or unknown file", async () => {
    file(2, "second", "create table a (id int);");
    await run();
    file(1, "late", "create table b (id int);");
    await expect(run()).rejects.toThrow(/older than one already/);
    rmSync(join(directory, "20260101000001_late.sql"));
    file(2, "second", "create table a (id bigint);");
    await expect(run()).rejects.toThrow(/changed after it was applied/);
    rmSync(join(directory, "20260101000002_second.sql"));
    file(3, "third", "select 1;");
    await expect(run()).rejects.toThrow(/newer than this code/);
    expect(await tables()).toEqual(["a"]);
  });

  it("does not mind Windows line endings", async () => {
    file(1, "first", "create table a (\n id int\n);\n");
    await run();
    file(1, "first", "create table a (\r\n id int\r\n);\r\n");
    expect((await run()).applied).toEqual([]);
  });

  it("lets several runs at once apply everything exactly once", async () => {
    file(1, "first", "create table a (id int); select pg_sleep(0.3);");
    const runs = await Promise.all([run(), run(), run()]);
    expect(runs.map(({ applied }) => applied.length).sort()).toEqual([0, 0, 1]);
  });

  it("refuses a badly named file and a repeated version", () => {
    writeFileSync(join(directory, "notes.sql"), "");
    expect(() => readMigrations(directory)).toThrow(/Unexpected migration file name/);
    rmSync(join(directory, "notes.sql"));
    file(1, "one", "");
    file(1, "two", "");
    expect(() => readMigrations(directory)).toThrow(/same version/);
  });
});

describe("the shop database", () => {
  it("is built by every migration, by an owner that is not a superuser", async () => {
    const owner = new pg.Client({ connectionString: ownerUrl });
    await owner.connect();
    try {
      const { rows } = await owner.query(`select
        (select count(*)::int from commerce_migrations.applied) as applied,
        current_setting('is_superuser') as superuser,
        (select datlocale from pg_database where datname = current_database()) as sorting`);
      expect(rows[0]).toEqual({
        applied: readMigrations().length,
        superuser: "off",
        sorting: "en-US",
      });
    } finally {
      await owner.end();
    }
  });
});
