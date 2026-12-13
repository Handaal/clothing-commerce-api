import { describe, expect, it } from "vitest";
import { AuthorizationService } from "../../src/authorization";
import {
  PosApprovalError,
  PosApprovalService,
  type ApprovalSettings,
  type PinCheck,
  type PosApprovalRepository,
} from "../../src/pos/approvals";
import {
  deriveOverrideServerVerifier,
  verifyOverrideServerPassword,
  type OverrideVerifierParams,
} from "../../src/pos/override-password-crypto";
import type { PosRegisterContext } from "../../src/pos/model";
import { StubResourceRepository, contextWith, grant, ids } from "../inventory/fakes";

const branchId = "30000000-0000-4000-8000-000000000001";
const registerId = "40000000-0000-4000-8000-000000000001";
const managerId = "80000000-0000-4000-8000-000000000002";
// Cheap scrypt for tests.
const params: OverrideVerifierParams = { n: 1024, r: 8, p: 1, keyLength: 32, saltLength: 16 };

const register = { registerId, branchId } as PosRegisterContext;

class FakeRepo implements PosApprovalRepository {
  settingsValue: ApprovalSettings = {
    cashierDiscountLimitPercent: 10,
    requireRefundApproval: true,
  };
  recorded: { granted: boolean; approver: string | null }[] = [];
  used: { id: string; kind: string; key: string }[] = [];
  isLocked = false;
  owner = false;
  async isOwner() {
    return this.owner;
  }
  async roster() {
    return [
      {
        membershipId: managerId,
        username: "Manager",
        displayName: "Mona",
        permissions: ["promotions.manage" as const],
        verifierVersion: 1,
        verifier: deriveOverrideServerVerifier("open-sesame", params),
      },
    ];
  }
  approversValue = [
    {
      membershipId: managerId,
      username: "manager",
      displayName: "Mona",
      permissions: ["promotions.manage"],
      hasPin: true,
      hasPassword: true,
    },
  ];
  async approvers() {
    return this.approversValue;
  }
  async locked() {
    return this.isLocked;
  }
  async record(input: { granted: boolean; approver: string | null }) {
    this.recorded.push({ granted: input.granted, approver: input.approver });
    return {
      id: "a0000000-0000-4000-8000-000000000001",
      expiresAt: "2026-12-09T10:10:00.000Z",
      approverName: input.granted ? "Mona" : null,
    };
  }
  async use(_tenant: string, id: string, kind: "discount" | "refund", key: string) {
    this.used.push({ id, kind, key });
    return managerId;
  }
  async settings() {
    return this.settingsValue;
  }
}

function setup(checkPin: PinCheck | null = null) {
  const repo = new FakeRepo();
  const service = new PosApprovalService(
    new AuthorizationService(
      new StubResourceRepository(new Map([[`branch:${branchId}`, [ids.tenant]]])),
    ),
    { getRegisterContext: async (_t: string, id: string) => (id === registerId ? register : null) },
    repo,
    checkPin,
  );
  return { repo, service };
}

const cashier = contextWith([grant(["orders.create"], [{ kind: "branch", id: branchId }])]);
const manager = contextWith([
  grant(["orders.create", "promotions.manage"], [{ kind: "branch", id: branchId }]),
]);

