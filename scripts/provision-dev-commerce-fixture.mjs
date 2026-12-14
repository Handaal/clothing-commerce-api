// Development-only canonical commerce fixture for Admin Mobile and Connected POS acceptance.
//
// It seeds a small, deterministic, representative commerce graph (brand -> branch -> inventory location
// -> active EGP register -> products/variants/options/prices -> opening inventory -> one online order ->
// one partial fulfillment) into the EXISTING dev-local tenant so the API clients have real data to
// exercise. It COMPLEMENTS
// scripts/provision-dev-identity.mjs and requires the dev-local tenant to already exist.
//
// This command ONLY knows how to target the LOCAL database container. It refuses to
// run without the explicit COMMERCE_DEV_FIXTURES=1 opt-in AND a positively-identified local target. It
// grants no permission, adds no production database function (the SQL uses an anonymous DO block plus
// the existing sanctioned domain functions), and never seeds during an API request.

import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { assertLocalContainer, SHARED_DB_CONTAINER } from "./isolation-guard.mjs";

const repositoryRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const sqlFile = join(repositoryRoot, "database", "dev", "provision-dev-commerce-fixture.sql");
// The local shop database, unless a test runner names its own disposable one.
const databaseContainerName = process.env.COMMERCE_DEV_DB_CONTAINER ?? SHARED_DB_CONTAINER;

export const USAGE = `Usage: COMMERCE_DEV_FIXTURES=1 pnpm dev:provision-commerce-fixture

Seeds a small deterministic commerce graph (brand, branch, inventory location, active EGP register,
two products with variants/options/prices, opening inventory, one online order, one partial
fulfillment, and a bounded offline policy) into the existing local dev-local tenant for API acceptance.

Required:
  COMMERCE_DEV_FIXTURES=1   Explicit development opt-in (environment variable).

Preconditions:
  - The local database is running with migrations applied (pnpm db:start).
  - The dev-local tenant already exists: run \`pnpm dev:provision-identity\` first.
  - This command only targets the local container "${databaseContainerName}"; a non-local target is refused.

Options:
  -h, --help             Show this help.

This fixture is idempotent and grants no permissions; it only seeds domain records for local runtime.`;

class FixtureError extends Error {}

export function parseArgs(argv) {
  const result = { help: false };
  for (const arg of argv) {
    if (arg === "-h" || arg === "--help") {
      result.help = true;
    } else {
      throw new FixtureError(`Unknown argument: ${arg}`);
    }
  }
  return result;
}

// Guard 1: explicit development opt-in.
export function requireOptIn(environment) {
  if (environment.COMMERCE_DEV_FIXTURES !== "1") {
    throw new FixtureError(
      "Refusing to run: set COMMERCE_DEV_FIXTURES=1 to explicitly opt in to local development fixture provisioning.",
    );
  }
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: repositoryRoot,
    encoding: "utf8",
    windowsHide: true,
    ...options,
  });
  if (result.status !== 0) {
    const details = [result.stdout, result.stderr].filter(Boolean).join("\n");
    throw new FixtureError(
      `${command} ${args.join(" ")} failed with exit code ${result.status ?? "none"}${details ? `\n${details}` : ""}`,
    );
  }
  return result;
}

// Guard 2: only a known local container, and it must be running.
function assertLocalContainerRunning() {
  try {
    assertLocalContainer(databaseContainerName);
  } catch (error) {
    throw new FixtureError(error.message);
  }
  const result = spawnSync(
    "docker",
    ["inspect", "--format", "{{.State.Running}}", databaseContainerName],
    { cwd: repositoryRoot, encoding: "utf8", windowsHide: true },
  );
  if (result.status !== 0 || result.stdout.trim() !== "true") {
    throw new FixtureError(
      `Local database container "${databaseContainerName}" is not running. Start it with pnpm db:start.`,
    );
  }
}

function applyFixtureSql() {
  const sql = readFileSync(sqlFile, "utf8");
  const result = run(
    "docker",
    [
      "exec",
      "--interactive",
      databaseContainerName,
      "psql",
      "--no-psqlrc",
      "--quiet",
      "--username",
      "commerce_admin",
      "--dbname",
      "commerce",
      "--file=-",
    ],
    { input: sql },
  );
  if (result.stderr) {
    process.stderr.write(result.stderr);
  }
  if (result.stdout) {
    process.stdout.write(result.stdout);
  }
}

export function main(argv, environment) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (error) {
    process.stderr.write(`${error.message}\n\n${USAGE}\n`);
    return 2;
  }
  if (args.help) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }
  try {
    requireOptIn(environment);
    assertLocalContainerRunning();
    process.stdout.write("Provisioning the local development commerce fixture...\n");
    applyFixtureSql();
    process.stdout.write(
      "\nDone. This fixture is development-only and idempotent; it grants no permissions.\n",
    );
    return 0;
  } catch (error) {
    if (error instanceof FixtureError) {
      process.stderr.write(`${error.message}\n`);
      return 1;
    }
    throw error;
  }
}

const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  process.exitCode = main(process.argv.slice(2), process.env);
}
