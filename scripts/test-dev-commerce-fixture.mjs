// The development commerce fixture script, run for real against a disposable database.
import { runIsolatedDatabaseSuite } from "./isolated-database-suite.mjs";

await runIsolatedDatabaseSuite({
  name: "Development commerce fixture",
  vitest: {
    dir: "tests/dev-commerce-fixture-integration",
    env: (database) => ({
      DEV_FIXTURE_TEST_DATABASE_URL: database.databaseUrl,
      // The script under test writes here instead of to the local shop database.
      COMMERCE_DEV_DB_CONTAINER: database.container,
    }),
  },
});
