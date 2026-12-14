// DB-free tests for the isolated-suite harness. They prove: (a) a spec with no target is rejected BEFORE
// Docker is touched; (b) pgTAP plan integrity is verified BEFORE a database is created, so a
// tampered/weakened plan aborts the run. The isolation primitives the harness reuses (rt-<hex> minting,
// env sanitation, ownership cleanup) are covered by isolation-guard.test.ts.
import { describe, expect, it } from "vitest";

import {
  runIsolatedDatabaseSuite,
  verifyPgtapPlan,
} from "../../scripts/isolated-database-suite.mjs";

describe("verifyPgtapPlan — plan integrity gate", () => {
  it("accepts a real RLS plan at its known assertion count", () => {
    expect(() => verifyPgtapPlan("phase_2d_orders_rls.test.sql", 12)).not.toThrow();
    expect(() => verifyPgtapPlan("phase_2l_online_rls.test.sql", 20)).not.toThrow();
  });
  it("rejects a plan whose declared count was changed (anti weakening)", () => {
    expect(() => verifyPgtapPlan("phase_2d_orders_rls.test.sql", 99)).toThrow(
      /expected a 99-assertion pgTAP plan, found 12/,
    );
  });
  it("rejects a missing plan file rather than silently passing", () => {
    expect(() => verifyPgtapPlan("does-not-exist.test.sql")).toThrow();
  });
});

describe("runIsolatedDatabaseSuite — aborts before Docker when the spec is unsafe", () => {
  it("rejects a spec that declares neither an rls nor a vitest target", async () => {
    // Validation happens before createIsolatedStack (which is the only place Docker/resources are touched),
    // so this rejects without minting a project or issuing a single docker command.
    await expect(runIsolatedDatabaseSuite({ name: "empty" })).rejects.toThrow(
      /must declare an rls and\/or vitest target/,
    );
  });
  it("rejects BEFORE stack creation when a declared pgTAP plan no longer matches", async () => {
    await expect(
      runIsolatedDatabaseSuite({
        name: "tampered",
        rls: {
          files: ["database/tests/phase_2d_orders_rls.test.sql"],
          plans: [{ file: "phase_2d_orders_rls.test.sql", expected: 999 }],
        },
      }),
    ).rejects.toThrow(/expected a 999-assertion pgTAP plan/);
  });
});
