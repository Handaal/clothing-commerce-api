import { createPublicKey, verify } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import type { LicenseStatus } from "../contracts/licensing";
import { normalizeMachineCode } from "./fingerprint";
import { LICENSE_PUBLIC_KEY_B64 } from "./public-key";

// Offline, machine-bound licence (the Modar cafe POS model), one key per till computer (ADR-048). An activation
// key is a statement "this machine code is licensed to <shop>, until <date>" signed by Shifted's Ed25519
// private key. The POS reads its own computer's machine code, checks its key itself (also offline) and sends
// it with every call in `X-Device-Licence`; the API checks the signature again here. The API may run on a
// hosted server, so it never uses its own machine code.
//
// The API also remembers every till key it has seen (`.data/license.json`). The shop's status, which Admin
// Mobile and the storefront are held to, is the best of those keys: activated while any till's key is good.
// This deters casual reuse; it is not unbreakable (anyone who can edit the POS's code can remove the check).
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

let publicKeyInUse = testPublicKey(process.env) ?? LICENSE_PUBLIC_KEY_B64;

/**
 * The isolated HTTP test servers (and only they: the licence check must be off) may check signatures against a
 * test key pair, so a rescue key can be proven end to end without Shifted's private key.
 */
function testPublicKey(environment: Environment): string | null {
  const key = environment.COMMERCE_TEST_SIGNING_PUBLIC_KEY?.trim();
  return key && !licenseCheckEnabled(environment) ? key : null;
}

/** For tests: check keys against another public key (the real private key never leaves Shifted). */
export function useLicensePublicKeyForTests(publicKeyB64: string | null): void {
  publicKeyInUse = publicKeyB64 ?? LICENSE_PUBLIC_KEY_B64;
  verified.clear();
  seenTillKeys.clear();
  cache = null;
}

/**
 * Anything Shifted signs with its Ed25519 key (activation keys, owner rescue keys): `<payload>.<signature>`,
 * both base64url. Returns the JSON payload when the signature is good; the caller checks its `typ`.
 */
