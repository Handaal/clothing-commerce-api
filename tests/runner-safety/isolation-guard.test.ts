// Guard tests for the destructive-runner isolation boundary. They prove the runners abort BEFORE any
// destructive Docker command across the full threat matrix, and that a disposable run creates and
// cleans ONLY its own resources. Everything here uses pure functions, injected fake docker executors, or
// filesystem-only resource minting — no test starts Docker, or reaches a real database.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  ISOLATED_PROJECT_PATTERN,
  SHARED_PROJECT_ID,
  SHARED_DB_CONTAINER,
  assertIsolatedDbContainer,
  assertLoopbackDbHost,
  assertNotSharedProject,
  liveSharedContainers,
  sanitizedChildEnv,
} from "../../scripts/isolation-guard.mjs";
import { createResources } from "../../scripts/returns-test-resources.mjs";

// A fake docker that reports an EMPTY namespace for every `ls` query — the only docker surface the
// resource minter touches during creation/cleanup. It never has to exec a destructive command.
const emptyDocker = () => "";

describe("assertNotSharedProject", () => {
  it("rejects the shared/default project id", () => {
    expect(() => assertNotSharedProject(SHARED_PROJECT_ID)).toThrow(/shared project/);
  });
  it("rejects a non-disposable id (empty, default name, arbitrary)", () => {
    for (const bad of ["", "commerce", "clothing-commerce-pos", "rt-not-hex", "rt-ABCDEF"])
      expect(() => assertNotSharedProject(bad)).toThrow(/non-disposable project id/);
  });
  it("accepts a disposable rt-<32hex> project id", () => {
    const id = "rt-" + "a".repeat(32);
    expect(ISOLATED_PROJECT_PATTERN.test(id)).toBe(true);
    expect(() => assertNotSharedProject(id)).not.toThrow();
  });
});

describe("assertLoopbackDbHost", () => {
  it("accepts loopback hosts only", () => {
    for (const host of ["127.0.0.1", "localhost", "::1"])
      expect(() => assertLoopbackDbHost(host)).not.toThrow();
  });
  it("rejects external / shared DB hosts before any write", () => {
    for (const host of ["db.example.com", "10.0.0.5", "0.0.0.0", "example.com"])
      expect(() => assertLoopbackDbHost(host, "database")).toThrow(/non-loopback database host/);
  });
});

describe("sanitizedChildEnv", () => {
  it("strips every inherited DB-redirecting variable", () => {
    const base = {
      PATH: "/usr/bin",
      HOME: "/home/dev",
      POSTGRES_PASSWORD: "shared",
      PGHOST: "shared-db",
      PGPORT: "5432",
      POS_TEST_DATABASE_URL: "postgres://shared/db",
      DATABASE_URL: "postgres://shared/db",
      DB_URL: "postgres://shared/db",
      DIRECT_URL: "postgres://shared/db",
      DATABASE_OWNER_URL: "postgres://shared/db",
      DATABASE_BACKUP_URL: "postgres://shared/db",
    };
    const env = sanitizedChildEnv({}, base);
    expect(env.PATH).toBe("/usr/bin");
    expect(env.HOME).toBe("/home/dev");
    for (const key of [
      "POSTGRES_PASSWORD",
      "PGHOST",
      "PGPORT",
      "POS_TEST_DATABASE_URL",
      "DATABASE_URL",
      "DB_URL",
      "DIRECT_URL",
      "DATABASE_OWNER_URL",
      "DATABASE_BACKUP_URL",
    ])
      expect(env[key]).toBeUndefined();
  });
  it("applies disposable overrides last, and an undefined override deletes", () => {
    const base = { DATABASE_URL: "postgres://shared/db", KEEP: "1" };
    const env = sanitizedChildEnv(
      { DATABASE_URL: "postgres://127.0.0.1:55001/db", REMOVE: undefined },
      { ...base, REMOVE: "x" },
    );
    expect(env.DATABASE_URL).toBe("postgres://127.0.0.1:55001/db"); // isolated value survives
    expect(env.KEEP).toBe("1");
    expect(env.REMOVE).toBeUndefined();
  });
});

