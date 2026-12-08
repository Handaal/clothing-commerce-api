import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { z } from "zod";

/** One-way scrypt verifier, in the JSON shape the database stores. */
export const StoredVerifierSchema = z.object({
  salt: z.string(),
  hash: z.string(),
  n: z.number().int(),
  r: z.number().int(),
  p: z.number().int(),
  keyLength: z.number().int(),
});
export type StoredVerifier = z.infer<typeof StoredVerifierSchema>;

interface ScryptCost {
  readonly n: number;
  readonly r: number;
  readonly p: number;
  readonly keyLength: number;
  readonly saltLength: number;
}
/** Passwords guard remote sign-in, so they cost five times a till PIN (OWASP: N=2^14, r=8, p=5). */
export const PASSWORD_SCRYPT: ScryptCost = { n: 16384, r: 8, p: 5, keyLength: 32, saltLength: 16 };

function derive(secret: string, salt: Buffer, cost: Omit<ScryptCost, "saltLength">) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(
      // Unicode passwords typed on different keyboards must produce the same bytes.
      secret.normalize("NFKC"),
      salt,
      cost.keyLength,
      { N: cost.n, r: cost.r, p: cost.p, maxmem: 256 * 1024 * 1024 },
      (error, key) => (error ? reject(error) : resolve(key)),
    );
  });
}

export async function createVerifier(
  secret: string,
  cost: ScryptCost = PASSWORD_SCRYPT,
): Promise<StoredVerifier> {
  const salt = randomBytes(cost.saltLength);
  const hash = await derive(secret, salt, cost);
  return {
    salt: salt.toString("base64"),
    hash: hash.toString("base64"),
    n: cost.n,
    r: cost.r,
    p: cost.p,
    keyLength: cost.keyLength,
  };
}

/** Constant-time check. Malformed stored material is a plain "no". */
export async function verifySecret(secret: string, stored: StoredVerifier): Promise<boolean> {
  try {
    const expected = Buffer.from(stored.hash, "base64");
    const candidate = await derive(secret, Buffer.from(stored.salt, "base64"), stored);
    return candidate.length === expected.length && timingSafeEqual(candidate, expected);
  } catch {
    return false;
  }
}

/** Hand-typed codes ignore case, spaces and dashes. */
export function normalizeCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/gu, "");
}

export function matchesSecretCode(candidate: string, expected: string): boolean {
  const digest = (value: string) => createHash("sha256").update(normalizeCode(value)).digest();
  return timingSafeEqual(digest(candidate), digest(expected));
}

// No 0/O or 1/I. Exactly 32 symbols, so masking a random byte is unbiased.
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** 100 random bits as XXXX-XXXX-XXXX-XXXX-XXXX. */
export function generateRecoveryCode(): string {
  const symbols = [...randomBytes(20)].map((byte) => CODE_ALPHABET[byte & 31]).join("");
  return symbols.match(/.{4}/gu)!.join("-");
}

const APP_SESSION_TOKEN = /^app_[A-Za-z0-9_-]{43}$/u;
export const generateSessionToken = () => `app_${randomBytes(32).toString("base64url")}`;
export const hashSessionToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** The app session token a request carries, or null (no token, or a POS token). */
export function readAppSessionToken(request: Request): string | null {
  const match = /^Bearer\s+(\S+)$/iu.exec(request.headers.get("Authorization")?.trim() ?? "");
  return match && APP_SESSION_TOKEN.test(match[1]) ? match[1] : null;
}
