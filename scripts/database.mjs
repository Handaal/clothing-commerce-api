// The shop database on this computer: `pnpm db:start`, `db:stop`, `db:status`, `db:migrate`.
// There is deliberately no command that resets or deletes it.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import { migrate, readMigrations, ROOT } from "./migrations.mjs";

const envFile = join(ROOT, ".env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

const compose = ["compose", "--file", join(ROOT, "database/compose.yaml")];
const container = process.env.DATABASE_CONTAINER ?? "clothing-commerce-db";
const port = process.env.DATABASE_PORT ?? "5433";

function docker(args, options = {}) {
  const result = spawnSync("docker", args, {
    encoding: "utf8",
    windowsHide: true,
    stdio: ["pipe", "inherit", "inherit"],
    ...options,
  });
  if (result.status !== 0) throw new Error(`docker ${args[0]} failed. Is Docker running?`);
}

/** Creates any missing password once and keeps it in the git-ignored .env file. */
function ensureSecrets() {
  const wanted = {
    DATABASE_ADMIN_PASSWORD: () => randomBytes(24).toString("hex"),
    DATABASE_OWNER_URL: () =>
      `postgresql://postgres:${randomBytes(24).toString("hex")}@127.0.0.1:${port}/commerce`,
    DATABASE_URL: () =>
      `postgresql://commerce_api:${randomBytes(24).toString("hex")}@127.0.0.1:${port}/commerce`,
  };
  const added = Object.entries(wanted).filter(([name]) => !process.env[name]);
  if (added.length === 0) return;
  const existing = existsSync(envFile) ? readFileSync(envFile, "utf8") : "";
  const lines = added.map(([name, create]) => `${name}=${(process.env[name] = create())}`);
  appendFileSync(
    envFile,
    `${existing === "" || existing.endsWith("\n") ? "" : "\n"}${lines.join("\n")}\n`,
  );
  process.stdout.write(`Added to .env: ${added.map(([name]) => name).join(", ")}\n`);
}

function password(url) {
  return decodeURIComponent(new URL(url).password);
}

function ownerUrl() {
  const url = process.env.DATABASE_OWNER_URL;
  if (!url) throw new Error("DATABASE_OWNER_URL is not set. Run `pnpm db:start` first.");
  return url;
}

async function start() {
  ensureSecrets();
  docker([...compose, "up", "--detach", "--wait"]);
  const quote = (value) => `'${value.replaceAll("'", "''")}'`;
  // Passwords go in through the input stream, so they never show in a process list.
  const variables = [
    `\\set owner_password ${quote(password(ownerUrl()))}`,
    `\\set api_password ${quote(password(process.env.DATABASE_URL))}`,
  ].join("\n");
  docker(["exec", "-i", container, "psql", "-X", "-q", "-U", "commerce_admin", "-d", "commerce"], {
    input: `${variables}\n${readFileSync(join(ROOT, "database/bootstrap.sql"), "utf8")}`,
  });
  await runMigrations();
}

async function runMigrations() {
  const result = await migrate(ownerUrl(), { log: (line) => process.stdout.write(`${line}\n`) });
  process.stdout.write(
    result.applied.length === 0
      ? `Database is up to date (${result.total} migrations).\n`
      : `Applied ${result.applied.length} of ${result.total} migrations.\n`,
  );
}

async function status() {
  docker([...compose, "ps"], { env: { DATABASE_ADMIN_PASSWORD: "unused", ...process.env } });
  const client = new pg.Client({ connectionString: ownerUrl() });
  await client.connect();
  try {
    const { rows } = await client.query(
      "select count(*)::int as applied, max(version) as newest from commerce_migrations.applied",
    );
    const total = readMigrations().length;
    process.stdout.write(
      `Migrations: ${rows[0].applied} of ${total} applied, newest ${rows[0].newest}.\n`,
    );
  } finally {
    await client.end();
  }
}

const commands = {
  start,
  status,
  migrate: runMigrations,
  // Stops the container only. The data stays in its volume.
  stop: () =>
    docker([...compose, "stop"], { env: { DATABASE_ADMIN_PASSWORD: "unused", ...process.env } }),
};
const command = commands[process.argv[2]];
if (!command) throw new Error("Use: start, stop, status or migrate.");
try {
  await command();
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
}
