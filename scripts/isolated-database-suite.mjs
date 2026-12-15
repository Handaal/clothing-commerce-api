// Runs a test suite against its own disposable PostgreSQL (isolated-database.mjs).
//
// A runner supplies a declarative spec (fixtures + an `rls` pgTAP target and/or a `vitest` integration
// target); this module does the rest: a unique per-run `rt-<32hex>` id and temp workdir, a fresh database
// with every migration applied, env-sanitized child processes, and cleanup that can only delete resources
// positively matched to THIS run. Runners that need a real HTTP server also use `bootIsolatedApiServer`.
import { spawn, spawnSync } from "node:child_process";
import { webcrypto as crypto } from "node:crypto";
import { readFileSync, cpSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { freePort, startIsolatedDatabase } from "./isolated-database.mjs";
import { createResources, handleInterrupts } from "./returns-test-resources.mjs";
import { sanitizedChildEnv } from "./isolation-guard.mjs";
import { ROOT } from "./migrations.mjs";

export { freePort, ROOT };
const VITEST = join(ROOT, "node_modules/vitest/vitest.mjs");

export function verifyPgtapPlan(file, expected) {
  const source = readFileSync(join(ROOT, "database/tests", file), "utf8");
  const matches = [...source.matchAll(/\bselect\s+plan\(\s*(\d+)\s*\)\s*;/giu)];
  if (matches.length !== 1)
    throw new Error(
      `${file}: expected exactly one pgTAP plan declaration, found ${matches.length}.`,
    );
  const declared = Number(matches[0][1]);
  if (expected !== undefined && declared !== expected)
    throw new Error(`${file}: expected a ${expected}-assertion pgTAP plan, found ${declared}.`);
  process.stdout.write(`Verified ${file} pgTAP plan: ${declared} assertions.\n`);
}

/**
 * Prepare an isolated, ownership-proven database. Returns handles the caller drives. The caller is
 * responsible for calling `cleanup()` in a `finally` (or using `runIsolatedDatabaseSuite`, which does).
 */
export async function createIsolatedStack() {
  const resources = createResources();
  const isolated = resources.workdir;
  function run(command, args, opts = {}) {
    const r = spawnSync(command, args, {
      cwd: isolated,
      encoding: "utf8",
      windowsHide: true,
      ...opts,
    });
    if (r.status !== 0)
      throw new Error(
        `isolated command failed: ${command} ${args.join(" ")} (${r.status})\n` +
          [r.stdout, r.stderr].filter(Boolean).join("\n"),
      );
    return r;
  }
  process.stdout.write(`Isolated project: ${resources.projectId}\n`);
  let database;
  try {
    database = await startIsolatedDatabase(resources);
  } catch (error) {
    resources.cleanup();
    throw error;
  }
  function applyFixtures(files) {
    for (const file of files ?? [])
      database.sql(readFileSync(join(ROOT, "database/tests", file), "utf8"));
    if (files?.length) process.stdout.write(`Applied disposable fixtures: ${files.join(", ")}\n`);
  }
  return {
    resources,
    root: ROOT,
    isolated,
    projectId: resources.projectId,
    dbContainer: database.container,
    database,
    sql: database.sql,
    run,
    applyFixtures,
    cleanup: () => resources.cleanup(),
  };
}

/**
 * Run a declarative isolated suite (pgTAP RLS and/or vitest integration) end to end.
 * @param {{
 *   name: string,
 *   setupSql?: string[],
 *   extraSql?: string,
 *   rls?: { files: string[], plans?: Array<{ file: string, expected?: number }> },
 *   vitest?: { dir: string, env: (database: any) => Record<string, string | undefined> },
 * }} spec
 */
export async function runIsolatedDatabaseSuite(spec) {
  if (!spec.rls && !spec.vitest)
    throw new Error("runIsolatedDatabaseSuite: spec must declare an rls and/or vitest target");
  // Verify pgTAP plan integrity BEFORE starting Docker so a tampered/weakened plan fails fast.
  for (const { file, expected } of spec.rls?.plans ?? []) verifyPgtapPlan(file, expected);

  const stack = await createIsolatedStack();
  const removeInterruptHandlers = handleInterrupts(() => stack.cleanup());
  try {
    stack.applyFixtures(spec.setupSql);
    if (spec.extraSql) stack.sql(spec.extraSql);
    if (spec.rls) stack.database.pgTap(spec.rls.files);
    if (spec.vitest) {
      // Strip any inherited database variables so the suite can only reach THIS run's disposable
      // database, then set exactly the isolated values it declares.
      stack.run(
        process.execPath,
        [VITEST, "run", spec.vitest.dir, "--testTimeout=60000", "--hookTimeout=60000"],
        {
          cwd: stack.root,
          stdio: "inherit",
          env: sanitizedChildEnv(spec.vitest.env(stack.database)),
        },
      );
    }
    process.stdout.write(`Isolated suite passed: ${spec.name}\n`);
  } finally {
    removeInterruptHandlers();
    stack.cleanup();
  }
}

/**
 * Boot the real Next.js API server on loopback against an isolated stack, verifying it comes up. Used by
 * the online-commerce runner. Returns the server handle + a killer the caller must invoke in `finally`.
 * The server env is sanitized then set to exactly the isolated values; production auth is not weakened.
 * @param {{ stack: Awaited<ReturnType<typeof createIsolatedStack>>, nextPort: number, env: Record<string,string|undefined>, healthPath?: string }} args
 */
export async function bootIsolatedApiServer({
  stack,
  nextPort,
  env,
  healthPath = "/api/v1/health",
}) {
  const baseUrl = `http://127.0.0.1:${nextPort}`;
  // The server reaches the database only through DATABASE_URL in its (sanitized) env; it runs from the
  // isolated workdir with a node_modules junction so no state leaks from the repo root.
  for (const name of [
    "app",
    "src",
    "proxy.ts",
    "packages",
    "package.json",
    "tsconfig.json",
    "next-env.d.ts",
    "next.config.ts",
  ])
    cpSync(join(stack.root, name), join(stack.isolated, name), { recursive: true });
  symlinkSync(
    join(stack.root, "node_modules"),
    join(stack.isolated, "node_modules"),
    process.platform === "win32" ? "junction" : "dir",
  );
  const server = spawn(
    process.execPath,
    [
      join(stack.root, "node_modules/next/dist/bin/next"),
      "dev",
      "--webpack",
      "--hostname",
      "127.0.0.1",
      "--port",
      String(nextPort),
    ],
    {
      cwd: stack.isolated,
      env: sanitizedChildEnv({
        NEXT_TELEMETRY_DISABLED: "1",
        COMMERCE_LICENSE_CHECK: "off",
        COMMERCE_MIN_POS_SDK: "0.0.0",
        ...env,
      }),
      windowsHide: true,
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let diagnostic = "";
  for (const stream of [server.stdout, server.stderr])
    stream.on("data", (chunk) => {
      diagnostic = (diagnostic + chunk.toString()).slice(-40000);
    });
  const killer = () => {
    if (server?.pid && server.exitCode === null) {
      if (process.platform === "win32") {
        const killed = spawnSync("taskkill", ["/pid", String(server.pid), "/t", "/f"], {
          windowsHide: true,
          stdio: "ignore",
        });
        if (killed.status !== 0)
          throw new Error("Could not stop owned Next.js process; cleanup aborted");
      } else process.kill(-server.pid, "SIGTERM");
    }
  };
  let ready = false;
  for (let n = 0; n < 120; n++) {
    if (server.exitCode !== null) throw new Error(`API server exited: ${diagnostic}`);
    try {
      if ((await fetch(`${baseUrl}${healthPath}`)).ok) {
        ready = true;
        break;
      }
    } catch {
      /* starting */
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  if (!ready) throw new Error(`API server did not start: ${diagnostic}`);
  return { server, baseUrl, killer, diagnosticTail: () => diagnostic };
}

export { crypto };
