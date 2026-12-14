// Phase 2F management API integration — restored on the per-run-isolated boundary (replaces the stub).
// Real route handlers and database functions against a disposable rt-<hex> DB; never touches the shared project.
import { runIsolatedDatabaseSuite } from "./isolated-database-suite.mjs";

await runIsolatedDatabaseSuite({
  name: "Phase 2F management API integration",
  setupSql: ["phase_2f_management.setup.sql"],
  vitest: {
    dir: "tests/api-integration",
    env: (database) => ({
      MGMT_TEST_DATABASE_URL: database.databaseUrl,
    }),
  },
});
