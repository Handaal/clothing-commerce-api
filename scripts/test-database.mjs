// The database module, the migration tool and backups, against a real disposable PostgreSQL.
import { runIsolatedDatabaseSuite } from "./isolated-database-suite.mjs";

await runIsolatedDatabaseSuite({
  name: "Database module",
  vitest: {
    dir: "tests/database-integration",
    env: (database) => ({
      DATABASE_TEST_URL: database.databaseUrl,
      DATABASE_TEST_OWNER_URL: database.ownerUrl,
      DATABASE_TEST_ADMIN_URL: database.adminUrl,
      DATABASE_TEST_CONTAINER: database.container,
    }),
  },
});
