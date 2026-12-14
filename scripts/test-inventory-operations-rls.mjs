// Phase 2C inventory-operations RLS — restored on the per-run-isolated boundary (replaces the stub).
// Runs the real pgTAP plan against a disposable rt-<hex> database; never touches the shared dev project.
import { runIsolatedDatabaseSuite } from "./isolated-database-suite.mjs";

await runIsolatedDatabaseSuite({
  name: "Phase 2C inventory-operations RLS",
  rls: {
    files: ["database/tests/phase_2c_inventory_operations_rls.test.sql"],
    plans: [{ file: "phase_2c_inventory_operations_rls.test.sql", expected: 11 }],
  },
});
