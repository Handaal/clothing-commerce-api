// The development identity script, run for real against a disposable database.
import { runIsolatedDatabaseSuite } from "./isolated-database-suite.mjs";

await runIsolatedDatabaseSuite({
  name: "Development identity provisioning",
  vitest: {
    dir: "tests/dev-provisioning-integration",
    env: (database) => ({
      DEV_PROVISIONING_TEST_DATABASE_URL: database.databaseUrl,
      // The script under test writes here instead of to the local shop database.
      COMMERCE_DEV_DB_CONTAINER: database.container,
    }),
  },
});
