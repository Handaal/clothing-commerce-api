// Online commerce DB/RLS/concurrency + real-API acceptance — restored on the per-run-isolated boundary.
//
// Boots the REAL Next.js API server on loopback against a disposable rt-<hex> Supabase and drives it over
// HTTP (mirrors test-offline-pos-http-isolated). Replaces the shared-CLI stub that reset + stopped the
// shared dev project. Never touches the shared dev project; cleans up only this run's resources.
//
// AUTH: ordinary POS tokens signed with a per-run key (scripts/local-test-session.mjs). No server bypass.
import { BIND_FIXTURE_IDENTITIES_SQL, createTestSessions } from "./local-test-session.mjs";
import { webcrypto as crypto } from "node:crypto";
import {
  bootIsolatedApiServer,
  createIsolatedStack,
  EXCLUDE_KEEP_API,
} from "./isolated-supabase-suite.mjs";
import { sanitizedChildEnv } from "./supabase-isolation-guard.mjs";
import { handleInterrupts } from "./returns-test-resources.mjs";
import { join } from "node:path";

const stack = await createIsolatedStack({ excluded: EXCLUDE_KEEP_API, extraPorts: 1 });
const nextPort = stack.ports.extra[0];
let killServer = () => {};
const removeInterruptHandlers = handleInterrupts(() => {
  killServer();
  stack.cleanup();
});
try {
  // phase_2l_online depends on phase_2h_pos_sale (shared tenant/brand FKs), so both are required.
  stack.applyFixtures(["phase_2h_pos_sale.setup.sql", "phase_2l_online.setup.sql"]);
  stack.sql(BIND_FIXTURE_IDENTITIES_SQL);
  const status = stack.getStatus();

  const sessions = createTestSessions();
  const token = sessions.issueToken("pos-full");

  const serverEnv = {
    SUPABASE_URL: status.API_URL,
    SUPABASE_SERVICE_ROLE_KEY: status.SERVICE_ROLE_KEY,
    POS_AUTH_SIGNING_KEY: sessions.signingKey,
    OFFLINE_PIN_KEK: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64"),
  };
  const server = await bootIsolatedApiServer({ stack, nextPort, env: serverEnv });
  killServer = server.killer;
  process.stdout.write(
    "Real Next.js API + isolated Supabase ready; running online-commerce acceptance.\n",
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
          // The suite re-reads the committed state directly from the disposable DB via the service-role
          // client, so it requires SUPABASE_URL/SERVICE_ROLE_KEY (its own disposable-DB guard) in addition
          // to the HTTP entrypoint. Point both at THIS run's isolated stack.
          SUPABASE_URL: status.API_URL,
          SUPABASE_SERVICE_ROLE_KEY: status.SERVICE_ROLE_KEY,
          POS_TEST_SUPABASE_URL: status.API_URL,
          POS_TEST_SUPABASE_SERVICE_ROLE_KEY: status.SERVICE_ROLE_KEY,
          POS_TEST_SUPABASE_ANON_KEY: status.ANON_KEY,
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
