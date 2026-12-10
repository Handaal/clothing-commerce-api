import { createPublicKey, verify } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import type { LicenseStatus } from "../contracts/licensing";
import { machineCode, normalizedMachineCode, normalizeMachineCode } from "./fingerprint";
import { LICENSE_PUBLIC_KEY_B64 } from "./public-key";

// Offline, machine-bound licence (the Modar cafe POS model). An activation key is a statement "this machine
// code is licensed to <shop>, until <date>" signed by Shifted's Ed25519 private key; the API checks it with the
// public key built in. Bound to the machine code, so copying the installation or the database to another
// computer needs a new key. The signature is checked again on every start, so editing the file gains nothing.
// This deters casual reuse; it is not unbreakable (anyone who can edit the API's code can remove the check).
//
// Zee keys carry `typ: "zee-license"` and `product: "zee"`, and Zee has its own key pair and machine-code salt:
// a Modar key can never unlock Zee, nor the other way round.

const WARN_DAYS = 7;
const CACHE_MS = 60_000;

export class LicenseError extends Error {
  readonly httpStatus: number;
  constructor(
    readonly code: "LICENSE_INVALID" | "LICENSE_REQUIRED" | "LICENSE_EXPIRED",
    message: string,
    httpStatus = 403,
  ) {
    super(message);
    this.name = "LicenseError";
    this.httpStatus = httpStatus;
  }
}

interface KeyPayload {
  readonly typ: string;
  readonly product: string;
  readonly fp: string;
  readonly iat: string;
  readonly name?: string;
  readonly exp?: string;
}

type Environment = Readonly<Record<string, string | undefined>>;

/** Where the activation key is kept: `COMMERCE_LICENSE_FILE`, else `.data/license.json` beside the API. */
export function licenseFilePath(environment: Environment = process.env): string {
  const configured = environment.COMMERCE_LICENSE_FILE?.trim();
  return configured ? path.resolve(configured) : path.join(process.cwd(), ".data", "license.json");
}

/** `COMMERCE_LICENSE_CHECK=off` turns the check off (the isolated test servers only). */
export function licenseCheckEnabled(environment: Environment = process.env): boolean {
  return environment.COMMERCE_LICENSE_CHECK?.trim().toLowerCase() !== "off";
}

export function isExpired(exp: string | null | undefined, now = Date.now()): boolean {
  if (!exp) return false;
  const at = Date.parse(exp);
  return !Number.isNaN(at) && now > at;
}

/** Checks the signature, that it is a Zee key, and that it was made for this machine. */
export function verifyActivationKey(
  key: string,
  expectedCode: string = normalizedMachineCode(),
  publicKeyB64: string = LICENSE_PUBLIC_KEY_B64,
): KeyPayload | null {
  try {
    const [payloadB64, signatureB64, extra] = key.trim().replace(/\s+/g, "").split(".");
    if (!payloadB64 || !signatureB64 || extra !== undefined) return null;
    const payloadBuf = Buffer.from(payloadB64, "base64url");
    const signature = Buffer.from(signatureB64, "base64url");
    const publicKey = createPublicKey({
      key: Buffer.from(publicKeyB64, "base64"),
      format: "der",
      type: "spki",
    });
    if (!verify(null, payloadBuf, publicKey, signature)) return null;
    const payload = JSON.parse(payloadBuf.toString("utf8")) as KeyPayload;
    if (payload.typ !== "zee-license" || payload.product !== "zee") return null;
    if (typeof payload.fp !== "string" || normalizeMachineCode(payload.fp) !== expectedCode) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

function toStatus(payload: KeyPayload | null, now = Date.now()): LicenseStatus {
  const expiresAt = payload?.exp ?? null;
  const expired = payload ? isExpired(expiresAt, now) : false;
  const daysLeft =
    payload && expiresAt && !expired
      ? Math.ceil((Date.parse(expiresAt) - now) / (24 * 60 * 60 * 1000))
      : null;
  return {
    activated: payload !== null,
    machineCode: machineCode(),
    licensedTo: payload?.name ?? null,
    expiresAt,
    expired,
    renewSoon: daysLeft !== null && daysLeft <= WARN_DAYS,
    daysLeft,
  };
}

let cache: { readonly at: number; readonly status: LicenseStatus } | null = null;

/**
 * The current licence. An activated licence is re-read from disk at most once a minute; a missing or invalid
 * one is re-read on every call, because the proxy runs as a separate module instance that an activation in a
 * route cannot refresh, and a just-activated shop must not stay locked for a minute.
 */
export function licenseStatus(environment: Environment = process.env): LicenseStatus {
  const now = Date.now();
  if (cache && cache.status.activated && now - cache.at < CACHE_MS) return cache.status;
  let payload: KeyPayload | null = null;
  const file = licenseFilePath(environment);
  if (existsSync(file)) {
    try {
      const saved = JSON.parse(readFileSync(file, "utf8")) as { key?: unknown };
      payload = typeof saved.key === "string" ? verifyActivationKey(saved.key) : null;
    } catch {
      payload = null;
    }
  }
  const status = toStatus(payload, now);
  cache = { at: now, status };
  return status;
}

/** Saves a pasted key once it is proven good for this machine; also how a key is renewed. */
export function activateLicense(
  key: string,
  environment: Environment = process.env,
): LicenseStatus {
  const payload = verifyActivationKey(key);
  if (!payload) {
    throw new LicenseError(
      "LICENSE_INVALID",
      "That activation key is not valid for this computer.",
      422,
    );
  }
  const file = licenseFilePath(environment);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(
    file,
    JSON.stringify(
      { key: key.trim().replace(/\s+/g, ""), activatedAt: new Date().toISOString() },
      null,
      2,
    ),
    "utf8",
  );
  const status = toStatus(payload);
  cache = { at: Date.now(), status };
  return status;
}

/** For tests: forget the cached status. */
export function resetLicenseCache(): void {
  cache = null;
}

/**
 * What a request may do. Without a licence only the licence, health and setup-status calls answer. With an
 * expired licence the shop is read-only (as in Modar): reading and signing in still work, changes do not.
 */
export function licenseGate(
  method: string,
  pathname: string,
  status: LicenseStatus,
): LicenseError | null {
  const route = pathname.replace(/\/+$/, "");
  if (method === "OPTIONS") return null;
  if (route === "/api/v1/health" || route === "/api/v1/license") return null;
  if (!status.activated) {
    // Setup status, and creating the business: that request carries the activation key and saves it.
    if (route === "/api/v1/setup" && (method === "GET" || method === "POST")) return null;
    return new LicenseError(
      "LICENSE_REQUIRED",
      "This shop is not activated yet. Enter the activation key on the POS.",
    );
  }
  if (status.expired) {
    const reading = method === "GET" || method === "HEAD";
    const signingIn = method === "POST" && READ_ONLY_POSTS.has(route);
    if (!reading && !signingIn) {
      return new LicenseError(
        "LICENSE_EXPIRED",
        "The licence has ended, so the shop is read-only. Enter a renewal key on the POS.",
      );
    }
  }
  return null;
}

/** Calls that change nothing in the shop and stay open on an expired licence. */
const READ_ONLY_POSTS = new Set([
  "/api/v1/auth/login",
  "/api/v1/auth/logout",
  "/api/v1/pos/auth/login",
]);
