import { describe, expect, it, vi } from "vitest";
import { createCommerceClient, ApiContractError } from "./index";
const input = {
  businessName: "New shop",
  ownerName: "Owner",
  currency: "EGP",
  timezone: "Africa/Cairo",
  locale: "en",
  countryCode: "EG",
  activationKey: "good-activation-key.signature",
  username: "owner",
  password: "long enough secret",
  pin: "2468",
} as const;
describe("business setup client", () => {
  it("sends the setup command and idempotency key without tenant/identity claims", async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            tenantId: "11111111-1111-4111-8111-111111111111",
            tenantName: "New shop",
          }),
        ),
    );
    const client = createCommerceClient({
      baseUrl: "http://localhost",
      client: { type: "admin-mobile", version: "1.0.0" },
      fetch: fetcher,
    });
    await client.createBusiness({ ...input, idempotencyKey: "same-key" });
    const [url, options] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://localhost/api/v1/setup");
    expect(options.headers).toMatchObject({
      "Idempotency-Key": "same-key",
    });
    expect(options.headers).not.toHaveProperty("X-Tenant-Id");
    expect(JSON.parse(options.body as string)).toEqual(input);
  });
  it("validates the phase response", async () => {
    const client = createCommerceClient({
      baseUrl: "http://localhost",
      client: { type: "admin-mobile", version: "1.0.0" },
      fetch: async () => new Response(JSON.stringify({ phase: "maybe" })),
    });
    await expect(client.getInstallationSetup()).rejects.toBeInstanceOf(ApiContractError);
  });
});
