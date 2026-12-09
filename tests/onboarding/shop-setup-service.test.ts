import { describe, it, expect, vi } from "vitest";
import type { AuthorizationContext, AuthorizationService } from "../../src/authorization";
import { AuthorizationError } from "../../src/authorization/errors";
import { ShopSetupService } from "../../src/onboarding/shop-setup-service";
import { SaveShopSetupStepRequestSchema } from "../../src/contracts/management/shop-setup";
function setup() {
  const proof = {} as never;
  const auth = { authorize: vi.fn(async () => proof) };
  const repo = { getShopSetup: vi.fn(), saveShopSetupStep: vi.fn(), completeShopSetup: vi.fn() };
  return {
    auth,
    repo,
    service: new ShopSetupService(auth as unknown as AuthorizationService, repo),
  };
}
describe("guided setup authorization", () => {
  it("requires all independent tenant-wide data grants before any write", async () => {
    const { auth, repo, service } = setup();
    auth.authorize.mockRejectedValueOnce(new AuthorizationError("PERMISSION_DENIED"));
    await expect(
      service.save({} as AuthorizationContext, "key", {
        step: "team",
        expectedVersion: 0,
      }),
    ).rejects.toMatchObject({ code: "PERMISSION_DENIED" });
    expect(repo.saveShopSetupStep).not.toHaveBeenCalled();
  });
  it("does not treat staff or inventory permissions as implied by settings.manage", async () => {
    const { auth, service } = setup();
    await service.get({} as AuthorizationContext);
    expect(
      auth.authorize.mock.calls.map(
        (c) => (c as unknown as [unknown, { permissionKey: string }])[1].permissionKey,
      ),
    ).toEqual([
      "settings.read",
      "staff.read",
      "staff.manage",
      "catalog.read",
      "inventory.read",
      "settings.manage",
    ]);
  });
  it("rejects client-selected actors, tenants, invalid steps and absent revisions", () => {
    const valid = { step: "team", expectedVersion: 0 };
    expect(SaveShopSetupStepRequestSchema.safeParse(valid).success).toBe(true);
    for (const extra of [{ tenantId: "forged" }, { actor: "forged" }, { permissions: ["*"] }])
      expect(SaveShopSetupStepRequestSchema.safeParse({ ...valid, ...extra }).success).toBe(false);
    expect(SaveShopSetupStepRequestSchema.safeParse({ step: "team" }).success).toBe(false);
    expect(
      SaveShopSetupStepRequestSchema.safeParse({
        step: "tills",
        tills: [{ name: "Till 1" }],
        expectedVersion: 0,
        receiptFooter: "",
        returnsEnabled: true,
        returnWindowDays: -1,
        manualRefundsEnabled: false,
        lowStockThreshold: 5,
      }).success,
    ).toBe(false);
  });
});
