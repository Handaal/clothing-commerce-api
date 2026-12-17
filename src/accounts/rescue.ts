import { createHash, createHmac } from "node:crypto";

import { verifyShiftedSignature } from "../licensing/license";

// ADR-049 owner rescue. A lone owner who has lost the password, the till PIN and the recovery code cannot be
// helped by anyone in the shop (a manager may never reset an owner). The till shows a REQUEST CODE; the owner
// reads it to Shifted, who checks it is really the owner and signs it with the licence private key
// (`node tools/owner-rescue-gen.mjs`); the owner types the signed RESCUE KEY back on the till.
//
// The request code is an HMAC of this account's current secrets (PIN, password and recovery-code verifiers,
// all one-way hashes), so:
//   • it reveals nothing, and anyone may ask for one: unknown names and non-owners get a code too;
//   • a rescue key works once: using it changes the PIN and the recovery code, so the code changes;
//   • a key made for one shop or one owner never fits another.

export const RESCUE_KEY_TYPE = "zee-owner-rescue";
/** A rescue key is refused this long after Shifted made it. */
export const RESCUE_KEY_MAX_AGE_MS = 48 * 60 * 60 * 1000;

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export interface RescueState {
  readonly tenantId: string;
  readonly membershipId: string;
  readonly marker: string;
}

/** `XXXXX-XXXXX-XXXXX-XXXXX`: 100 bits of the HMAC, in letters and digits that are easy to read aloud. */
export function rescueRequestCode(
  secret: Uint8Array | null,
  username: string,
  state: RescueState | null,
): string {
  const input = [
    "zee-owner-rescue",
    state?.tenantId ?? "-",
    normalize(username),
    state?.marker ?? "-",
  ].join("|");
  const digest = secret
    ? createHmac("sha256", secret).update(input).digest()
    : createHash("sha256").update(input).digest();
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of digest) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5 && out.length < 20) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
    if (out.length === 20) break;
  }
  return out.replace(/(.{5})(?=.)/g, "$1-");
}

export const normalizeRequestCode = (code: string) => code.toUpperCase().replace(/[^A-Z2-7]/g, "");

const normalize = (username: string) => username.trim().toLowerCase();

interface RescuePayload {
  readonly req: string;
  readonly user: string;
  readonly iat: string;
  readonly exp: string;
}

/** The signed statement "<user> may reset their sign-in for request <req>", or null. */
export function verifyRescueKey(key: string, now = Date.now()): RescuePayload | null {
  const payload = verifyShiftedSignature(key);
  if (!payload || payload.typ !== RESCUE_KEY_TYPE || payload.product !== "zee") return null;
  const { req, user, iat, exp } = payload;
  if (typeof req !== "string" || typeof user !== "string") return null;
  if (typeof iat !== "string" || typeof exp !== "string") return null;
  const issued = Date.parse(iat);
  const ends = Date.parse(exp);
  if (Number.isNaN(issued) || Number.isNaN(ends) || now > ends) return null;
  if (ends - issued > RESCUE_KEY_MAX_AGE_MS || now - issued > RESCUE_KEY_MAX_AGE_MS) return null;
  if (normalizeRequestCode(req).length !== 20) return null;
  return { req: normalizeRequestCode(req), user: normalize(user), iat, exp };
}

/** Whether a verified rescue key was made for this username and this account's current state. */
export function rescueKeyFits(
  payload: RescuePayload,
  username: string,
  expectedCode: string,
): boolean {
  return payload.user === normalize(username) && payload.req === normalizeRequestCode(expectedCode);
}
