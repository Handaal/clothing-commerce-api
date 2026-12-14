// Returns, refunds and suppliers against a disposable database: the pgTAP row-level-security plans, then
// the integration suites over the REAL Next.js API with locally signed sessions.
//
// --suppliers adds the supplier plans and suite, --staff the staff plan; --rls-only stops after the plans.
import { join } from "node:path";
import {
  bootIsolatedApiServer,
  createIsolatedStack,
  freePort,
} from "./isolated-database-suite.mjs";
import { sanitizedChildEnv } from "./isolation-guard.mjs";
import { BIND_FIXTURE_IDENTITIES_SQL, createTestSessions } from "./local-test-session.mjs";
import { handleInterrupts } from "./returns-test-resources.mjs";

const suppliers = process.argv.includes("--suppliers");
const staff = process.argv.includes("--staff");

const stack = await createIsolatedStack();
let stopServer = () => {};
function cleanup() {
  stopServer();
  stack.cleanup();
}
const removeInterruptHandlers = handleInterrupts(cleanup);
try {
  stack.database.pgTap([
    "phase_2m_returns_rls.test.sql",
    ...(suppliers
      ? ["phase_2n_suppliers_rls.test.sql", "phase_2c_inventory_operations_rls.test.sql"]
      : []),
    ...(staff ? ["phase_2o_staff_rls.test.sql"] : []),
    "phase_1c_b_tenant_rls.test.sql",
    "phase_2a_catalog_rls.test.sql",
    "phase_2b_inventory_rls.test.sql",
    "phase_2d_orders_rls.test.sql",
    "phase_2e_fulfillment_rls.test.sql",
    "phase_2l_online_rls.test.sql",
  ]);
  if (process.argv.includes("--rls-only")) {
    process.stdout.write("Returns and shared RLS suites passed.\n");
  } else {
    stack.applyFixtures([
      "phase_2h_pos_sale.setup.sql",
      "phase_2l_online.setup.sql",
      "phase_2m_returns.setup.sql",
      ...(suppliers ? ["phase_2n_suppliers.setup.sql"] : []),
    ]);
    stack.sql(BIND_FIXTURE_IDENTITIES_SQL);
    const { issueToken, signingKey } = createTestSessions();
    const server = await bootIsolatedApiServer({
      stack,
      nextPort: await freePort(),
      env: { DATABASE_URL: stack.database.databaseUrl, POS_AUTH_SIGNING_KEY: signingKey },
    });
    stopServer = server.killer;
    process.stdout.write(
      "Real Next.js API and disposable database ready; using locally signed test session.\n",
    );
    stack.run(
      process.execPath,
      [
        join(stack.root, "node_modules/vitest/vitest.mjs"),
        "run",
        "tests/returns-integration",
        ...(suppliers ? ["tests/suppliers-integration", "--fileParallelism=false"] : []),
        "--testTimeout=60000",
        "--hookTimeout=60000",
      ],
      {
        cwd: stack.root,
        stdio: "inherit",
        env: sanitizedChildEnv({
          RETURNS_TEST_URL: server.baseUrl,
          RETURNS_TEST_CONTAINER: stack.dbContainer,
          RETURNS_TEST_DATABASE_URL: stack.database.databaseUrl,
          RETURNS_TEST_TOKEN: issueToken("pos-full"),
          RETURNS_TEST_DENIED_TOKEN: issueToken("pos-no-payment"),
          RETURNS_TEST_SCOPED_TOKEN: issueToken("pos-wrong-branch"),
        }),
      },
    );
    process.stdout.write(
      "Returns/refunds database, RLS, concurrency and real API acceptance passed.\n",
    );
  }
} finally {
  removeInterruptHandlers();
  cleanup();
}
