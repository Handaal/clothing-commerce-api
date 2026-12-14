import { describe, expect, it } from "vitest";

import {
  parseArgs,
  requireClerkSubject,
  requireOptIn,
} from "../../scripts/provision-dev-identity.mjs";

import { assertLocalContainer } from "../../scripts/isolation-guard.mjs";

describe("dev identity provisioning guards", () => {
  it("parses the clerk subject from either --flag value or --flag=value form", () => {
    expect(parseArgs(["--clerk-subject", "user_abc"])).toEqual({
      help: false,
      clerkSubject: "user_abc",
    });
    expect(parseArgs(["--clerk-subject=user_xyz"]).clerkSubject).toBe("user_xyz");
    expect(parseArgs(["--help"]).help).toBe(true);
  });

  it("rejects unknown arguments rather than silently ignoring them", () => {
    expect(() => parseArgs(["--tenant", "prod"])).toThrow(/Unknown argument/);
  });

  it("(1) fails without the explicit development opt-in", () => {
    expect(() => requireOptIn({})).toThrow(/COMMERCE_DEV_PROVISIONING=1/);
    expect(() => requireOptIn({ COMMERCE_DEV_PROVISIONING: "0" })).toThrow();
    expect(() => requireOptIn({ COMMERCE_DEV_PROVISIONING: "1" })).not.toThrow();
  });

  it("(3) fails when the Clerk subject is missing or blank", () => {
    expect(() => requireClerkSubject(undefined)).toThrow(/--clerk-subject/);
    expect(() => requireClerkSubject("   ")).toThrow(/--clerk-subject/);
    expect(requireClerkSubject("  user_abc  ")).toBe("user_abc");
  });

  it("(3) rejects subjects with whitespace, control, non-ASCII, or excessive length", () => {
    expect(requireClerkSubject("user_2Nkq8xYz09AbCdEf")).toBe("user_2Nkq8xYz09AbCdEf");
    // Interior whitespace / control / newline / non-ASCII cannot appear in a real Clerk userId.
    expect(() => requireClerkSubject("user_ab cd")).toThrow(/Invalid --clerk-subject/);
    expect(() => requireClerkSubject("user_ab\tcd")).toThrow(/Invalid --clerk-subject/);
    expect(() => requireClerkSubject("user_ab\ncd")).toThrow(/Invalid --clerk-subject/);
    expect(() => requireClerkSubject("user_'; drop")).toThrow(/Invalid --clerk-subject/);
    expect(() => requireClerkSubject("user_café")).toThrow(/Invalid --clerk-subject/);
    expect(() => requireClerkSubject(`user_${"x".repeat(300)}`)).toThrow(/Invalid --clerk-subject/);
  });

  it("(local-only) accepts the local database or a disposable test one, and nothing else", () => {
    const disposable = `commerce_db_rt-${"a".repeat(32)}`;
    for (const name of ["clothing-commerce-db", disposable])
      expect(assertLocalContainer(name)).toBe(name);
    for (const name of [undefined, "", "postgres", "hotelflow-db", `${disposable}-x`])
      expect(() => assertLocalContainer(name)).toThrow(/unknown database container/);
  });
});
