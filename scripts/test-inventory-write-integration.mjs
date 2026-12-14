// Phase 2G inventory-write integration — restored on the per-run-isolated boundary (replaces the stub).
// Real inventory-write repository against a disposable rt-<hex> DB; never touches the shared project.
import { runIsolatedDatabaseSuite } from "./isolated-database-suite.mjs";

await runIsolatedDatabaseSuite({
  name: "Phase 2G inventory-write integration",
  setupSql: ["phase_2g_inventory_write.setup.sql", "phase_3a_inventory_channels.setup.sql"],
  vitest: {
    dir: "tests/inventory-write-integration",
    env: (database) => ({
      MGMT_TEST_DATABASE_URL: database.databaseUrl,
    }),
  },
});
