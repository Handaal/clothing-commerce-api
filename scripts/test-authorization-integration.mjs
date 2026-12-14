// Phase 1D authorization integration — restored on the per-run-isolated boundary (replaces the stub).
// Real authorization repository against a disposable rt-<hex> DB; never touches the shared project.
import { runIsolatedDatabaseSuite } from "./isolated-database-suite.mjs";

await runIsolatedDatabaseSuite({
  name: "Phase 1D authorization integration",
  setupSql: ["phase_1d_authorization_repository.setup.sql"],
  vitest: {
    dir: "tests/authorization-integration",
    env: (database) => ({
      AUTHORIZATION_TEST_DATABASE_URL: database.databaseUrl,
    }),
  },
});
