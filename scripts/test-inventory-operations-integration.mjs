// Phase 2C inventory-operations integration — restored on the per-run-isolated boundary (replaces stub).
// Real inventory repository against a disposable rt-<hex> DB; never touches the shared project.
import { runIsolatedDatabaseSuite } from "./isolated-database-suite.mjs";

await runIsolatedDatabaseSuite({
  name: "Phase 2C inventory-operations integration",
  setupSql: ["phase_2c_inventory_operations.setup.sql"],
  vitest: {
    dir: "tests/inventory-integration",
    env: (database) => ({
      INVENTORY_TEST_DATABASE_URL: database.databaseUrl,
    }),
  },
});
