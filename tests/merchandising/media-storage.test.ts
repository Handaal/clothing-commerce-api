import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET, HEAD, OPTIONS, PUT } from "../../app/media/[...location]/route";
import {
  createMediaUploadSigner,
  imageTypeOf,
  MAXIMUM_PHOTO_BYTES,
  readPhoto,
  storePhoto,
  uploadAllowed,
} from "../../src/merchandising/media-storage";

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from("pixels"),
]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const HOUR = 60 * 60 * 1000;

let directory: string;
beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "media-test-"));
  vi.stubEnv("MEDIA_DIRECTORY", directory);
  vi.stubEnv("API_PUBLIC_URL", "https://api.shop.test/");
  vi.stubEnv("POS_AUTH_SIGNING_KEY", Buffer.alloc(32, 7).toString("base64"));
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function signed(objectPath: string): Promise<string> {
  const upload = await createMediaUploadSigner().sign("product-media", objectPath, "image/png");
  return upload!.url;
}
const put = (url: string, body: BodyInit, headers: Record<string, string> = {}) =>
  PUT(new Request(url, { method: "PUT", body, headers, duplex: "half" } as RequestInit));
const get = (url: string, headers: Record<string, string> = {}) =>
  GET(new Request(url, { headers }));

describe("media upload signer", () => {
  it("signs an address for exactly the chosen path, valid for two hours", async () => {
    const now = Date.parse("2026-12-14T10:00:00Z");
    const upload = await createMediaUploadSigner(process.env, () => now).sign(
      "product-media",
      "tenant/a b.png",
      "image/png",
    );
    const url = new URL(upload!.url);
    expect(url.origin + url.pathname).toBe(
      "https://api.shop.test/media/product-media/tenant/a%20b.png",
    );
    expect(upload!.expiresAt).toBe("2026-12-14T12:00:00.000Z");
    const input = {
      bucket: "product-media",
      path: "tenant/a b.png",
      expires: url.searchParams.get("expires"),
      signature: url.searchParams.get("signature"),
    };
    expect(uploadAllowed(input, process.env, () => now + 2 * HOUR)).toBe(true);
    expect(uploadAllowed(input, process.env, () => now + 2 * HOUR + 1)).toBe(false);
    expect(uploadAllowed({ ...input, path: "tenant/b.png" }, process.env, () => now)).toBe(false);
    expect(uploadAllowed({ ...input, bucket: "other" }, process.env, () => now)).toBe(false);
    expect(
      uploadAllowed({ ...input, expires: String(now + 9 * HOUR) }, process.env, () => now),
    ).toBe(false);
    expect(uploadAllowed({ ...input, signature: null }, process.env, () => now)).toBe(false);
    expect(
      uploadAllowed(
        input,
        { POS_AUTH_SIGNING_KEY: Buffer.alloc(32, 8).toString("base64") },
        () => now,
      ),
    ).toBe(false);
  });

  it("returns null when photos are not configured, or the path is unsafe", async () => {
    const without = (name: string) => ({ ...process.env, [name]: undefined });
    for (const environment of [without("API_PUBLIC_URL"), without("POS_AUTH_SIGNING_KEY")])
      expect(
        await createMediaUploadSigner(environment).sign("product-media", "a.png", "image/png"),
      ).toBeNull();
    const signer = createMediaUploadSigner();
    expect(await signer.sign("product-media", "../a.png", "image/png")).toBeNull();
    expect(await signer.sign("other-bucket", "a.png", "image/png")).toBeNull();
  });
});

describe("photo files", () => {
  it("recognizes images by their bytes", () => {
    const ascii = (text: string) => Buffer.from(text, "latin1");
    expect(imageTypeOf(PNG)).toBe("image/png");
    expect(imageTypeOf(JPEG)).toBe("image/jpeg");
    expect(imageTypeOf(ascii("RIFF\x00\x00\x00\x00WEBPVP8 "))).toBe("image/webp");
    expect(imageTypeOf(ascii("\x00\x00\x00\x20ftypavif\x00\x00\x00\x00avifmif1"))).toBe(
      "image/avif",
    );
    expect(imageTypeOf(ascii("\x00\x00\x00\x20ftypmif1\x00\x00\x00\x00mif1avif"))).toBe(
      "image/avif",
    );
    for (const other of ["", "<svg xmlns='x'/>", "<html></html>", "GIF89a", "%PDF-1.7"])
      expect(imageTypeOf(ascii(other)), other).toBeNull();
  });

  it.each([
    "../secret.png",
    "a/../../secret.png",
    "a//b.png",
    "/a.png",
    "a\\..\\b.png",
    "C:/x.png",
    "a.png:stream",
    "a.png.",
    "a/./b.png",
    "a\u0000.png",
    "",
  ])("never leaves the photo folder: %j", async (objectPath) => {
    expect(await storePhoto("product-media", objectPath, PNG)).toBe("refused");
    expect(await readPhoto("product-media", objectPath)).toBeNull();
    expect(await readdir(directory)).toEqual([]);
  });

  it("lets exactly one of several simultaneous uploads win and leaves no partial file", async () => {
    const outcomes = await Promise.all(
      Array.from({ length: 8 }, (_, n) =>
        storePhoto("product-media", "t/a.png", Buffer.concat([PNG, Buffer.from([n])])),
      ),
    );
    expect(outcomes.filter((outcome) => outcome === "stored")).toHaveLength(1);
    expect(outcomes.filter((outcome) => outcome === "exists")).toHaveLength(7);
    expect(await readdir(path.join(directory, "product-media", "t"))).toEqual(["a.png"]);
  });
});

