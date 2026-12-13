import { describe, expect, it } from "vitest";
import { runTenantManagementBodyRoute } from "../../src/http/management-route";
import { ShopOperationError } from "../../src/shop-operations/errors";
import { z } from "zod";

describe("shop operation errors", () => {
  it("reach the person as their own message, never as an unexpected error", async () => {
    const response = await runTenantManagementBodyRoute({
      request: new Request("http://localhost/api/v1/orders/x/delivery-refused", {
        method: "POST",
        headers: { "content-type": "application/json", "x-tenant-id": crypto.randomUUID() },
        body: "{}",
      }),
      contextResolver: { resolve: async () => ({}) as never } as never,
      requestSchema: z.object({}),
      responseSchema: z.object({}),
      handler: async () => {
        throw new ShopOperationError("ORDER_NOT_SHIPPED");
      },
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: { code: "ORDER_NOT_SHIPPED", message: expect.stringContaining("shipped") },
    });
  });
});
