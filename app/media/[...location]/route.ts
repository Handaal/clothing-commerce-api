import { NextResponse } from "next/server";

import {
  MAXIMUM_PHOTO_BYTES,
  readPhoto,
  storePhoto,
  uploadAllowed,
} from "../../../src/merchandising/media-storage";

// Outside /api on purpose: the licence check in front of /api buffers at most 10 MB of a request.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const OPEN = { "Access-Control-Allow-Origin": "*" };

/** The bucket and path in the address, or null when it is not a valid address. */
function locate(request: Request): { bucket: string; path: string } | null {
  try {
    const [bucket = "", ...segments] = new URL(request.url).pathname
      .replace(/^\/media\//u, "")
      .split("/")
      .map(decodeURIComponent);
    // A slash hidden inside a segment would make two addresses mean the same photo.
    if (segments.some((segment) => segment.includes("/"))) return null;
    return { bucket, path: segments.join("/") };
  } catch {
    return null;
  }
}

/** Public photos. Paths are unique per upload, so a photo at an address never changes. */
async function serve(request: Request, withBody: boolean) {
  const location = locate(request);
  const photo = location && (await readPhoto(location.bucket, location.path));
  if (!photo) return new Response(null, { status: 404, headers: OPEN });
  const headers = {
    ...OPEN,
    "Cache-Control": "public, max-age=3600",
    "Content-Type": photo.contentType,
    ETag: photo.etag,
    "X-Content-Type-Options": "nosniff",
  };
  if (request.headers.get("If-None-Match") === photo.etag)
    return new Response(null, { status: 304, headers });
  return new Response(withBody ? photo.bytes : null, {
    headers: { ...headers, "Content-Length": String(photo.bytes.byteLength) },
  });
}

export function GET(request: Request) {
  return serve(request, true);
}

export function HEAD(request: Request) {
  return serve(request, false);
}

export function OPTIONS() {
  return new Response(null, {
    status: 204,
    headers: {
      ...OPEN,
      "Access-Control-Allow-Methods": "GET, HEAD, PUT, OPTIONS",
      "Access-Control-Allow-Headers": "*",
      "Access-Control-Max-Age": "86400",
    },
  });
}

function refuse(status: number, code: string, message: string) {
  const requestId = crypto.randomUUID();
  return NextResponse.json(
    { error: { code, message, requestId } },
    { status, headers: { ...OPEN, "X-Request-Id": requestId } },
  );
}

/** Receives a photo at an address made by the upload-intent endpoints. The signature is the permission. */
export async function PUT(request: Request) {
  const notAllowed = () =>
    refuse(403, "FORBIDDEN", "This upload address is not valid or has expired.");
  const tooLarge = () => refuse(413, "VALIDATION_ERROR", "The photo is too large.");
  const location = locate(request);
  const query = new URL(request.url).searchParams;
  if (
    !location ||
    !uploadAllowed({
      ...location,
      expires: query.get("expires"),
      signature: query.get("signature"),
    })
  )
    return notAllowed();
  if (Number(request.headers.get("Content-Length") ?? 0) > MAXIMUM_PHOTO_BYTES) return tooLarge();
  const bytes = await readLimited(request);
  if (bytes === null) return tooLarge();
  switch (await storePhoto(location.bucket, location.path, bytes)) {
    case "stored":
      return NextResponse.json(location, { headers: OPEN });
    case "exists":
      return refuse(409, "CONFLICT", "A photo was already uploaded to this address.");
    case "not-an-image":
      return refuse(415, "VALIDATION_ERROR", "Send a JPEG, PNG, WebP or AVIF photo.");
    case "refused":
      return notAllowed();
  }
}

/** Reads the body, stopping as soon as it passes the limit. */
async function readLimited(request: Request): Promise<Uint8Array | null> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (request.body) {
    const reader = request.body.getReader();
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      size += part.value.byteLength;
      if (size > MAXIMUM_PHOTO_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(part.value);
    }
  }
  return Buffer.concat(chunks);
}