describe("photo addresses", () => {
  it("stores an upload and serves the same bytes to any website", async () => {
    const url = await signed("t/photo é.png");
    const stored = await put(url, PNG, { "Content-Type": "image/png" });
    expect(stored.status).toBe(200);
    expect(stored.headers.get("Access-Control-Allow-Origin")).toBe("*");

    const address = url.split("?")[0];
    const response = await get(address);
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("image/png");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(Buffer.from(await response.arrayBuffer())).toEqual(PNG);

    const unchanged = await get(address, { "If-None-Match": response.headers.get("ETag")! });
    expect(unchanged.status).toBe(304);
    const head = await HEAD(new Request(address, { method: "HEAD" }));
    expect(head.headers.get("Content-Length")).toBe(String(PNG.length));
    expect((await head.arrayBuffer()).byteLength).toBe(0);
  });

  it("accepts photos over the 10 MB that requests under /api are limited to", async () => {
    const large = Buffer.concat([PNG, Buffer.alloc(12 * 1024 * 1024, 1)]);
    const url = await signed("t/large.png");
    expect((await put(url, large)).status).toBe(200);
    const onDisk = await readFile(path.join(directory, "product-media", "t", "large.png"));
    expect(onDisk.equals(large)).toBe(true);
  });

  it("never replaces a photo", async () => {
    const url = await signed("t/a.png");
    expect((await put(url, PNG)).status).toBe(200);
    expect((await put(url, JPEG)).status).toBe(409);
    expect((await readPhoto("product-media", "t/a.png"))?.contentType).toBe("image/png");
  });

  it("refuses an unsigned, changed or expired address", async () => {
    const url = await signed("t/a.png");
    expect((await put(url.split("?")[0], PNG)).status).toBe(403);
    expect((await put(url.replace("/t/a.png", "/t/b.png"), PNG)).status).toBe(403);
    expect((await put(url.replace("signature=", "signature=x"), PNG)).status).toBe(403);
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 3 * HOUR);
    expect((await put(url, PNG)).status).toBe(403);
    expect(await readdir(directory)).toEqual([]);
  });

  it("refuses what is not an image, and what is too large", async () => {
    expect((await put(await signed("t/a.png"), "<script>alert(1)</script>")).status).toBe(415);
    const declared = await put(await signed("t/b.png"), PNG, {
      "Content-Length": String(MAXIMUM_PHOTO_BYTES + 1),
    });
    expect(declared.status).toBe(413);
    // The declared size is not trusted: an endless body stops at the limit.
    let sent = 0;
    const endless = new ReadableStream({
      pull(controller) {
        sent += 1;
        controller.enqueue(new Uint8Array(1024 * 1024));
      },
    });
    expect((await put(await signed("t/c.png"), endless)).status).toBe(413);
    expect(sent).toBeLessThan(60);
    expect(await readdir(directory)).toEqual([]);
  });

  it("answers 404 for a missing or misshapen address", async () => {
    for (const location of [
      "product-media/none.png",
      "product-media/%2e%2e%2fsecret",
      "product-media/%E0%A4%A",
      "other/a.png",
      "product-media",
    ])
      expect((await get(`https://api.shop.test/media/${location}`)).status, location).toBe(404);
  });

  it("lets a browser on another address upload", () => {
    const response = OPTIONS();
    expect(response.status).toBe(204);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(response.headers.get("Access-Control-Allow-Methods")).toContain("PUT");
    expect(response.headers.get("Access-Control-Allow-Headers")).toBe("*");
  });
});
