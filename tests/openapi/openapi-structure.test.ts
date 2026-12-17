import { describe, expect, it } from "vitest";

import { generateOpenApiDocument } from "../../src/openapi/document";

const document = generateOpenApiDocument();
const paths = document.paths as Record<string, Record<string, unknown>>;

function operationOf(pathKey: string): { parameters?: unknown[]; security?: unknown[] } {
  const item = paths[pathKey] as {
    get?: { parameters?: unknown[]; security?: unknown[] };
    post?: { parameters?: unknown[]; security?: unknown[] };
    patch?: { parameters?: unknown[]; security?: unknown[] };
    put?: { parameters?: unknown[]; security?: unknown[] };
    delete?: { parameters?: unknown[]; security?: unknown[] };
  };
  return item.get ?? item.post ?? item.patch ?? item.put ?? item.delete ?? {};
}

function parametersOf(pathKey: string): Array<{ $ref?: string; name?: string; in?: string }> {
  return (operationOf(pathKey).parameters ?? []) as Array<{
    $ref?: string;
    name?: string;
    in?: string;
  }>;
}

function hasTenantHeader(pathKey: string): boolean {
  return parametersOf(pathKey).some(
    (parameter) => parameter.$ref === "#/components/parameters/TenantIdHeader",
  );
}

function hasIdempotencyHeader(pathKey: string): boolean {
  return parametersOf(pathKey).some(
    (parameter) => parameter.$ref === "#/components/parameters/IdempotencyKeyHeader",
  );
}

const inventoryWritePaths = [
  "/api/v1/inventory/receipts",
  "/api/v1/inventory/adjustments",
  "/api/v1/inventory/transfers",
  "/api/v1/inventory/channels/initialize",
  "/api/v1/inventory/channels/allocations",
];

