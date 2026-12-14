// Phase 2H POS sale integration — restored on the per-run-isolated boundary (replaces the shared-CLI stub).
// Real connected-sale repository against a disposable rt-<hex> DB; never touches the shared project.
import { runIsolatedDatabaseSuite } from "./isolated-database-suite.mjs";

await runIsolatedDatabaseSuite({
  name: "Phase 2H POS sale integration",
  setupSql: ["phase_2h_pos_sale.setup.sql"],
  vitest: {
    dir: "tests/pos-sale-integration",
    env: (database) => ({
      POS_TEST_DATABASE_URL: database.databaseUrl,
    }),
  },
});