describe("manager approvals", () => {
  it("checks a typed password against the stored verifier", () => {
    const stored = deriveOverrideServerVerifier("open-sesame", params);
    expect(verifyOverrideServerPassword("open-sesame", stored)).toBe(true);
    expect(verifyOverrideServerPassword("wrong", stored)).toBe(false);
    expect(verifyOverrideServerPassword("open-sesame", { ...stored, hashBase64: "AA==" })).toBe(
      false,
    );
  });

  it("grants with the right username (any case) and password, and records it", async () => {
    const { repo, service } = setup();
    const result = await service.request(cashier, {
      registerId,
      kind: "discount",
      username: "manager",
      password: "open-sesame",
    });
    expect(result.approverName).toBe("Mona");
    expect(repo.recorded).toEqual([{ granted: true, approver: managerId }]);
  });

  it("refuses a wrong password, a missing permission, and a locked till", async () => {
    const { repo, service } = setup();
    const body = { registerId, kind: "discount" as const, username: "Manager", password: "nope" };
    await expect(service.request(cashier, body)).rejects.toMatchObject({
      code: "APPROVAL_REFUSED",
    });
    // The roster entry has no payments.refund, so it cannot approve a return.
    await expect(
      service.request(cashier, { ...body, kind: "refund", password: "open-sesame" }),
    ).rejects.toMatchObject({ code: "APPROVAL_REFUSED" });
    expect(repo.recorded.every((r) => !r.granted)).toBe(true);
    repo.isLocked = true;
    await expect(
      service.request(cashier, { ...body, password: "open-sesame" }),
    ).rejects.toBeInstanceOf(PosApprovalError);
  });

  it("a manager cannot approve their own request", async () => {
    const { service } = setup();
    const self = contextWith([grant(["orders.create"], [{ kind: "branch", id: branchId }])], {
      membershipId: managerId,
    });
    await expect(
      service.request(self, {
        registerId,
        kind: "discount",
        username: "Manager",
        password: "open-sesame",
      }),
    ).rejects.toMatchObject({ code: "APPROVAL_REFUSED" });
  });

  it("asks for approval over the discount limit from everyone but the owner", async () => {
    const { repo, service } = setup();
    await service.ensureDiscountAllowed(cashier, 1000, undefined, "k1"); // 10% = at the limit
    await expect(
      service.ensureDiscountAllowed(cashier, 1500, undefined, "k2"),
    ).rejects.toMatchObject({ code: "APPROVAL_REQUIRED" });
    await service.ensureDiscountAllowed(
      cashier,
      1500,
      "a0000000-0000-4000-8000-000000000001",
      "k3",
    );
    expect(repo.used).toEqual([
      { id: "a0000000-0000-4000-8000-000000000001", kind: "discount", key: "k3" },
    ]);
    // A manager is limited too, even with promotions.manage.
    await expect(
      service.ensureDiscountAllowed(manager, 5000, undefined, "k4"),
    ).rejects.toMatchObject({ code: "APPROVAL_REQUIRED" });
    expect(await service.discountLimitPercent(manager)).toBe(10);
    // Only the owner has no limit.
    repo.owner = true;
    await service.ensureDiscountAllowed(manager, 5000, undefined, "k5");
    expect(await service.discountLimitPercent(manager)).toBe(100);
  });

  it("asks for refund approval only when the business requires it", async () => {
    const { repo, service } = setup();
    await expect(
      service.ensureRefundAllowed(cashier, branchId, undefined, "r1"),
    ).rejects.toMatchObject({
      code: "APPROVAL_REQUIRED",
    });
    repo.settingsValue = { ...repo.settingsValue, requireRefundApproval: false };
    await service.ensureRefundAllowed(cashier, branchId, undefined, "r2");
    // Someone without the returns permission needs it whatever the setting (SDK 0.79).
    await expect(
      service.ensureRefundAllowed(cashier, branchId, undefined, "r3", true),
    ).rejects.toMatchObject({ code: "APPROVAL_REQUIRED" });
  });

  it("accepts the manager's till PIN, and never the cashier's own (SDK 0.79)", async () => {
    const { repo, service } = setup(async (username, pin) =>
      username === "manager" && pin === "4321" ? { membershipId: managerId } : null,
    );
    const body = { registerId, kind: "discount" as const, username: "Manager" };
    await expect(service.request(cashier, { ...body, pin: "4321" })).resolves.toMatchObject({
      approverName: "Mona",
    });
    await expect(service.request(cashier, { ...body, pin: "9999" })).rejects.toMatchObject({
      code: "APPROVAL_REFUSED",
    });
    const self = contextWith([grant(["orders.create"], [{ kind: "branch", id: branchId }])], {
      membershipId: managerId,
    });
    await expect(service.request(self, { ...body, pin: "4321" })).rejects.toMatchObject({
      code: "APPROVAL_REFUSED",
    });
    // Mona may not approve returns.
    await expect(
      service.request(cashier, { ...body, kind: "refund", pin: "4321" }),
    ).rejects.toMatchObject({ code: "APPROVAL_REFUSED" });
    await expect(service.request(cashier, body)).rejects.toMatchObject({
      code: "INVALID_APPROVAL",
    });
    expect(repo.recorded.map((entry) => entry.granted)).toEqual([true, false, false, false]);
  });

  it("lists who may approve, without the person asking", async () => {
    const { service } = setup();
    await expect(service.approvers(cashier, registerId)).resolves.toEqual({
      items: [
        {
          username: "manager",
          displayName: "Mona",
          kinds: ["discount"],
          hasPin: true,
          hasPassword: true,
        },
      ],
    });
    const self = contextWith([grant(["orders.create"], [{ kind: "branch", id: branchId }])], {
      membershipId: managerId,
    });
    expect((await service.approvers(self, registerId)).items).toEqual([]);
  });
});
