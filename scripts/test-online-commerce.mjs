// Online commerce DB/RLS/concurrency + real-API acceptance — restored on the per-run-isolated boundary.
//
// Boots the REAL Next.js API server on loopback against a disposable rt-<hex> database and drives it over
// HTTP (mirrors test-offline-pos-http-isolated). Replaces the shared-CLI stub that reset + stopped the
// shared dev project. Never touches the shared dev project; cleans up only this run's resources.
//
// AUTH: ordinary POS tokens signed with a per-run key (scripts/local-test-session.mjs). No server bypass.
import { BIND_FIXTURE_IDENTITIES_SQL, createTestSessions } from "./local-test-session.mjs";
import { webcrypto as crypto } from "node:crypto";
import {
  bootIsolatedApiServer,
  createIsolatedStack,
  freePort,
} from "./isolated-database-suite.mjs";
import { sanitizedChildEnv } from "./isolation-guard.mjs";
import { handleInterrupts } from "./returns-test-resources.mjs";
import { join } from "node:path";

const stack = await createIsolatedStack();
const nextPort = await freePort();
let killServer = () => {};
const removeInterruptHandlers = handleInterrupts(() => {
  killServer();
  stack.cleanup();
});
try {
  // phase_2l_online depends on phase_2h_pos_sale (shared tenant/brand FKs), so both are required.
  stack.applyFixtures(["phase_2h_pos_sale.setup.sql", "phase_2l_online.setup.sql"]);
  stack.sql(BIND_FIXTURE_IDENTITIES_SQL);
  const { databaseUrl } = stack.database;

  const sessions = createTestSessions();
  const token = sessions.issueToken("pos-full");

  const serverEnv = {
    DATABASE_URL: databaseUrl,
    POS_AUTH_SIGNING_KEY: sessions.signingKey,
    OFFLINE_PIN_KEK: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64"),
  };
  const server = await bootIsolatedApiServer({ stack, nextPort, env: serverEnv });
  killServer = server.killer;
  process.stdout.write(
    "Real Next.js API + isolated database ready; running online-commerce acceptance.\n",
  );

  try {
    stack.run(
      process.execPath,
      [
        join(stack.root, "node_modules/vitest/vitest.mjs"),
        "run",
        "tests/online-commerce-integration",
        "--testTimeout=60000",
        "--hookTimeout=60000",
      ],
      {
        cwd: stack.root,
        stdio: "inherit",
        env: sanitizedChildEnv({
          ONLINE_TEST_URL: server.baseUrl,
          ONLINE_TEST_TOKEN: token,
          // The suite's direct SQL must hit THIS run's disposable database, never the shared dev stack.
          ONLINE_TEST_DB_CONTAINER: stack.dbContainer,
          // The suite re-reads the committed state directly from this run's disposable database.
          ONLINE_TEST_DATABASE_URL: databaseUrl,
        }),
      },
    );
  } catch (error) {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    process.stderr.write(
      `\n----- API server log tail -----\n${server.diagnosticTail()}\n----- end server log -----\n`,
    );
    throw error;
  }
  process.stdout.write("Isolated online-commerce acceptance passed.\n");
} finally {
  removeInterruptHandlers();
  killServer();
  stack.cleanup();
}
