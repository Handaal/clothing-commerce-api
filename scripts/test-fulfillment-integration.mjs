// Phase 2E fulfillment integration — restored on the per-run-isolated boundary (replaces the stub).
// Real fulfillment repository against a disposable rt-<hex> DB; never touches the shared project.
import { runIsolatedDatabaseSuite } from "./isolated-database-suite.mjs";

await runIsolatedDatabaseSuite({
  name: "Phase 2E fulfillment integration",
  setupSql: ["phase_2e_fulfillment.setup.sql"],
  vitest: {
    dir: "tests/fulfillments-integration",
    env: (database) => ({
      FULFILLMENT_TEST_DATABASE_URL: database.databaseUrl,
    }),
  },
});
