import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { link, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import type { MediaUploadSigner } from "../catalog/catalog-management-service";

/**
 * Shop photos, kept as plain files in one folder: `<MEDIA_DIRECTORY>/<bucket>/<path>`. The apps upload
 * with a short-lived signed address for a path the SERVER already chose, and everyone reads them at
 * `/media/<bucket>/<path>`. A web server in front of the API may serve the same folder directly.
 */
const BUCKETS: ReadonlySet<string> = new Set(["product-media"]);
const UPLOAD_LIFETIME_MS = 2 * 60 * 60 * 1000;
export const MAXIMUM_PHOTO_BYTES = 50 * 1024 * 1024;

type Environment = Readonly<Record<string, string | undefined>>;

export function mediaDirectory(environment: Environment = process.env): string {
  const configured = environment.MEDIA_DIRECTORY?.trim();
  return configured
    ? path.resolve(/* turbopackIgnore: true */ configured)
    : path.join(/* turbopackIgnore: true */ process.cwd(), ".data", "media");
}

/** The kind of image, read from its first bytes: what a file claims to be is never trusted. */
export function imageTypeOf(bytes: Uint8Array): string | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes[0] === 0x89 && ascii(1, 4) === "PNG") return "image/png";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  if (ascii(4, 8) === "ftyp" && /avif|avis/u.test(ascii(8, 32))) return "image/avif";
  return null;
}

/** The file behind a bucket and path, or null when it could point outside the photo folder. */
function resolveFile(root: string, bucket: string, objectPath: string): string | null {
  if (!BUCKETS.has(bucket)) return null;
  const segments = objectPath.split("/");
  const safe = segments.every(
    (segment) =>
      segment !== "" &&
      segment !== "." &&
      segment !== ".." &&
      !segment.endsWith(".") &&
      // Backslashes, drive letters, alternate streams and control characters.

      !/[\\:\u0000-\u001f]/u.test(segment),
  );
  return safe ? path.join(root, bucket, ...segments) : null;
}

/** Links are signed with a key derived from the server's signing key, so there is no extra secret. */
function uploadKey(environment: Environment): Buffer | null {
  const secret = environment.POS_AUTH_SIGNING_KEY?.trim();
  if (!secret) return null;
  return createHmac("sha256", Buffer.from(secret, "base64")).update("media-upload-v1").digest();
}

function signature(key: Buffer, bucket: string, objectPath: string, expires: number): string {
  return createHmac("sha256", key)
    .update(JSON.stringify([bucket, objectPath, expires]))
    .digest("base64url");
}

function publicOrigin(environment: Environment): string | null {
  const configured = environment.API_PUBLIC_URL?.trim();
  if (!configured) return null;
  const url = new URL(configured);
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  return configured.replace(/\/+$/u, "");
}

/** Returns null when photos are not configured, which the contract models as `uploadUrl: null`. */
export function createMediaUploadSigner(
  environment: Environment = process.env,
  now: () => number = Date.now,
): MediaUploadSigner {
  return {
    async sign(bucket, objectPath) {
      const key = uploadKey(environment);
      const origin = publicOrigin(environment);
      if (!key || !origin || !resolveFile(mediaDirectory(environment), bucket, objectPath)) {
        console.error("[media] Photo uploads need API_PUBLIC_URL and POS_AUTH_SIGNING_KEY.");
        return null;
      }
      const expires = now() + UPLOAD_LIFETIME_MS;
      const location = [bucket, ...objectPath.split("/")].map(encodeURIComponent).join("/");
      const query = new URLSearchParams({
        expires: String(expires),
        signature: signature(key, bucket, objectPath, expires),
      });
      return {
        url: `${origin}/media/${location}?${query.toString()}`,
        expiresAt: new Date(expires).toISOString(),
      };
    },
  };
}

export type StoreOutcome = "stored" | "refused" | "exists" | "not-an-image";

export function uploadAllowed(
  input: { bucket: string; path: string; expires: string | null; signature: string | null },
  environment: Environment = process.env,
  now: () => number = Date.now,
): boolean {
  const key = uploadKey(environment);
  const expires = Number(input.expires);
  if (!key || !input.signature || !Number.isSafeInteger(expires) || expires < now()) return false;
  const expected = Buffer.from(signature(key, input.bucket, input.path, expires));
  const given = Buffer.from(input.signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** Saves a new photo. An address is used once: an existing photo is never replaced. */
export async function storePhoto(
  bucket: string,
  objectPath: string,
  bytes: Uint8Array,
  environment: Environment = process.env,
): Promise<StoreOutcome> {
  const file = resolveFile(mediaDirectory(environment), bucket, objectPath);
  if (!file) return "refused";
  if (imageTypeOf(bytes) === null) return "not-an-image";
  await mkdir(path.dirname(file), { recursive: true });
  // Written beside its final place and then linked, so a half-written photo is never visible.
  const partial = `${file}.${randomUUID()}.partial`;
  try {
    await writeFile(partial, bytes, { flag: "wx" });
    await link(partial, file);
    return "stored";
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return "exists";
    throw error;
  } finally {
    await rm(partial, { force: true });
  }
}

export interface StoredPhoto {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly contentType: string;
  readonly etag: string;
}

export async function readPhoto(
  bucket: string,
  objectPath: string,
  environment: Environment = process.env,
): Promise<StoredPhoto | null> {
  const file = resolveFile(mediaDirectory(environment), bucket, objectPath);
  if (!file) return null;
  try {
    const bytes = new Uint8Array(await readFile(/* turbopackIgnore: true */ file));
    const contentType = imageTypeOf(bytes);
    if (contentType === null) return null;
    const etag = `"${createHash("sha256").update(bytes).digest("base64url").slice(0, 27)}"`;
    return { bytes, contentType, etag };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR" || code === "EISDIR" || code === "ENAMETOOLONG")
      return null;
    throw error;
  }
}
