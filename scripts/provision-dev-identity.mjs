// RETIRED FOR SIGN-IN (ADR-045): the API no longer accepts Clerk tokens, so this binding cannot sign anybody in. It
// only remains because the dev commerce fixture needs the tenant it creates. For a usable business, run setup.
//
// Development-only Clerk identity provisioning for Admin Mobile and Connected POS acceptance.
//
// It binds a REAL, externally-created Clerk development subject into the Commerce authorization model
// (active UserIdentity -> active Clerk binding -> active dev tenant -> active Membership -> exact
// management and POS cashier roles -> tenant-wide AccessScope -> active MembershipRoleAssignments) so
// one genuine Clerk development login can exercise both authorized API surfaces.
//
// This command ONLY knows how to target the LOCAL database container. It refuses to
// run without the explicit COMMERCE_DEV_PROVISIONING=1 opt-in AND a positively-identified local target.
// It never fabricates the Clerk subject, never embeds Clerk/service-role secrets, never auto-provisions
// during an API request, and adds no production database function (the SQL uses an anonymous DO block).

import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { assertLocalContainer, SHARED_DB_CONTAINER } from "./isolation-guard.mjs";

const repositoryRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const sqlFile = join(repositoryRoot, "database", "dev", "provision-dev-identity.sql");
// The local shop database, unless a test runner names its own disposable one.
const databaseContainerName = process.env.COMMERCE_DEV_DB_CONTAINER ?? SHARED_DB_CONTAINER;

export const USAGE = `Usage: pnpm dev:provision-identity -- --clerk-subject <REAL_CLERK_USER_ID>

Binds a real Clerk development subject to the local Commerce authorization model so Admin Mobile and
Connected POS can exercise their real authenticated runtime flows.

Required:
  --clerk-subject <id>   The Clerk userId (subject) of a Clerk development user you created first.
  COMMERCE_DEV_PROVISIONING=1   Explicit development opt-in (environment variable).

Preconditions:
  - The local database is running with migrations applied (pnpm db:start).
  - This command only targets the local container "${databaseContainerName}"; a non-local target is refused.

Options:
  -h, --help             Show this help.

Signing into Clerk does NOT by itself grant Commerce access; this command creates the authorization graph.`;

class ProvisioningError extends Error {}

export function parseArgs(argv) {
  const result = { help: false, clerkSubject: undefined };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "-h" || arg === "--help") {
      result.help = true;
    } else if (arg === "--clerk-subject") {
      result.clerkSubject = argv[index + 1];
      index += 1;
    } else if (arg.startsWith("--clerk-subject=")) {
      result.clerkSubject = arg.slice("--clerk-subject=".length);
    } else {
      throw new ProvisioningError(`Unknown argument: ${arg}`);
    }
  }
  return result;
}

// Guard 1: explicit development opt-in.
export function requireOptIn(environment) {
  if (environment.COMMERCE_DEV_PROVISIONING !== "1") {
    throw new ProvisioningError(
      "Refusing to run: set COMMERCE_DEV_PROVISIONING=1 to explicitly opt in to local development provisioning.",
    );
  }
}

// Guard 3 input validation. The transport is already injection-safe end to end (shell-less argv token ->
// psql :'clerk_subject' quoting -> plpgsql bound variable), so this is conservative defense-in-depth: it
// rejects only input a real Clerk userId can never contain (whitespace, control characters, non-ASCII, or
// absurd length), which also stops junk bindings that could never match a real Clerk token.
export function requireClerkSubject(clerkSubject) {
  if (typeof clerkSubject !== "string" || clerkSubject.trim() === "") {
    throw new ProvisioningError("Missing required --clerk-subject <REAL_CLERK_USER_ID>.");
  }
  const trimmed = clerkSubject.trim();
  // Visible ASCII only (0x21-0x7E): no spaces, tabs, newlines, control, or non-ASCII characters.
  if (!/^[\x21-\x7e]{1,255}$/.test(trimmed)) {
    throw new ProvisioningError(
      "Invalid --clerk-subject: expected a single Clerk userId token (visible ASCII, no whitespace, <=255 chars).",
    );
  }
  return trimmed;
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
    throw new ProvisioningError(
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
    throw new ProvisioningError(error.message);
  }
  const result = spawnSync(
    "docker",
    ["inspect", "--format", "{{.State.Running}}", databaseContainerName],
    { cwd: repositoryRoot, encoding: "utf8", windowsHide: true },
  );
  if (result.status !== 0 || result.stdout.trim() !== "true") {
    throw new ProvisioningError(
      `Local database container "${databaseContainerName}" is not running. Start it with pnpm db:start.`,
    );
  }
}

function applyProvisioningSql(clerkSubject) {
  const sql = readFileSync(sqlFile, "utf8");
  // The subject is passed as a discrete argv token (never shell-interpolated) and consumed inside the
  // SQL exclusively through psql's :'clerk_subject' safe quoting -> a transaction-local GUC. This is the
  // injection-safest transport. Trade-off (accepted): the token is briefly visible in the local OS
  // process list of this dev machine. That is acceptable here -- a Clerk userId is a linkage identifier
  // (not a credential), the developer already typed it on this CLI, and exposure is local and transient.
  // Building a SET statement in Node to avoid it would reintroduce manual quoting and is a worse trade.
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
      "--variable",
      `clerk_subject=${clerkSubject}`,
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
    const clerkSubject = requireClerkSubject(args.clerkSubject);
    assertLocalContainerRunning();
    process.stdout.write(
      "Provisioning local development identity (subject withheld from output)...\n",
    );
    applyProvisioningSql(clerkSubject);
    process.stdout.write(
      "\nDone. This identity is development-only; Clerk login alone never grants Commerce access.\n",
    );
    return 0;
  } catch (error) {
    if (error instanceof ProvisioningError) {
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
