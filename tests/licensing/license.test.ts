import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { LicenseStatusSchema, type LicenseStatus } from "../../src/contracts";
import {
  machineCode,
  normalizeMachineCode,
  normalizedMachineCode,
} from "../../src/licensing/fingerprint";
import {
  activateLicense,
  isExpired,
  licenseCheckEnabled,
  licenseGate,
  licenseStatus,
  requestLicenseStatus,
  resetLicenseCache,
  saveTillKey,
  tillLicenseStatus,
  useLicensePublicKeyForTests,
  verifyActivationKey,
} from "../../src/licensing/license";
import { clientUpgradeRequired, compareVersions } from "../../src/http/client-version";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const PUBLIC_B64 = publicKey.export({ format: "der", type: "spki" }).toString("base64");
const CODE = normalizedMachineCode("guid:test-machine");

function key(payload: object, signer = privateKey): string {
  const buf = Buffer.from(JSON.stringify(payload), "utf8");
  return `${buf.toString("base64url")}.${sign(null, buf, signer).toString("base64url")}`;
}
const zee = (extra: object = {}) =>
  key({ typ: "zee-license", product: "zee", fp: CODE, iat: "2026-12-09T00:00:00Z", ...extra });

describe("machine code", () => {
  it("is 20 letters and digits in groups of five, and never Modar's for the same computer", () => {
    expect(machineCode("guid:test-machine")).toMatch(/^[0-9A-F]{5}(-[0-9A-F]{5}){3}$/);
    const modar = createHash("sha256")
      .update("shifted-cafe-pos::fingerprint::v1")
      .update("guid:test-machine")
      .digest("hex")
      .toUpperCase()
      .slice(0, 20);
    expect(CODE).not.toBe(modar);
    expect(normalizeMachineCode("ab12c-dE34f ")).toBe("AB12CDE34F");
  });
});

describe("activation keys", () => {
  it("accepts a Zee key signed for this machine, typed with dashes or line breaks", () => {
    expect(verifyActivationKey(zee({ name: "Zee Store" }), CODE, PUBLIC_B64)).toMatchObject({
      name: "Zee Store",
    });
    const k = zee();
    expect(
      verifyActivationKey(`${k.slice(0, 20)}\n${k.slice(20)}`, CODE, PUBLIC_B64),
    ).not.toBeNull();
    expect(
      verifyActivationKey(
        key({ typ: "zee-license", product: "zee", fp: machineCode("guid:test-machine") }),
        CODE,
        PUBLIC_B64,
      ),
    ).not.toBeNull();
  });

  it("refuses another machine, another signer, a tampered key and Modar-style keys", () => {
    expect(verifyActivationKey(zee(), normalizedMachineCode("guid:other"), PUBLIC_B64)).toBeNull();
    const stranger = generateKeyPairSync("ed25519").privateKey;
    expect(
      verifyActivationKey(
        key({ typ: "zee-license", product: "zee", fp: CODE }, stranger),
        CODE,
        PUBLIC_B64,
      ),
    ).toBeNull();
    const [payload, signature] = zee().split(".");
    const forged = Buffer.from(
      JSON.stringify({ typ: "zee-license", product: "zee", fp: CODE, name: "x" }),
    ).toString("base64url");
    expect(verifyActivationKey(`${forged}.${signature}`, CODE, PUBLIC_B64)).toBeNull();
    expect(verifyActivationKey(`${payload}`, CODE, PUBLIC_B64)).toBeNull();
    // A Modar licence has no typ; a Modar support code has typ "support".
    expect(verifyActivationKey(key({ fp: CODE, iat: "x" }), CODE, PUBLIC_B64)).toBeNull();
    expect(verifyActivationKey(key({ typ: "support", fp: CODE }), CODE, PUBLIC_B64)).toBeNull();
    expect(verifyActivationKey("not a key", CODE, PUBLIC_B64)).toBeNull();
  });

  it("ends only when an end date was given and has passed", () => {
    expect(isExpired(null)).toBe(false);
    expect(isExpired("2026-12-01T00:00:00Z", Date.parse("2026-12-02T00:00:00Z"))).toBe(true);
    expect(isExpired("2026-12-03T00:00:00Z", Date.parse("2026-12-02T00:00:00Z"))).toBe(false);
  });
});

