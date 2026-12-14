// One-time move of a shop from the old local Supabase database to the plain PostgreSQL one.
//
//   node scripts/move-from-supabase.mjs [--replace]
//
// The old database is only read, never changed, so going back is always possible. The new one must already
// be running (`pnpm db:start`). Everything is loaded in one transaction: it arrives complete or not at all.
// Afterwards every table is compared row by row, and every photo byte by byte.
//
// --replace allows overwriting a new database that already holds a business.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { readMigrations, ROOT } from "./migrations.mjs";

if (existsSync(join(ROOT, ".env"))) process.loadEnvFile(join(ROOT, ".env"));

const OLD = {
  container: process.env.OLD_DATABASE_CONTAINER ?? "supabase_db_clothing-commerce-api",
  login: ["-U", "supabase_admin", "-d", "postgres"],
};
const NEW = {
  container: process.env.DATABASE_CONTAINER ?? "clothing-commerce-db",
  login: ["-U", "commerce_admin", "-d", "commerce"],
};
const OLD_PHOTOS =
  process.env.OLD_MEDIA_URL ?? "http://127.0.0.1:54321/storage/v1/object/public/product-media";
const BUCKET = "product-media";

function docker(args, input) {
  const result = spawnSync("docker", args, {
    input,
    windowsHide: true,
    maxBuffer: 2 ** 31 - 1,
  });
  if (result.status !== 0) throw new Error(`docker ${args[0]} failed\n${result.stderr}`);
  return result.stdout;
}

function query(database, sql) {
  const output = docker(
    [
      ...["exec", "-i", database.container, "psql", "-X", "-A", "-t", "-v", "ON_ERROR_STOP=1"],
      ...database.login,
    ],
    sql,
  );
  return output.toString("utf8").trim();
}

// The schemas this project's migrations create, as opposed to the ones Supabase adds for itself.
const APPLICATION_SCHEMAS = `(nspname = 'public' or nspname ~ '_(private|public|context|locks)$') and nspname <> 'graphql_public'`;

function tables(database) {
  return query(
    database,
    `select format('%I.%I', n.nspname, c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where c.relkind = 'r' and ${APPLICATION_SCHEMAS} order by 1;`,
  ).split(/\r?\n/u);
}

/** One line per table: its name, number of rows, and a checksum of all rows that ignores their order. */
function fingerprint(database, names) {
  const each = names.map(
    (name) =>
      `select '${name.replaceAll("'", "''")}', count(*), coalesce(md5(string_agg(md5(t::text), '' order by md5(t::text))), '') from ${name} t`,
  );
  return query(
    database,
    `set timezone to 'UTC'; set datestyle to iso; set extra_float_digits to 3;\n${each.join("\nunion all ")} order by 1;`,
  )
    .split(/\r?\n/u)
    .filter((line) => line.includes("|"));
}

function checkMigrations() {
  const expected = readMigrations()
    .map(({ version }) => version)
    .join("\n");
  const old = query(OLD, "select version from supabase_migrations.schema_migrations order by 1;");
  const current = query(NEW, "select version from commerce_migrations.applied order by 1;");
  const normalize = (text) => text.replaceAll("\r", "");
  if (normalize(old) !== expected)
    throw new Error("The old database does not have exactly the migrations of this code.");
  if (normalize(current) !== expected)
    throw new Error("The new database is not up to date. Run `pnpm db:migrate` first.");
}

function moveData() {
  const names = tables(OLD);
  if (names.join() !== tables(NEW).join())
    throw new Error("The two databases do not have the same tables.");
  if (
    query(NEW, "select count(*) from public.tenants;") !== "0" &&
    !process.argv.includes("--replace")
  )
    throw new Error("The new database already holds a business. Use --replace to overwrite it.");
  const schemas = [...new Set(names.map((name) => name.split(".")[0]))];
  const dump = docker([
    ...["exec", OLD.container, "pg_dump", ...OLD.login, "--data-only", "--no-owner"],
    ...schemas.map((schema) => `--schema=${schema}`),
  ]);
  // "replica" loads the rows as they are: triggers and checks already ran when they were first written.
  const prologue = `\\set ON_ERROR_STOP on\nbegin;\nset local session_replication_role = replica;\ntruncate ${names.join(", ")};\n`;
  docker(
    ["exec", "-i", NEW.container, "psql", "-X", "-q", ...NEW.login],
    Buffer.concat([Buffer.from(prologue), dump, Buffer.from("\ncommit;\nanalyze;\n")]),
  );
  const before = fingerprint(OLD, names);
  const after = fingerprint(NEW, names);
  const different = before.filter((line, index) => line !== after[index]);
  if (different.length > 0 || before.length !== after.length)
    throw new Error(`These tables differ after the move:\n${different.join("\n")}`);
  const rows = before.reduce((sum, line) => sum + Number(line.split("|")[1]), 0);
  process.stdout.write(`Moved ${rows} rows in ${names.length} tables. Every table matches.\n`);
}

async function movePhotos() {
  const folder = resolve(process.env.MEDIA_DIRECTORY ?? join(ROOT, ".data/media"), BUCKET);
  const names = query(
    OLD,
    `select name from storage.objects where bucket_id = '${BUCKET}' order by 1;`,
  )
    .split(/\r?\n/u)
    .filter(Boolean);
  let bytes = 0;
  for (const name of names) {
    const file = resolve(folder, name);
    if (!file.startsWith(folder + sep)) throw new Error(`Unsafe photo name: ${name}`);
    const address = `${OLD_PHOTOS}/${name.split("/").map(encodeURIComponent).join("/")}`;
    const response = await fetch(address);
    if (!response.ok) throw new Error(`Could not read the photo ${name} (${response.status}).`);
    const photo = Buffer.from(await response.arrayBuffer());
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, photo);
    const digest = (data) => createHash("sha256").update(data).digest("hex");
    if (digest(await readFile(file)) !== digest(photo)) throw new Error(`${name} was not saved.`);
    bytes += photo.length;
  }
  process.stdout.write(
    `Copied ${names.length} photos (${(bytes / 1024 / 1024).toFixed(1)} MB) to ${folder}\n`,
  );
}

try {
  checkMigrations();
  moveData();
  await movePhotos();
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
}
