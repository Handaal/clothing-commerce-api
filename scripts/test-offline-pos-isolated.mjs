// The offline POS surface against its own disposable database: the pgTAP row-level-security plan and the
// `tests/offline-pos-integration` suite (real route handlers + real database functions). Only the
// external identity is faked; the database, functions, RLS, idempotency/replay, reconciliation and
// inventory are all real.
//
// --rls-only runs just the pgTAP plan; --skip-rls runs just the integration suite; default runs both.
import { webcrypto as crypto } from "node:crypto";
import { runIsolatedDatabaseSuite } from "./isolated-database-suite.mjs";

const rlsOnly = process.argv.includes("--rls-only");
const skipRls = process.argv.includes("--skip-rls");

await runIsolatedDatabaseSuite({
  name: "Offline POS",
  setupSql: ["phase_2h_pos_sale.setup.sql", "phase_2i_offline_pos.setup.sql"],
  rls: skipRls ? undefined : { files: ["phase_2i_offline_pos_rls.test.sql"] },
  vitest: rlsOnly
    ? undefined
    : {
        dir: "tests/offline-pos-integration",
        env: (database) => ({
          POS_TEST_DATABASE_URL: database.databaseUrl,
          POS_TEST_ANON_DATABASE_URL: database.anonUrl,
          POS_TEST_OFFLINE_PIN_KEK: Buffer.from(
            crypto.getRandomValues(new Uint8Array(32)),
          ).toString("base64"),
        }),
      },
});