describe("till keys and the shop's licence (ADR-048)", () => {
  const dirs: string[] = [];
  const tempEnv = () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "zee-licence-"));
    dirs.push(dir);
    return { COMMERCE_LICENSE_FILE: path.join(dir, "license.json") };
  };
  const OTHER = normalizedMachineCode("guid:second-till");
  const till = (fp: string, extra: object = {}) =>
    key({ typ: "zee-license", product: "zee", fp, iat: "2026-12-15T00:00:00Z", ...extra });
  const headers = (values: Record<string, string>) => new Headers(values);
  afterEach(() => {
    useLicensePublicKeyForTests(null);
    resetLicenseCache();
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it("is not activated without a key, and refuses a bad key without saving it", () => {
    const env = tempEnv();
    const status = licenseStatus(env);
    expect(LicenseStatusSchema.parse(status)).toMatchObject({
      activated: false,
      expired: false,
      machineCode: "",
    });
    expect(() => activateLicense("abc.def", env)).toThrow(/not valid/);
    resetLicenseCache();
    expect(licenseStatus(env).activated).toBe(false);
  });

  it("holds a till to its own key, and remembers good keys for the shop", () => {
    useLicensePublicKeyForTests(PUBLIC_B64);
    const env = tempEnv();
    const pos = (licence?: string) =>
      headers({
        "X-Client-Type": "pos-desktop",
        ...(licence ? { "X-Device-Licence": licence } : {}),
      });
    expect(requestLicenseStatus(pos(), env).activated).toBe(false);
    expect(requestLicenseStatus(headers({ "X-Client-Type": "admin-mobile" }), env).activated).toBe(
      false,
    );
    const first = till(CODE, { name: "Zee Store" });
    expect(requestLicenseStatus(pos(first), env)).toMatchObject({
      activated: true,
      licensedTo: "Zee Store",
      machineCode: machineCode("guid:test-machine"),
    });
    // The phone now sees the shop as activated: a till brought a good key.
    expect(requestLicenseStatus(headers({ "X-Client-Type": "admin-mobile" }), env).activated).toBe(
      true,
    );
    // Another till without its own key is still locked.
    expect(requestLicenseStatus(pos(), env).activated).toBe(false);
  });

  it("keeps one key per till, a renewal replacing the older one, and shows the best for the shop", () => {
    useLicensePublicKeyForTests(PUBLIC_B64);
    const env = tempEnv();
    expect(saveTillKey(till(CODE, { exp: "2026-12-01T00:00:00Z" }), env)).toBe(true);
    resetLicenseCache();
    expect(licenseStatus(env)).toMatchObject({ activated: true, expired: true });
    saveTillKey(till(OTHER, { exp: "2027-06-01T00:00:00Z" }), env);
    expect(licenseStatus(env)).toMatchObject({ expired: false, expiresAt: "2027-06-01T00:00:00Z" });
    expect(saveTillKey(till(CODE, { iat: "2026-12-20T00:00:00Z" }), env)).toBe(true);
    expect(licenseStatus(env)).toMatchObject({ expiresAt: null, expired: false });
    // An older key for the same till changes nothing; neither does the same key twice.
    expect(saveTillKey(till(CODE, { iat: "2026-12-01T00:00:00Z" }), env)).toBe(false);
    expect(saveTillKey(till(OTHER, { exp: "2027-06-01T00:00:00Z" }), env)).toBe(false);
  });

  it("reads the single-key file written before ADR-048", () => {
    useLicensePublicKeyForTests(PUBLIC_B64);
    const env = tempEnv();
    writeFileSync(env.COMMERCE_LICENSE_FILE, JSON.stringify({ key: till(CODE), activatedAt: "x" }));
    expect(licenseStatus(env).activated).toBe(true);
    expect(tillLicenseStatus(till(CODE)).activated).toBe(true);
    expect(tillLicenseStatus("nonsense").activated).toBe(false);
  });

  it("can be turned off only on purpose", () => {
    expect(licenseCheckEnabled({})).toBe(true);
    expect(licenseCheckEnabled({ COMMERCE_LICENSE_CHECK: "OFF" })).toBe(false);
  });
});

