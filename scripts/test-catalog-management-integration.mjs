// Phase 2J catalog-management integration — restored on the per-run-isolated boundary (replaces stub).
// Real catalog-management repository against a disposable rt-<hex> DB; never touches the shared project.
import { runIsolatedDatabaseSuite } from "./isolated-database-suite.mjs";

await runIsolatedDatabaseSuite({
  name: "Phase 2J catalog-management integration",
  setupSql: ["phase_2j_catalog.setup.sql"],
  vitest: {
    dir: "tests/catalog-management-integration",
    env: (database) => ({
      MGMT_TEST_DATABASE_URL: database.databaseUrl,
    }),
  },
});
