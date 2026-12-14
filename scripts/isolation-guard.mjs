// Guards for the database test runners.
//
// BACKGROUND: an earlier family of runners reset and deleted the SHARED development database, which held
// real data (docs/development/phase-2m-test-isolation.md).
//
// POLICY: there is NO "run against the shared database" mode and no environment flag that enables one. A
// runner creates its own disposable, ownership-proven `rt-<hex>` resources (returns-test-resources.mjs)
// or fails closed. This module provides:
//   - assertNotSharedProject(): asserts an id is a disposable `rt-<hex>`, never the shared one.
//   - assertIsolatedDbContainer(): asserts a container belongs to a disposable run, before any direct SQL.
//   - assertLoopbackDbHost(): asserts a database/API host is this computer before any write.
//   - sanitizedChildEnv(): strips inherited database variables from a child process, so nothing can
//     silently redirect the API or a test back to a shared database.
import { spawnSync } from "node:child_process";

export const SHARED_PROJECT_ID = "clothing-commerce-api";
export const SHARED_DB_CONTAINER = "clothing-commerce-db";
// A disposable run's project id. returns-test-resources.mjs mints exactly this shape.
export const ISOLATED_PROJECT_PATTERN = /^rt-[a-f0-9]{32}$/;

function defaultDockerExec(args) {
  const result = spawnSync("docker", args, { encoding: "utf8", windowsHide: true });
  if (result.status !== 0)
    throw new Error(`docker ${args.slice(0, 2).join(" ")} failed (${result.status ?? "none"})`);
  return result.stdout ?? "";
}

/**
 * Names of any container (running or stopped) holding the shared database. Read-only; used by the
 * isolated runners/tests to ASSERT they are not about to collide with the shared stack. Never used to
 * decide whether a destructive command is "safe" — the shared project being down is not a licence to run.
 * @param {(args: string[]) => string} dockerExec injectable for tests; defaults to the real docker CLI.
 */
export function liveSharedContainers(dockerExec = defaultDockerExec) {
  const out = dockerExec([
    "ps",
    "-a",
    "--filter",
    `name=^${SHARED_DB_CONTAINER}$`,
    "--format",
    "{{.Names}}",
  ]);
  return out
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

/**
 * Assert a project id is a disposable per-run `rt-<hex>` id, never the shared/default project. The
 * isolated runners call this immediately after minting their id and before any Docker call.
 * @param {string} projectId
 */
export function assertNotSharedProject(projectId) {
  if (projectId === SHARED_PROJECT_ID)
    throw new Error(`Refusing to operate on the shared project '${SHARED_PROJECT_ID}'.`);
  if (!ISOLATED_PROJECT_PATTERN.test(projectId ?? ""))
    throw new Error(
      `Refusing to operate on a non-disposable project id '${projectId}'. ` +
        `Isolated runs must use an rt-<32 hex> project from returns-test-resources.mjs.`,
    );
}

export const ISOLATED_DB_CONTAINER_PATTERN = /^commerce_db_rt-[a-f0-9]{32}$/;

/**
 * Assert a database container name belongs to a disposable per-run `rt-<hex>` stack, BEFORE any direct
 * `docker exec … psql` write. A missing/empty value, the shared dev container, or any other name throws, so a
 * test that lost its isolated environment can never fall back to (or be pointed at) the shared dev database.
 * Returns the validated name so call sites can write `const c = assertIsolatedDbContainer(process.env.X)`.
 * @param {string | undefined | null} container
 * @param {string} [label] the env var / purpose, for the error message.
 * @returns {string}
 */
export function assertIsolatedDbContainer(container, label = "database container") {
  if (!container)
    throw new Error(
      `Refusing direct SQL: no isolated ${label} was provided. Run this suite through its isolated runner.`,
    );
  if (container === SHARED_DB_CONTAINER)
    throw new Error(
      `Refusing direct SQL against the shared dev container '${SHARED_DB_CONTAINER}'.`,
    );
  if (!ISOLATED_DB_CONTAINER_PATTERN.test(container))
    throw new Error(
      `Refusing direct SQL against non-disposable container '${container}'. ` +
        `Expected commerce_db_rt-<32 hex> minted by returns-test-resources.mjs.`,
    );
  return container;
}

/** The only databases these commands may write to: the local shop database, or a disposable test one. */
export function assertLocalContainer(name) {
  if (name !== SHARED_DB_CONTAINER && !ISOLATED_DB_CONTAINER_PATTERN.test(name ?? ""))
    throw new Error(`Refusing to write to an unknown database container "${name}".`);
  return name;
}

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]", "0:0:0:0:0:0:0:1"]);

/**
 * Assert a DB/API host is loopback. Called before migrations, resets, fixtures, and test writes so a
 * mis-resolved status/URL can never point the mutation at an external/shared database.
 * @param {string} host a hostname (not a URL). Callers pass `new URL(x).hostname`.
 * @param {string} [label] what the host is, for the error.
 */
export function assertLoopbackDbHost(host, label = "database") {
  if (!LOOPBACK_HOSTS.has(String(host)))
    throw new Error(
      `Refusing to use a non-loopback ${label} host '${host}'. Isolated runs must target 127.0.0.1/localhost only.`,
    );
}

// Inherited variables that could silently redirect the API/test process to another (possibly shared)
// database. Stripped from every isolated child env; the runner then re-adds ONLY its disposable values.
const REDIRECTOR_PREFIXES = ["POSTGRES_", "PG", "POS_TEST_", "DATABASE_"];
const REDIRECTOR_EXACT = new Set(["DB_URL", "DIRECT_URL", "DIRECT_DATABASE_URL"]);

/**
 * Build a child-process env from the parent, with inherited database-redirecting variables removed, then
 * apply the caller's explicit isolated overrides last. This guarantees a stray `.env`, a legacy
 * `POS_TEST_DATABASE_URL`, or a developer's exported `DATABASE_URL` cannot point the spawned API/test
 * process at a shared database — only the disposable values the isolated runner sets survive.
 * @param {Record<string,string|undefined>} overrides disposable values to set (isolated URL/keys/etc).
 * @param {Record<string,string|undefined>} [base] the parent env; defaults to process.env.
 */
export function sanitizedChildEnv(overrides = {}, base = process.env) {
  const env = {};
  for (const [key, value] of Object.entries(base)) {
    if (value === undefined) continue;
    if (REDIRECTOR_EXACT.has(key)) continue;
    if (REDIRECTOR_PREFIXES.some((prefix) => key.startsWith(prefix))) continue;
    env[key] = value;
  }
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) delete env[key];
    else env[key] = value;
  }
  return env;
}