export function verifyShiftedSignature(
  key: string,
  publicKeyB64: string = publicKeyInUse,
): Record<string, unknown> | null {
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
    const payload: unknown = JSON.parse(payloadBuf.toString("utf8"));
    return payload !== null && typeof payload === "object" && !Array.isArray(payload)
      ? (payload as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** Checks the signature, that it is a Zee key and, when a code is given, that it was made for that machine. */
export function verifyActivationKey(
  key: string,
  expectedCode: string | null = null,
  publicKeyB64: string = publicKeyInUse,
): KeyPayload | null {
  const payload = verifyShiftedSignature(key, publicKeyB64) as Partial<KeyPayload> | null;
  if (!payload || payload.typ !== "zee-license" || payload.product !== "zee") return null;
  if (typeof payload.fp !== "string" || normalizeMachineCode(payload.fp).length !== 20) return null;
  if (expectedCode !== null && normalizeMachineCode(payload.fp) !== expectedCode) return null;
  return payload as KeyPayload;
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
    machineCode: payload ? formatCode(payload.fp) : "",
    licensedTo: payload?.name ?? null,
    expiresAt,
    expired,
    renewSoon: daysLeft !== null && daysLeft <= WARN_DAYS,
    daysLeft,
  };
}

function formatCode(fp: string): string {
  return normalizeMachineCode(fp).replace(/(.{5})(?=.)/g, "$1-");
}

const cleanKey = (key: string) => key.trim().replace(/\s+/g, "");

interface SavedTill {
  readonly key: string;
  readonly machineCode: string;
  readonly savedAt: string;
}

function readSavedKeys(file: string): string[] {
  if (!existsSync(file)) return [];
  try {
    const saved = JSON.parse(readFileSync(file, "utf8")) as { key?: unknown; tills?: unknown };
    const tills = Array.isArray(saved.tills) ? (saved.tills as Partial<SavedTill>[]) : [];
    const keys = tills
      .map((till) => till.key)
      .filter((key): key is string => typeof key === "string");
    // Before ADR-048 the file held one key: `{ key, activatedAt }`.
    if (typeof saved.key === "string") keys.push(saved.key);
    return keys;
  } catch {
    return [];
  }
}

/** The best of several keys: one with no end date, else the one that ends last. */
function bestOf(payloads: readonly KeyPayload[], now = Date.now()): KeyPayload | null {
  let best: KeyPayload | null = null;
  const rank = (p: KeyPayload) =>
    !p.exp
      ? Number.POSITIVE_INFINITY
      : isExpired(p.exp, now)
        ? Date.parse(p.exp) - 1e15
        : Date.parse(p.exp);
  for (const payload of payloads) if (!best || rank(payload) > rank(best)) best = payload;
  return best;
}

let cache: { readonly at: number; readonly status: LicenseStatus } | null = null;

/**
 * The shop's licence: the best key any till has brought. An activated licence is re-read from disk at most
 * once a minute; a missing one on every call, because the proxy runs as a separate module instance that an
 * activation in a route cannot refresh, and a just-activated shop must not stay locked for a minute.
 */
export function licenseStatus(environment: Environment = process.env): LicenseStatus {
  const now = Date.now();
  if (cache && cache.status.activated && now - cache.at < CACHE_MS) return cache.status;
  const payloads = readSavedKeys(licenseFilePath(environment))
    .map((key) => verifyActivationKey(key))
    .filter((payload): payload is KeyPayload => payload !== null);
  const status = toStatus(bestOf(payloads, now), now);
  cache = { at: now, status };
  return status;
}

const verified = new Map<string, KeyPayload | null>();

/** One till's own licence, from the key it sent. Verified keys are remembered (signatures are not free). */
export function tillLicenseStatus(key: string | null | undefined): LicenseStatus {
  if (!key) return toStatus(null);
  const clean = cleanKey(key);
  let payload = verified.get(clean);
  if (payload === undefined) {
    payload = verifyActivationKey(clean);
    if (verified.size > 200) verified.clear();
    verified.set(clean, payload);
  }
  return toStatus(payload);
}

/**
 * Remembers a till's key (one entry per machine code; a renewal replaces the older key). Returns whether the
 * file changed. Throws for a key that is not a valid Zee key.
 */
export function saveTillKey(key: string, environment: Environment = process.env): boolean {
  const clean = cleanKey(key);
  const payload = verifyActivationKey(clean);
  if (!payload) {
    throw new LicenseError("LICENSE_INVALID", "That activation key is not valid.", 422);
  }
  const file = licenseFilePath(environment);
  const fp = normalizeMachineCode(payload.fp);
  const tills: SavedTill[] = [];
  for (const saved of readSavedKeys(file)) {
    const other = verifyActivationKey(saved);
    if (!other) continue;
    if (saved === clean) return false;
    if (normalizeMachineCode(other.fp) === fp && other.iat > payload.iat) return false;
    if (normalizeMachineCode(other.fp) === fp) continue;
    tills.push({
      key: saved,
      machineCode: formatCode(other.fp),
      savedAt: new Date().toISOString(),
    });
  }
  tills.push({ key: clean, machineCode: formatCode(fp), savedAt: new Date().toISOString() });
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ tills }, null, 2), "utf8");
  cache = null;
  return true;
}

const seenTillKeys = new Set<string>();

/**
 * The licence a request is held to. A till (`X-Client-Type: pos-desktop`) is held to its own key; anything
 * else (Admin Mobile, the storefront) to the shop's. A till's good key is also remembered for the shop.
 */
export function requestLicenseStatus(
  headers: Pick<Headers, "get">,
  environment: Environment = process.env,
): LicenseStatus {
  if (headers.get("x-client-type") !== "pos-desktop") return licenseStatus(environment);
  const key = headers.get("x-device-licence");
  const status = tillLicenseStatus(key);
  if (status.activated && key && !seenTillKeys.has(key)) {
    try {
      saveTillKey(key, environment);
      seenTillKeys.add(key);
    } catch {
      // Remembering is a convenience for the shop status; the till's own check already passed.
    }
  }
  return status;
}

/** Saves a key once it is proven to be a Zee key; also how a key is renewed. */
export function activateLicense(
  key: string,
  environment: Environment = process.env,
): LicenseStatus {
  saveTillKey(key, environment);
  return tillLicenseStatus(key);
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
  // Getting back in (ADR-049): an ended licence must never lock the owner out of the shop's records.
  "/api/v1/auth/recover",
  "/api/v1/auth/recover-pin",
  "/api/v1/auth/reset-pin",
  "/api/v1/auth/rescue-code",
  "/api/v1/auth/rescue",
]);
