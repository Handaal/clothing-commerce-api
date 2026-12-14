import { describe, expect, it } from "vitest";

import { parseArgs, requireOptIn } from "../../scripts/provision-dev-commerce-fixture.mjs";

import { assertLocalContainer } from "../../scripts/isolation-guard.mjs";

describe("dev commerce fixture guards", () => {
  it("parses --help and takes no other arguments", () => {
    expect(parseArgs([])).toEqual({ help: false });
    expect(parseArgs(["--help"]).help).toBe(true);
    expect(parseArgs(["-h"]).help).toBe(true);
  });

  it("rejects unknown arguments rather than silently ignoring them", () => {
    expect(() => parseArgs(["--tenant", "prod"])).toThrow(/Unknown argument/);
    expect(() => parseArgs(["--clerk-subject", "user_x"])).toThrow(/Unknown argument/);
  });

  it("(opt-in) fails without the explicit development opt-in", () => {
    expect(() => requireOptIn({})).toThrow(/COMMERCE_DEV_FIXTURES=1/);
    expect(() => requireOptIn({ COMMERCE_DEV_FIXTURES: "0" })).toThrow();
    expect(() => requireOptIn({ COMMERCE_DEV_FIXTURES: "1" })).not.toThrow();
  });

  it("(local-only) accepts the local database or a disposable test one, and nothing else", () => {
    const disposable = `commerce_db_rt-${"a".repeat(32)}`;
    for (const name of ["clothing-commerce-db", disposable])
      expect(assertLocalContainer(name)).toBe(name);
    for (const name of [undefined, "", "postgres", "hotelflow-db", `${disposable}-x`])
      expect(() => assertLocalContainer(name)).toThrow(/unknown database container/);
  });
});