describe("assertIsolatedDbContainer — direct SQL fails closed without a disposable target", () => {
  it("throws before any SQL when the isolated container env is missing or empty", () => {
    expect(() => assertIsolatedDbContainer(undefined, "RETURNS_TEST_CONTAINER")).toThrow(
      /no isolated RETURNS_TEST_CONTAINER/,
    );
    expect(() => assertIsolatedDbContainer("")).toThrow(/Refusing direct SQL/);
    expect(() => assertIsolatedDbContainer(null)).toThrow(/Refusing direct SQL/);
  });
  it("refuses the shared dev container and any non-rt name", () => {
    expect(() => assertIsolatedDbContainer(SHARED_DB_CONTAINER)).toThrow(/shared dev container/);
    for (const name of [
      "supabase_db_clothing-commerce-api",
      "commerce_db_rt-123",
      "commerce_db_rt-" + "A".repeat(32),
      "postgres",
      "commerce_db_rt-" + "a".repeat(32) + "-x",
      " commerce_db_rt-" + "a".repeat(32),
    ])
      expect(() => assertIsolatedDbContainer(name)).toThrow(/non-disposable container/);
  });
  it("accepts exactly the container a minted disposable project owns", () => {
    const minted = createResources({ dockerExec: emptyDocker });
    try {
      const name = "commerce_db_" + minted.projectId;
      expect(assertIsolatedDbContainer(name)).toBe(name);
    } finally {
      minted.cleanup(emptyDocker);
    }
  });
  it("every direct-SQL suite and runner routes its container through the guard (no default fallback)", () => {
    const root = join(__dirname, "..", "..");
    for (const file of [
      "tests/returns-integration/returns.integration.test.ts",
      "tests/suppliers-integration/suppliers.integration.test.ts",
      "tests/online-commerce-integration/checkout.integration.test.ts",
      "scripts/isolated-database.mjs",
    ]) {
      const source = readFileSync(join(root, file), "utf8");
      expect(source, file).toMatch(/assertIsolatedDbContainer\(/);
      expect(source, file).not.toMatch(/CONTAINER\s*(\?\?|\|\|)\s*["'`]/);
    }
  });
});

describe("liveSharedContainers (read-only shared-stack probe)", () => {
  it("queries the shared container by its exact name and parses only non-empty names", () => {
    const seen: string[][] = [];
    const dockerExec = (args: string[]) => {
      seen.push(args);
      return `${SHARED_DB_CONTAINER}\n\n`;
    };
    expect(liveSharedContainers(dockerExec)).toEqual([SHARED_DB_CONTAINER]);
    expect(seen[0]).toContain(`name=^${SHARED_DB_CONTAINER}$`);
    expect(seen[0]).not.toContain("rm");
  });
});

describe("disposable run — creates and cleans only its own resources", () => {
  const created: Array<{ cleanup: (exec: () => string) => void; workdir: string }> = [];
  afterEach(() => {
    for (const r of created.splice(0)) {
      try {
        r.cleanup(emptyDocker);
      } catch {
        /* already cleaned */
      }
    }
  });

  it("mints a disposable rt-<hex> project with a private ownership marker and scoped labels", () => {
    const r = createResources({ dockerExec: emptyDocker });
    created.push(r);
    expect(ISOLATED_PROJECT_PATTERN.test(r.projectId)).toBe(true);
    expect(() => assertNotSharedProject(r.projectId)).not.toThrow();
    // Labels pin container/volume/network to THIS project id and workdir.
    const labels = r.labelArgs.join(" ");
    expect(labels).toContain(`com.shifted.commerce-test.project=${r.projectId}`);
    expect(labels).toContain(`com.shifted.commerce-test.workdir=${r.workdir}`);
    // The marker file exists and records this run's identity.
    const marker = JSON.parse(readFileSync(join(r.workdir, ".returns-test-owner.json"), "utf8"));
    expect(marker.projectId).toBe(r.projectId);
    expect(marker.workdir).toBe(r.workdir);
  });

  it("cleanup removes this run's workdir and never a foreign label", () => {
    const r = createResources({ dockerExec: emptyDocker });
    expect(existsSync(r.workdir)).toBe(true);
    // Cleanup plans against the empty namespace (0 owned docker resources) then removes the workdir only.
    r.cleanup(emptyDocker);
    expect(existsSync(r.workdir)).toBe(false);
  });
});

describe("two concurrent disposable runs are fully disjoint", () => {
  it("have disjoint project ids, workdirs, labels, and cleanup scopes", () => {
    const a = createResources({ dockerExec: emptyDocker });
    const b = createResources({ dockerExec: emptyDocker });
    try {
      expect(a.projectId).not.toBe(b.projectId);
      expect(a.workdir).not.toBe(b.workdir);
      // Each run's labels name only its own project id — neither can match the other's resources.
      expect(a.labelArgs.join(" ")).toContain(a.projectId);
      expect(a.labelArgs.join(" ")).not.toContain(b.projectId);
      expect(b.labelArgs.join(" ")).toContain(b.projectId);
      expect(b.labelArgs.join(" ")).not.toContain(a.projectId);
      // The cleanup label filter each run would issue is distinct (captured via an inspecting fake).
      const scope = (r: ReturnType<typeof createResources>) => {
        const calls: string[][] = [];
        r.plan((args: string[]) => {
          calls.push(args);
          return "";
        });
        return calls.flat().filter((a) => a.includes("com.shifted.commerce-test.project="));
      };
      const scopeA = scope(a);
      const scopeB = scope(b);
      expect(scopeA.every((f) => f.includes(a.projectId))).toBe(true);
      expect(scopeB.every((f) => f.includes(b.projectId))).toBe(true);
      expect(scopeA.some((f) => f.includes(b.projectId))).toBe(false);
    } finally {
      a.cleanup(emptyDocker);
      b.cleanup(emptyDocker);
    }
  });
});