describe("what a request may do", () => {
  const base: LicenseStatus = {
    activated: true,
    machineCode: "AAAAA-BBBBB-CCCCC-DDDDD",
    licensedTo: "Zee",
    expiresAt: null,
    expired: false,
    renewSoon: false,
    daysLeft: null,
  };
  const none = { ...base, activated: false };
  const ended = { ...base, expiresAt: "2026-01-01T00:00:00Z", expired: true };

  it("without a key: only the licence, health and setup answer", () => {
    expect(licenseGate("GET", "/api/v1/license", none)).toBeNull();
    expect(licenseGate("POST", "/api/v1/license/", none)).toBeNull();
    expect(licenseGate("GET", "/api/v1/health", none)).toBeNull();
    expect(licenseGate("GET", "/api/v1/setup", none)).toBeNull();
    expect(licenseGate("POST", "/api/v1/setup", none)).toBeNull();
    expect(licenseGate("OPTIONS", "/api/v1/products", none)).toBeNull();
    expect(licenseGate("GET", "/api/v1/products", none)?.code).toBe("LICENSE_REQUIRED");
    expect(licenseGate("POST", "/api/v1/pos/auth/login", none)?.code).toBe("LICENSE_REQUIRED");
    expect(licenseGate("GET", "/api/v1/storefront/site", none)?.code).toBe("LICENSE_REQUIRED");
  });

  it("after the end date: reading and signing in work, changes do not", () => {
    expect(licenseGate("GET", "/api/v1/orders", ended)).toBeNull();
    expect(licenseGate("POST", "/api/v1/pos/auth/login", ended)).toBeNull();
    expect(licenseGate("POST", "/api/v1/auth/login", ended)).toBeNull();
    expect(licenseGate("POST", "/api/v1/license", ended)).toBeNull();
    expect(licenseGate("POST", "/api/v1/pos/sales", ended)?.code).toBe("LICENSE_EXPIRED");
    expect(licenseGate("PATCH", "/api/v1/products/x", ended)?.code).toBe("LICENSE_EXPIRED");
  });

  it("with a valid key: everything", () => {
    expect(licenseGate("POST", "/api/v1/pos/sales", base)).toBeNull();
    expect(licenseGate("DELETE", "/api/v1/products/x", base)).toBeNull();
  });
});

describe("too-old tills", () => {
  const h = (values: Record<string, string>) => new Headers(values);
  it("compares versions by number", () => {
    expect(compareVersions("0.82.0", "0.81.9")).toBeGreaterThan(0);
    expect(compareVersions("0.9.0", "0.10.0")).toBeLessThan(0);
    expect(compareVersions("rubbish", "0.82.0")).toBe(0);
  });

  it("tells only a till older than the minimum to update, and never on health", () => {
    const env = { COMMERCE_MIN_POS_SDK: "0.82.0" };
    const old = h({ "X-Client-Type": "pos-desktop", "X-Client-Version": "0.81.0" });
    expect(clientUpgradeRequired(old, "/api/v1/products", env)).toMatchObject({
      code: "CLIENT_UPGRADE_REQUIRED",
      minimum: "0.82.0",
    });
    expect(clientUpgradeRequired(old, "/api/v1/health", env)).toBeNull();
    const fresh = h({ "X-Client-Type": "pos-desktop", "X-Client-Version": "0.82.0" });
    expect(clientUpgradeRequired(fresh, "/api/v1/products", env)).toBeNull();
    const phone = h({ "X-Client-Type": "admin-mobile", "X-Client-Version": "0.1.0" });
    expect(clientUpgradeRequired(phone, "/api/v1/products", env)).toBeNull();
  });
});
