// Phase 2D orders integration — restored on the per-run-isolated boundary (replaces the shared-CLI stub).
// Real orders repository against a disposable rt-<hex> DB; never touches the shared project.
import { runIsolatedDatabaseSuite } from "./isolated-database-suite.mjs";

await runIsolatedDatabaseSuite({
  name: "Phase 2D orders integration",
  setupSql: ["phase_2d_orders.setup.sql"],
  vitest: {
    dir: "tests/orders-integration",
    env: (database) => ({
      ORDERS_TEST_DATABASE_URL: database.databaseUrl,
    }),
  },
});