describe("OpenAPI management surface", () => {
  it("exposes exactly the management read paths, the inventory write paths, and health", () => {
    expect(Object.keys(paths).sort()).toEqual(
      [
        "/api/v1/health",
        // SDK 0.79 shop operations.
        "/api/v1/reports/activity",
        "/api/v1/expenses",
        "/api/v1/expenses/{expenseId}",
        "/api/v1/orders/{orderId}/delivery-refused",
        "/api/v1/orders/{orderId}/shipment",
        "/api/v1/pos/approvers",
        "/api/v1/pos/staff-logins/{membershipId}/add",
        "/api/v1/inventory/receipts/bulk",
        "/api/v1/inventory/unstocked",
        "/api/v1/products/details",
        "/api/v1/storefront/orders/cancel",
        "/api/v1/setup",
        "/api/v1/license",
        "/api/v1/auth/login",
        "/api/v1/auth/logout",
        "/api/v1/auth/recover",
        "/api/v1/auth/recover-pin",
        "/api/v1/auth/rescue",
        "/api/v1/auth/rescue-code",
        "/api/v1/auth/reset-pin",
        "/api/v1/me/password",
        "/api/v1/me/recovery-code",
        "/api/v1/me/push-device",
        "/api/v1/staff/{membershipId}/password",
        "/api/v1/settings/setup",
        "/api/v1/settings/setup/steps",
        "/api/v1/settings/setup/complete",
        "/api/v1/suppliers",
        "/api/v1/suppliers/dues",
        "/api/v1/suppliers/purchases",
        "/api/v1/suppliers/purchases/{purchaseId}/items",
        "/api/v1/suppliers/reminders",
        "/api/v1/suppliers/reminders/{reminderId}",
        "/api/v1/suppliers/{supplierId}",
        "/api/v1/suppliers/{supplierId}/payments",
        "/api/v1/suppliers/{supplierId}/receipts",
        "/api/v1/staff",
        "/api/v1/staff/without-login",
        "/api/v1/staff/eligible-identities",
        "/api/v1/staff/assignable-roles",
        "/api/v1/staff/assignable-scopes",
        "/api/v1/staff/{membershipId}",
        "/api/v1/staff/{membershipId}/offline-pin",
        "/api/v1/staff/{membershipId}/override-password",
        "/api/v1/staff/{membershipId}/profile",
        "/api/v1/staff/{membershipId}/role-assignments",
        "/api/v1/staff/{membershipId}/role-assignments/{assignmentId}",
        "/api/v1/inventory",
        "/api/v1/inventory/receipts",
        "/api/v1/inventory/adjustments",
        "/api/v1/inventory/transfers",
        "/api/v1/inventory/channels",
        "/api/v1/inventory/channels/initialize",
        "/api/v1/inventory/channels/allocations",
        "/api/v1/me/context",
        "/api/v1/me/tenants",
        "/api/v1/orders",
        "/api/v1/orders/{orderId}",
        "/api/v1/orders/{orderId}/fulfillments",
        "/api/v1/orders/{orderId}/cancel",
        "/api/v1/orders/{orderId}/confirm",
        "/api/v1/orders/{orderId}/collect-payment",
        "/api/v1/orders/{orderId}/return-eligibility",
        "/api/v1/orders/{orderId}/returns",
        "/api/v1/returns/{returnId}",
        "/api/v1/returns/{returnId}/refund",
        "/api/v1/pos/context",
        "/api/v1/pos/availability",
        "/api/v1/pos/sync-conflicts",
        "/api/v1/pos/sales",
        "/api/v1/pos/devices",
        "/api/v1/pos/devices/{deviceId}/credentials",
        "/api/v1/pos/devices/{deviceId}/revoke",
        "/api/v1/pos/offline-attendance",
        "/api/v1/pos/offline-bootstrap",
        "/api/v1/pos/offline-customer-payments",
        "/api/v1/pos/offline-intents",
        "/api/v1/pos/offline-return-grants",
        "/api/v1/pos/offline-returns",
        "/api/v1/pos/offline-sales",
        "/api/v1/pos/offline-customers",
        "/api/v1/pos/offline-sale-holds",
        "/api/v1/pos/override-password",
        "/api/v1/pos/offline-pin-enrollments",
        "/api/v1/pos/offline-pin-enrollments/revoke",
        "/api/v1/products",
        "/api/v1/products/{productId}",
        "/api/v1/products/{productId}/status",
        "/api/v1/products/{productId}/publication",
        "/api/v1/products/{productId}/variants",
        "/api/v1/products/{productId}/media",
        "/api/v1/products/{productId}/media/upload-intent",
        "/api/v1/products/{productId}/media/{mediaId}",
        "/api/v1/variants/{variantId}/price",
        "/api/v1/variants/{variantId}/cost",
        "/api/v1/collections",
        "/api/v1/collections/{collectionId}",
        "/api/v1/collections/{collectionId}/status",
        "/api/v1/collections/{collectionId}/products",
        "/api/v1/categories",
        "/api/v1/categories/{categoryId}",
        "/api/v1/categories/{categoryId}/status",
        "/api/v1/categories/{categoryId}/size-guide",
        "/api/v1/products/{productId}/categories",
        "/api/v1/vendors",
        "/api/v1/vendors/{vendorId}",
        "/api/v1/vendors/{vendorId}/status",
        "/api/v1/products/{productId}/vendor",
        "/api/v1/products/{productId}/variants/{variantId}/options",
        "/api/v1/products/{productId}/option-values",
        "/api/v1/storefront/checkout",
        "/api/v1/storefront/quote",
        "/api/v1/storefront/products",
        "/api/v1/storefront/products/{slug}",
        "/api/v1/storefront/categories",
        "/api/v1/storefront/vendors",
        "/api/v1/storefront/best-sellers",
        "/api/v1/storefront/subscribe",
        "/api/v1/subscribers",
        "/api/v1/subscribers/{subscriberId}",
        "/api/v1/storefront/orders/track",
        "/api/v1/storefront/return-requests",
        "/api/v1/storefront/returns-policy",
        "/api/v1/storefront/site",
        "/api/v1/return-requests",
        "/api/v1/return-requests/{requestId}/status",
        "/api/v1/storefront/delivery",
        "/api/v1/storefront/collections",
        "/api/v1/storefront/collections/{slug}",
        "/api/v1/storefront/content",
        "/api/v1/storefront-content",
        "/api/v1/storefront-content/hero-image-intent",
        "/api/v1/storefront-site-text",
        "/api/v1/catalog-images/upload-intent",
        "/api/v1/collections/{collectionId}/image",
        "/api/v1/categories/{categoryId}/image",
        "/api/v1/products/{productId}/media/order",
        "/api/v1/storefront/site-text",
        "/api/v1/storefront-translations",
        "/api/v1/storefront-translations/{entityType}/{entityId}",
        "/api/v1/storefront/translations",
        "/api/v1/sales",
        "/api/v1/sales/{saleId}",
        "/api/v1/sales/{saleId}/status",
        "/api/v1/pos/quote",
        "/api/v1/promotions",
        "/api/v1/promotions/{promotionId}",
        "/api/v1/promotions/{promotionId}/status",
        "/api/v1/promotions/{promotionId}/codes",
        "/api/v1/promotions/codes/{codeId}/status",
        "/api/v1/promotions/{promotionId}/channel-policies",
        "/api/v1/promotions/{promotionId}/channel-policies/{channel}",
        "/api/v1/promotions/codes/{codeId}/channel-limits/{channel}",
        "/api/v1/promotions/offline-exceptions",
        "/api/v1/reports/summary",
        "/api/v1/reports/sales",
        "/api/v1/reports/products",
        "/api/v1/reports/product-lifecycle",
        "/api/v1/reports/product-lifecycle/{productId}",
        "/api/v1/reports/inventory",
        "/api/v1/reports/returns",
        "/api/v1/reports/promotions",
        "/api/v1/reports/suppliers",
        "/api/v1/reports/profitability",
        "/api/v1/reports/daily-sales",
        "/api/v1/reports/cash-shifts",
        "/api/v1/pos/cash-shifts/advance-staff",
        "/api/v1/pos/cash-shifts/current",
        "/api/v1/pos/cash-shifts/{shiftId}/open",
        "/api/v1/pos/cash-shifts/{shiftId}/close",
        "/api/v1/pos/cash-shifts/{shiftId}/movements/{movementId}",
        "/api/v1/pos/approvals",
        "/api/v1/attendance/clock-out-all",
        "/api/v1/settings/backups",
        "/api/v1/settings/backups/file",
        "/api/v1/settings/backups/photos",
        "/api/v1/reports/export",
        "/api/v1/reports/insights",
        "/api/v1/attendance/payroll-cycle",
        "/api/v1/attendance/payroll-cycle/due",
        "/api/v1/attendance/payroll-cycle/pay",
        "/api/v1/settings/business",
        "/api/v1/settings/brands",
        "/api/v1/settings/brands/{brandId}",
        "/api/v1/settings/branches",
        "/api/v1/settings/branches/{branchId}",
        "/api/v1/settings/branches/{branchId}/brands",
        "/api/v1/settings/warehouses",
        "/api/v1/settings/warehouses/{warehouseId}",
        "/api/v1/settings/inventory-locations",
        "/api/v1/settings/inventory-locations/{locationId}",
        "/api/v1/settings/registers",
        "/api/v1/settings/registers/{registerId}",
        "/api/v1/settings/storefront",
        "/api/v1/settings/storefront/{brandId}",
        "/api/v1/settings/storefront/{brandId}/delivery",
        "/api/v1/settings/returns",
        "/api/v1/settings/devices",
        "/api/v1/settings/devices/{deviceId}",
        "/api/v1/settings/devices/{deviceId}/revoke",
        "/api/v1/settings/devices/{deviceId}/assignment",
      ].sort(),
    );
  });

  it("exposes the public storefront reads without a session or tenant header", () => {
    for (const publicPath of [
      "/api/v1/storefront/products",
      "/api/v1/storefront/products/{slug}",
    ]) {
      expect(operationOf(publicPath).security).toBeUndefined();
      expect(hasTenantHeader(publicPath)).toBe(false);
      expect(hasIdempotencyHeader(publicPath)).toBe(false);
    }
  });

  it("publishes a strict public checkout command with idempotency and no workforce headers", () => {
    const route = "/api/v1/storefront/checkout";
    expect(operationOf(route).security).toEqual([]);
    expect(hasTenantHeader(route)).toBe(false);
    expect(hasIdempotencyHeader(route)).toBe(true);
  });

  it("requires idempotency on catalog writes but not on the media upload intent", () => {
    // Note: /api/v1/products resolves to its GET here (list); its POST idempotency is covered by the
    // committed OpenAPI drift snapshot.
    for (const writePath of [
      "/api/v1/products/{productId}/status",
      "/api/v1/products/{productId}/publication",
      "/api/v1/products/{productId}/variants",
      // /media now resolves to its GET (photo list, SDK 0.53); the photo-order write is checked instead.
      "/api/v1/products/{productId}/media/order",
      "/api/v1/variants/{variantId}/price",
    ]) {
      expect(hasIdempotencyHeader(writePath)).toBe(true);
      expect(hasTenantHeader(writePath)).toBe(true);
    }
    expect(hasIdempotencyHeader("/api/v1/products/{productId}/media/upload-intent")).toBe(false);
    expect(hasTenantHeader("/api/v1/products/{productId}/media/upload-intent")).toBe(true);
  });

  it("exposes the staff assignment catalogs as tenant-scoped, paginated, read-only GETs", () => {
    for (const catalogPath of [
      "/api/v1/staff/assignable-roles",
      "/api/v1/staff/assignable-scopes",
    ]) {
      // Selection only: authoring roles, scopes and scope targets stays deferred, so there is no write
      // verb and therefore no idempotency key.
      expect(Object.keys(paths[catalogPath])).toEqual(["get"]);
      expect(hasIdempotencyHeader(catalogPath)).toBe(false);
      expect(hasTenantHeader(catalogPath)).toBe(true);
      expect(parametersOf(catalogPath).map((parameter) => parameter.name)).toEqual([
        undefined,
        "limit",
        "cursor",
      ]);
    }
  });

  it("exposes the inventory writes as POST operations with typed request bodies", () => {
    for (const writePath of inventoryWritePaths) {
      const post = (paths[writePath] as { post?: { requestBody?: unknown } }).post;
      expect(post).toBeDefined();
      expect(post?.requestBody).toBeDefined();
    }
    // Opening-stock and issue are deliberately NOT exposed in this phase.
    expect(paths["/api/v1/inventory/opening"]).toBeUndefined();
    expect(paths["/api/v1/inventory/issues"]).toBeUndefined();
  });

  it("requires the idempotency-key header on every inventory and POS sale write", () => {
    for (const writePath of inventoryWritePaths) {
      expect(hasIdempotencyHeader(writePath)).toBe(true);
      expect(hasTenantHeader(writePath)).toBe(true);
    }
    for (const readPath of ["/api/v1/inventory", "/api/v1/products", "/api/v1/orders"]) {
      expect(hasIdempotencyHeader(readPath)).toBe(false);
    }
    expect(hasIdempotencyHeader("/api/v1/pos/sales")).toBe(true);
    for (const path of [
      "/api/v1/pos/devices",
      "/api/v1/pos/devices/{deviceId}/credentials",
      "/api/v1/pos/devices/{deviceId}/revoke",
      "/api/v1/pos/offline-bootstrap",
      "/api/v1/pos/offline-sales",
      "/api/v1/pos/offline-customer-payments",
      "/api/v1/pos/offline-attendance",
      "/api/v1/pos/offline-intents",
      "/api/v1/pos/offline-return-grants",
      "/api/v1/pos/offline-returns",
    ])
      expect(hasIdempotencyHeader(path)).toBe(true);
  });

  it("declares one bearer security scheme for the platform's own accounts", () => {
    const scheme = (
      document.components.securitySchemes as {
        accountToken?: { type?: string; scheme?: string };
      }
    ).accountToken;
    expect(scheme?.type).toBe("http");
    expect(scheme?.scheme).toBe("bearer");
  });

  it("requires the tenant header on tenant-scoped routes only", () => {
    for (const tenantRoute of [
      "/api/v1/me/context",
      "/api/v1/products",
      "/api/v1/products/{productId}",
      "/api/v1/inventory",
      ...inventoryWritePaths,
      "/api/v1/orders",
      "/api/v1/orders/{orderId}",
      "/api/v1/orders/{orderId}/fulfillments",
      "/api/v1/orders/{orderId}/cancel",
      "/api/v1/orders/{orderId}/confirm",
      "/api/v1/orders/{orderId}/collect-payment",
      "/api/v1/pos/context",
      "/api/v1/pos/sales",
      "/api/v1/pos/devices",
      "/api/v1/pos/devices/{deviceId}/credentials",
      "/api/v1/pos/devices/{deviceId}/revoke",
      "/api/v1/pos/offline-bootstrap",
      "/api/v1/pos/offline-sales",
      "/api/v1/pos/offline-customer-payments",
      "/api/v1/pos/offline-attendance",
      "/api/v1/pos/offline-intents",
      "/api/v1/pos/offline-return-grants",
      "/api/v1/pos/offline-returns",
    ]) {
      expect(hasTenantHeader(tenantRoute)).toBe(true);
    }
    // Identity bootstrap and health must NOT carry the tenant header.
    expect(hasTenantHeader("/api/v1/me/tenants")).toBe(false);
    expect(parametersOf("/api/v1/health")).toEqual([]);
  });

  it("secures every management operation and leaves health public", () => {
    for (const managementRoute of [
      "/api/v1/me/tenants",
      "/api/v1/me/context",
      "/api/v1/products",
      "/api/v1/products/{productId}",
      "/api/v1/inventory",
      ...inventoryWritePaths,
      "/api/v1/orders",
      "/api/v1/orders/{orderId}",
      "/api/v1/orders/{orderId}/fulfillments",
      "/api/v1/orders/{orderId}/cancel",
      "/api/v1/orders/{orderId}/confirm",
      "/api/v1/orders/{orderId}/collect-payment",
      "/api/v1/pos/context",
      "/api/v1/pos/sales",
      "/api/v1/pos/devices",
      "/api/v1/pos/devices/{deviceId}/credentials",
      "/api/v1/pos/devices/{deviceId}/revoke",
      "/api/v1/pos/offline-bootstrap",
      "/api/v1/pos/offline-return-grants",
    ]) {
      expect(operationOf(managementRoute).security).toEqual([{ accountToken: [] }]);
    }
    expect(operationOf("/api/v1/pos/offline-sales").security).toEqual([]);
    expect(operationOf("/api/v1/pos/offline-customer-payments").security).toEqual([]);
    expect(operationOf("/api/v1/pos/offline-attendance").security).toEqual([]);
    expect(operationOf("/api/v1/pos/offline-returns").security).toEqual([]);
    expect(operationOf("/api/v1/pos/offline-intents").security).toEqual([]);
    expect(
      (paths["/api/v1/health"] as { get: { security?: unknown } }).get.security,
    ).toBeUndefined();
  });

  it("registers reusable error responses, pagination, and DTO schemas", () => {
    const responses = document.components.responses as Record<string, unknown>;
    for (const status of [400, 401, 403, 404, 409, 422, 500]) {
      expect(responses[`Error${status}`]).toBeDefined();
    }
    const schemas = document.components.schemas as Record<string, unknown>;
    for (const name of [
      "ApiError",
      "PageInfo",
      "MeTenants",
      "MeContextResponse",
      "ProductListResponse",
      "ProductDetailResponse",
      "InventoryListResponse",
      "ReceiveInventoryRequest",
      "ReceiveInventoryResponse",
      "AdjustInventoryRequest",
      "AdjustInventoryResponse",
      "TransferInventoryRequest",
      "TransferInventoryResponse",
      "OrderListResponse",
      "OrderDetailResponse",
      "PosContextResponse",
      "CreatePosSaleRequest",
      "CreatePosSaleResponse",
      "EnrollPosDeviceRequest",
      "PosDeviceResponse",
      "OfflineBootstrapRequest",
      "OfflineBootstrapResponse",
      "IngestOfflineSaleRequest",
      "IngestOfflineSaleResponse",
    ]) {
      expect(schemas[name]).toBeDefined();
    }
  });

  it("publishes additive independent Promotion capability guidance on /me/context", () => {
    const contextSchema = (document.components.schemas as Record<string, unknown>)[
      "MeContextResponse"
    ] as {
      properties: {
        access: {
          properties: Record<string, { required?: string[] }>;
          required: string[];
        };
      };
    };
    const access = contextSchema.properties.access;

    expect(access.properties.promotions?.required).toEqual(["canRead", "canManage"]);
    expect(access.required).not.toContain("promotions");
    expect(access.properties.catalog).toBeDefined();
    expect(access.properties.inventory).toBeDefined();
    expect(access.properties.orders).toBeDefined();
    expect(access.properties.suppliers).toBeDefined();
    expect(access.properties.staff).toBeDefined();
  });

  it("publishes the bounded CSV export as a tenant-scoped text/csv GET with the row/date bounds", () => {
    const route = "/api/v1/reports/export";
    expect(operationOf(route).security).toEqual([{ accountToken: [] }]);
    expect(hasTenantHeader(route)).toBe(true);
    expect(hasIdempotencyHeader(route)).toBe(false);

    const get = (
      paths[route] as { get: { parameters: unknown[]; responses: Record<string, unknown> } }
    ).get;
    const dataset = (
      get.parameters as Array<{ name?: string; required?: boolean; schema?: { enum?: string[] } }>
    ).find((parameter) => parameter.name === "dataset");
    expect(dataset?.required).toBe(true);
    expect(dataset?.schema?.enum).toEqual([
      "sales-products",
      "inventory-movements",
      "returns",
      "supplier-receipts",
    ]);

    const ok = get.responses["200"] as { content: Record<string, unknown> };
    expect(Object.keys(ok.content)).toEqual(["text/csv"]);
    // The row bound surfaces as an explicit 413, never a silent truncation.
    expect(get.responses["413"]).toEqual({ $ref: "#/components/responses/Error413" });
  });

  it("keeps the health operation unchanged (no security, no tenant header)", () => {
    expect(paths["/api/v1/health"]).toEqual({
      get: {
        operationId: "getHealth",
        responses: {
          "200": {
            description: "API is healthy",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/HealthResponse" },
              },
            },
          },
        },
      },
    });
  });
});
