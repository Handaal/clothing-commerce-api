// A disposable PostgreSQL for one test run: started empty in its own labelled container, given the same
// roles as the shop database (database/bootstrap.sql) and the full migration history through the same
// migration tool, then removed. Only resources proven to belong to this run are ever touched
// (returns-test-resources.mjs); there is no way to point this at another database.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:net";
import { basename, join } from "node:path";
import pg from "pg";
import { assertIsolatedDbContainer, assertNotSharedProject } from "./isolation-guard.mjs";
import { migrate, ROOT } from "./migrations.mjs";

// The shop's PostgreSQL version plus pgTAP. Built once, then reused from Docker's cache.
const IMAGE = "clothing-commerce-test-db:17.6";

export async function freePort() {
  const socket = createServer();
  await new Promise((resolve, reject) => {
    socket.once("error", reject);
    socket.listen(0, "127.0.0.1", resolve);
  });
  const port = socket.address().port;
  await new Promise((resolve) => socket.close(resolve));
  return port;
}

function docker(args, options = {}) {
  const result = spawnSync("docker", args, {
    encoding: "utf8",
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
    ...options,
  });
  if (result.status !== 0)
    throw new Error(
      `docker ${args[0]} failed (${result.status})\n${[result.stdout, result.stderr].filter(Boolean).join("\n")}`,
    );
  return result;
}

async function waitUntilReady(url) {
  let failure;
  for (let attempt = 0; attempt < 120; attempt += 1) {
    // Over TCP: the server that initializes the data folder listens on a socket only.
    const client = new pg.Client({ connectionString: url });
    client.on("error", () => {});
    try {
      await client.connect();
      await client.query("select 1");
      return;
    } catch (error) {
      failure = error;
    } finally {
      await client.end().catch(() => {});
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`The test database did not start: ${failure?.message}`);
}

/**
 * @param {ReturnType<typeof import("./returns-test-resources.mjs").createResources>} resources
 * @param {{ migrations?: boolean }} [options]
 */
export async function startIsolatedDatabase(resources, options = {}) {
  assertNotSharedProject(resources.projectId);
  resources.assertOwner();
  const container = assertIsolatedDbContainer(`commerce_db_${resources.projectId}`);
  const port = await freePort();
  const passwords = Object.fromEntries(
    ["admin", "owner", "api", "anon"].map((name) => [name, randomBytes(16).toString("hex")]),
  );
  const url = (user, password) => `postgresql://${user}:${password}@127.0.0.1:${port}/commerce`;
  docker(["build", "--quiet", "--tag", IMAGE, join(ROOT, "database/test-image")]);
  docker(
    [
      ...["run", "--detach", "--name", container, ...resources.labelArgs],
      ...["--publish", `127.0.0.1:${port}:5432`],
      // In memory: nothing is left behind, and no anonymous volume is created.
      ...["--tmpfs", "/var/lib/postgresql/data:rw"],
      ...["--env", "POSTGRES_USER=commerce_admin", "--env", "POSTGRES_PASSWORD"],
      ...["--env", "POSTGRES_DB=commerce"],
      ...["--env", "POSTGRES_INITDB_ARGS=--locale-provider=icu --icu-locale=en-US --encoding=UTF8"],
      IMAGE,
      // The same settings as the shop database (database/compose.yaml).
      ...["postgres", "-c", "effective_cache_size=128MB", "-c", "extra_float_digits=0"],
    ],
    { env: { ...process.env, POSTGRES_PASSWORD: passwords.admin } },
  );
  resources.plan(); // only this run's resources exist before anything is written
  const adminUrl = url("commerce_admin", passwords.admin);
  await waitUntilReady(adminUrl);

  /** Runs SQL as the administrator. Test fixtures only. */
  function sql(source) {
    return docker(
      [
        ...["exec", "--interactive", container, "psql", "-X", "-v", "ON_ERROR_STOP=1"],
        ...["-U", "commerce_admin", "-d", "commerce"],
      ],
      { input: source },
    );
  }

  sql(
    `\\set owner_password '${passwords.owner}'\n\\set api_password '${passwords.api}'\n` +
      readFileSync(join(ROOT, "database/bootstrap.sql"), "utf8") +
      // Lets a test look at the database the way a visitor without any rights would.
      `create role commerce_anon_test login password '${passwords.anon}' in role anon;\n` +
      "create schema extensions; create extension pgtap with schema extensions;\n" +
      "grant usage on schema extensions to public;\n",
  );
  const ownerUrl = url("postgres", passwords.owner);
  if (options.migrations !== false) await migrate(ownerUrl);

  return {
    container,
    sql,
    /** What the API uses. */
    databaseUrl: url("commerce_api", passwords.api),
    ownerUrl,
    adminUrl,
    anonUrl: url("commerce_anon_test", passwords.anon),
    /** Runs pgTAP files (names under database/tests) and fails unless every planned check passes. */
    pgTap(files) {
      docker(["cp", join(ROOT, "database/tests/."), `${container}:/tmp/pgtap`]);
      docker(
        [
          ...["exec", "--env", "PGOPTIONS=-c search_path=public,extensions", container],
          ...["pg_prove", "--username", "postgres", "--dbname", "commerce"],
          ...files.map((file) => `/tmp/pgtap/${basename(file)}`),
        ],
        { stdio: "inherit" },
      );
    },
  };
}
