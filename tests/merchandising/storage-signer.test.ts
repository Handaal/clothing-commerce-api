import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createSupabaseMediaUploadSigner } from "../../src/merchandising/storage-signer";

function storage(initial: string[]) {
  const buckets = new Set(initial);
  const created: unknown[] = [];
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input)).pathname.replace("/storage/v1", "");
    if (path === "/bucket" && init?.method === "POST") {
      const body = JSON.parse(String(init.body)) as { name: string };
      created.push(body);
      buckets.add(body.name);
      return json(200, { name: body.name });
    }
    if (path === "/bucket") {
      return json(
        200,
        [...buckets].map((name) => ({ id: name, name })),
      );
    }
    if (path.startsWith("/object/upload/sign/")) {
      return buckets.has(path.split("/")[4])
        ? json(200, { url: `${path}?token=t` })
        : json(400, { message: "The related resource does not exist" });
    }
    return json(500, { message: "unexpected" });
  });
  const signer = createSupabaseMediaUploadSigner({
    url: "https://storage.test",
    serviceRoleKey: "test-key",
    fetch: fetch as typeof globalThis.fetch,
  });
  return { signer, created, fetch };
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("media upload signer", () => {
  it("creates a missing public image bucket once and signs the same request", async () => {
    const { signer, created } = storage([]);
    const first = await signer.sign("product-media", "t/a.png", "image/png");
    expect(first?.url).toContain("product-media/t/a.png");
    expect(await signer.sign("product-media", "t/b.png", "image/png")).not.toBeNull();
    expect(created).toEqual([
      expect.objectContaining({
        name: "product-media",
        public: true,
        allowed_mime_types: ["image/jpeg", "image/png", "image/webp", "image/avif"],
      }),
    ]);
  });

  it("never recreates or changes an existing bucket", async () => {
    const { signer, created } = storage(["product-media"]);
    expect(await signer.sign("product-media", "t/a.png", "image/png")).not.toBeNull();
    expect(created).toEqual([]);
  });

  it("returns null when storage is unreachable", async () => {
    const { signer, fetch } = storage([]);
    fetch.mockRejectedValue(new Error("offline"));
    expect(await signer.sign("product-media", "t/a.png", "image/png")).toBeNull();
  });
});
