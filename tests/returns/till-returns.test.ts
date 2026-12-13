import { describe, expect, it, vi } from "vitest";
import { AuthorizationService } from "../../src/authorization";
import type { PosApprovalService } from "../../src/pos/approvals";
import type { ReturnsRepository } from "../../src/returns/repository";
import { ReturnsService } from "../../src/returns/service";
import { StubResourceRepository, contextWith, grant, ids } from "../inventory/fakes";

/** Who may take goods back at a till (SDK 0.79): a cashier may start it, a manager approves it. */
const branchId = "30000000-0000-4000-8000-000000000001";
const brandId = "31000000-0000-4000-8000-000000000001";
const registerId = "40000000-0000-4000-8000-000000000001";
const orderId = "50000000-0000-4000-8000-000000000001";
const returnId = "51000000-0000-4000-8000-000000000001";
const lineId = "52000000-0000-4000-8000-000000000001";
const approvalId = "a0000000-0000-4000-8000-000000000001";

const cashier = contextWith([
  grant(["orders.create", "orders.read"], [{ kind: "branch", id: branchId }]),
]);
const manager = contextWith([
  grant(
    ["orders.create", "returns.read", "returns.create", "payments.refund", "inventory.receive"],
    [
      { kind: "branch", id: branchId },
      { kind: "inventory_location", id: ids.locationActive },
      { kind: "inventory_location", id: ids.locationDestination },
    ],
  ),
]);

function setup(channel: "pos" | "online" = "pos", madeBy: string = ids.membership) {
  const repository = {
    orderRouting: vi.fn(async () => ({
      channel,
      brand_id: brandId,
      branch_id: channel === "pos" ? branchId : null,
    })),
    returnOrderId: vi.fn(async () => orderId),
    eligibility: vi.fn(async () => ({ eligible: true })),
    create: vi.fn(async () => ({ id: returnId })),
    detail: vi.fn(async () => ({ id: returnId, actorMembershipId: madeBy })),
    settle: vi.fn(async () => ({ id: returnId })),
  };
  const approvals = {
    ensureRefundAllowed: vi.fn(async () => undefined),
    registerLocation: vi.fn(async () => ids.locationActive),
  };
  const service = new ReturnsService(
    new AuthorizationService(
      new StubResourceRepository(
        new Map([
          [`branch:${branchId}`, [ids.tenant]],
          [`brand:${brandId}`, [ids.tenant]],
          [`inventory_location:${ids.locationActive}`, [ids.tenant]],
          [`inventory_location:${ids.locationDestination}`, [ids.tenant]],
        ]),
      ),
    ),
    repository as unknown as ReturnsRepository,
    approvals as unknown as PosApprovalService,
  );
  return { service, repository, approvals };
}

const intent = (inventoryLocationId: string | null = ids.locationActive) => ({
  lines: [
    {
      orderLineId: lineId,
      quantity: 1,
      reason: "Too small",
      disposition: inventoryLocationId ? ("restock" as const) : ("non_restock" as const),
    },
  ],
  inventoryLocationId,
  registerId,
  approvalId,
});

describe("returns at the till", () => {
  it("lets a cashier start a return, always with a manager's approval", async () => {
    const { service, repository, approvals } = setup();
    expect(await service.eligibility(cashier, orderId)).toMatchObject({ approvalRequired: true });
    await service.create(cashier, orderId, "key-1", intent(), "pos");
    expect(approvals.ensureRefundAllowed).toHaveBeenCalledWith(
      expect.anything(),
      branchId,
      approvalId,
      "key-1",
      true,
    );
    expect(repository.create).toHaveBeenCalledOnce();
  });

  it("does not force an approval on someone who may return", async () => {
    const { service, approvals } = setup();
    expect(await service.eligibility(manager, orderId)).toMatchObject({ approvalRequired: false });
    await service.create(manager, orderId, "key-2", intent(), "pos");
    expect(approvals.ensureRefundAllowed).toHaveBeenCalledWith(
      expect.anything(),
      branchId,
      approvalId,
      "key-2",
      false,
    );
  });

  it("refuses a cashier away from a till, on a website order, or restocking elsewhere", async () => {
    const { service, repository } = setup();
    const denied = { code: "PERMISSION_DENIED" };
    const { registerId: _till, ...withoutTill } = intent();
    void _till;
    await expect(
      service.create(cashier, orderId, "key-3", withoutTill, "management"),
    ).rejects.toMatchObject(denied);
    await expect(
      service.create(cashier, orderId, "key-4", intent(ids.locationDestination), "pos"),
    ).rejects.toMatchObject(denied);
    expect(repository.create).not.toHaveBeenCalled();
    const online = setup("online");
    await expect(
      online.service.create(cashier, orderId, "key-5", intent(), "pos"),
    ).rejects.toMatchObject(denied);
    await expect(online.service.eligibility(cashier, orderId)).rejects.toMatchObject(denied);
  });

  it("lets a cashier hand back the money of their own return only", async () => {
    const own = setup();
    await own.service.settle(cashier, returnId, "s-1", { settlementReference: "Cash" });
    expect(own.repository.settle).toHaveBeenCalledOnce();
    const other = setup("pos", "80000000-0000-4000-8000-000000000009");
    await expect(
      other.service.settle(cashier, returnId, "s-2", { settlementReference: "Cash" }),
    ).rejects.toMatchObject({ code: "PERMISSION_DENIED" });
    expect(other.repository.settle).not.toHaveBeenCalled();
  });
});
