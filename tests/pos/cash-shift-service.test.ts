import { describe, expect, it } from "vitest";
import { AuthorizationService, assertAuthorizedOperationProof } from "../../src/authorization";
import type { AuthorizedOperationContext } from "../../src/authorization";
import { CashShiftError, cashShiftDatabaseError } from "../../src/cash-shifts/errors";
import type {
  CashShiftReportCommand,
  CashShiftRepository,
  CloseCashShiftCommand,
  OpenCashShiftCommand,
  RecordCashMovementCommand,
} from "../../src/cash-shifts/repository";
import { CashShiftService } from "../../src/cash-shifts/service";
import {
  CashShiftSchema,
  CloseCashShiftRequestSchema,
  OpenCashShiftRequestSchema,
  type CashShift,
} from "../../src/contracts/pos-cash-shifts";
import { CreateReturnRequestSchema, RecordCustomerPaymentRequestSchema } from "../../src/contracts";
import { CashShiftReportQuerySchema } from "../../src/reporting/request";
import type { PosRegisterContext } from "../../src/pos/model";
import { StubResourceRepository, contextWith, grant, ids } from "../inventory/fakes";

const branchId = "30000000-0000-4000-8000-000000000001";
const otherBranch = "30000000-0000-4000-8000-000000000002";
const registerId = "40000000-0000-4000-8000-000000000001";
const shiftId = "c0000000-0000-4000-8000-000000000001";
const operator = "80000000-0000-4000-8000-000000000009";

const register: PosRegisterContext = {
  registerId,
  registerName: "Till 1",
  registerStatus: "active",
  branchId,
  branchName: "Main",
  branchStatus: "active",
  inventoryLocationId: ids.locationActive,
  inventoryLocationName: "Shop floor",
  inventoryLocationStatus: "active",
  fulfillmentEnabled: true,
  sellingCurrency: "EGP",
  branch: {} as PosRegisterContext["branch"],
};

function shift(overrides: Partial<CashShift> = {}): CashShift {
  return CashShiftSchema.parse({
    id: shiftId,
    registerId,
    registerName: "Till 1",
    branchId,
    branchName: "Main",
    currency: "EGP",
    status: "open",
    openedAt: "2026-12-08T08:00:00.000Z",
    openedByMembershipId: ids.membership,
    openedByName: "Mona",
    openingCashMinor: 50_000,
    openingNote: null,
    closedAt: null,
    closedByMembershipId: null,
    closedByName: null,
    countedCashMinor: null,
    closingNote: null,
    cashSalesMinor: 0,
    cashSaleCount: 0,
    cashCustomerPaymentsMinor: 0,
    cashRefundsMinor: 0,
    expectedCashMinor: 50_000,
    differenceMinor: null,
    ...overrides,
  });
}

class FakeCashShiftRepository implements CashShiftRepository {
  readonly calls: { method: string; command: unknown; tenant: string }[] = [];
  private record(method: string, proof: AuthorizedOperationContext, command: unknown) {
    assertAuthorizedOperationProof(proof);
    this.calls.push({ method, command, tenant: proof.authorization.tenant.id });
  }
  async open(proof: AuthorizedOperationContext, command: OpenCashShiftCommand) {
    this.record("open", proof, command);
    return shift();
  }
  async close(proof: AuthorizedOperationContext, command: CloseCashShiftCommand) {
    this.record("close", proof, command);
    return shift({ status: "closed", countedCashMinor: command.countedCashMinor });
  }
  async current(proof: AuthorizedOperationContext, id: string) {
    this.record("current", proof, id);
    return this.openShift;
  }
  openShift: CashShift | null = null;
  async endedToday(proof: AuthorizedOperationContext, id: string) {
    this.record("endedToday", proof, id);
    return shift({ status: "closed", countedCashMinor: 50_000 });
  }
  async recordMovement(proof: AuthorizedOperationContext, command: RecordCashMovementCommand) {
    this.record("recordMovement", proof, command);
    return shift({ cashInMinor: command.kind === "in" ? command.amountMinor : 0 });
  }
  async advanceStaff(proof: AuthorizedOperationContext) {
    this.record("advanceStaff", proof, null);
    return { items: [{ membershipId: operator, displayName: "Mona" }] };
  }
  async report(proof: AuthorizedOperationContext, query: CashShiftReportCommand) {
    this.record("report", proof, query);
    return {
      period: {
        timezone: "Africa/Cairo",
        fromInclusive: "2026-11-30T22:00:00.000Z",
        toExclusive: "2026-12-08T22:00:00.000Z",
      },
      shifts: [],
    };
  }
}

function setup() {
  const repository = new FakeCashShiftRepository();
  const service = new CashShiftService(
    new AuthorizationService(
      new StubResourceRepository(
        new Map([
          [`branch:${branchId}`, [ids.tenant]],
          [`branch:${otherBranch}`, [ids.tenant]],
          [`inventory_location:${ids.locationActive}`, [ids.tenant]],
        ]),
      ),
    ),
    {
      getRegisterContext: async (_tenant: string, id: string) =>
        id === registerId ? register : null,
    },
    repository,
  );
  return { repository, service };
}

const sellPermissions = ["orders.create", "orders.fulfill", "orders.read", "payments.capture"];
const seller = contextWith([
  grant(sellPermissions, [{ kind: "branch", id: branchId }], {
    assignmentId: "b2000000-0000-4000-8000-000000000001",
  }),
  grant(["inventory.issue"], [{ kind: "inventory_location", id: ids.locationActive }], {
    assignmentId: "b2000000-0000-4000-8000-000000000002",
  }),
]);
const openBody = {
  registerId,
  openedAt: "2026-12-08T08:00:00.000Z",
  openingCashMinor: 50_000,
};

describe("cash drawer shift contracts", () => {
  it("accepts a counted opening and closing and rejects negative or missing counts", () => {
    expect(OpenCashShiftRequestSchema.safeParse(openBody).success).toBe(true);
    expect(
      OpenCashShiftRequestSchema.safeParse({ ...openBody, openingCashMinor: -1 }).success,
    ).toBe(false);
    expect(
      OpenCashShiftRequestSchema.safeParse({ registerId, openedAt: openBody.openedAt }).success,
    ).toBe(false);
    expect(
      CloseCashShiftRequestSchema.safeParse({
        registerId,
        closedAt: "2026-12-08T18:00:00.000Z",
        countedCashMinor: 0,
      }).success,
    ).toBe(true);
    expect(
      CloseCashShiftRequestSchema.safeParse({
        registerId,
        closedAt: "2026-12-08T18:00:00.000Z",
        countedCashMinor: 1.5,
      }).success,
    ).toBe(false);
  });

  it("lets returns and customer payments name the till without changing old requests", () => {
    const line = {
      orderLineId: "d0000000-0000-4000-8000-000000000001",
      quantity: 1,
      reason: "size",
      disposition: "non_restock",
    };
    // No registerId key appears unless sent, so an old return's stored intent replays unchanged.
    expect(CreateReturnRequestSchema.parse({ lines: [line] })).not.toHaveProperty("registerId");
    expect(CreateReturnRequestSchema.parse({ lines: [line], registerId }).registerId).toBe(
      registerId,
    );
    expect(
      RecordCustomerPaymentRequestSchema.safeParse({ amountMinor: 100, registerId: "x" }).success,
    ).toBe(false);
  });

  it("caps the report at 366 days", () => {
    expect(
      CashShiftReportQuerySchema.safeParse({ startDate: "2026-01-01", endDate: "2026-12-31" })
        .success,
    ).toBe(true);
    expect(
      CashShiftReportQuerySchema.safeParse({ startDate: "2025-01-01", endDate: "2026-12-31" })
        .success,
    ).toBe(false);
  });
});

describe("CashShiftService", () => {
  it("opens a shift for a till the caller can sell on, with the till's branch and currency", async () => {
    const { repository, service } = setup();
    await service.open(seller, shiftId, openBody);
    expect(repository.calls).toEqual([
      {
        method: "open",
        tenant: ids.tenant,
        command: {
          shiftId,
          branchId,
          registerId,
          currency: "EGP",
          operatorMembershipId: ids.membership,
          openedAt: openBody.openedAt,
          openingCashMinor: 50_000,
          note: null,
        },
      },
    ]);
  });

  it("records the staff member who counted when the till names one", async () => {
    const { repository, service } = setup();
    await service.close(seller, shiftId, {
      registerId,
      closedAt: "2026-12-08T18:00:00.000Z",
      countedCashMinor: 61_000,
      operatorMembershipId: operator,
      note: "  short by a coin ",
    });
    expect(repository.calls[0]).toMatchObject({
      method: "close",
      command: {
        operatorMembershipId: operator,
        countedCashMinor: 61_000,
        note: "short by a coin",
      },
    });
  });

  it("records a staff advance for the named member and lists staff for the till (SDK 0.86)", async () => {
    const { repository, service } = setup();
    await service.recordMovement(seller, shiftId, "d4000000-0000-4000-8000-000000000001", {
      registerId,
      kind: "out",
      amountMinor: 50_000,
      reason: "سلفة: Mona",
      occurredAt: "2026-12-08T12:00:00.000Z",
      advanceForMembershipId: operator,
    });
    await service.recordMovement(seller, shiftId, "d4000000-0000-4000-8000-000000000002", {
      registerId,
      kind: "out",
      amountMinor: 1_000,
      reason: "Courier",
      occurredAt: "2026-12-08T12:05:00.000Z",
    });
    expect(repository.calls.map((call) => call.command)).toMatchObject([
      { kind: "out", amountMinor: 50_000, advanceForMembershipId: operator },
      { kind: "out", amountMinor: 1_000, advanceForMembershipId: null },
    ]);
    await expect(service.advanceStaff(seller, registerId)).resolves.toEqual({
      items: [{ membershipId: operator, displayName: "Mona" }],
    });
    await expect(service.advanceStaff(contextWith([]), registerId)).rejects.toMatchObject({
      code: "PERMISSION_DENIED",
    });
  });

  it("refuses a caller who cannot sell on that till before any write", async () => {
    const { repository, service } = setup();
    const elsewhere = contextWith([
      grant(sellPermissions, [{ kind: "branch", id: otherBranch }]),
      grant(["inventory.issue"], [{ kind: "inventory_location", id: ids.locationActive }], {
        assignmentId: "b2000000-0000-4000-8000-000000000002",
      }),
    ]);
    await expect(service.open(elsewhere, shiftId, openBody)).rejects.toMatchObject({
      code: "SCOPE_DENIED",
    });
    await expect(service.open(contextWith([]), shiftId, openBody)).rejects.toMatchObject({
      code: "PERMISSION_DENIED",
    });
    // Order rights on the branch without stock rights at the till's location is not enough.
    const noStock = contextWith([grant(sellPermissions, [{ kind: "branch", id: branchId }])]);
    await expect(service.open(noStock, shiftId, openBody)).rejects.toMatchObject({
      code: "PERMISSION_DENIED",
    });
    expect(repository.calls).toEqual([]);
  });

  it("rejects an unknown till, a bad shift id and a malformed body", async () => {
    const { service } = setup();
    await expect(
      service.open(seller, shiftId, { ...openBody, registerId: ids.locationMissing }),
    ).rejects.toMatchObject({ code: "REGISTER_NOT_FOUND" });
    await expect(service.open(seller, "not-a-uuid", openBody)).rejects.toMatchObject({
      code: "INVALID_CASH_SHIFT",
    });
    await expect(
      service.open(seller, shiftId, { ...openBody, openingCashMinor: -5 }),
    ).rejects.toBeInstanceOf(CashShiftError);
  });

  it("reads the report only with tenant-wide reports.read", async () => {
    const { repository, service } = setup();
    const period = { startDate: "2026-12-01", endDate: "2026-12-08" };
    await expect(service.report(seller, period)).rejects.toMatchObject({
      code: "PERMISSION_DENIED",
    });
    await service.report(contextWith([grant(["reports.read"])]), period);
    expect(repository.calls).toEqual([
      {
        method: "report",
        tenant: ids.tenant,
        command: { ...period, registerId: null, cashierMembershipId: null },
      },
    ]);
  });

  it("reads one cashier's shifts in the report when asked", async () => {
    const { repository, service } = setup();
    await service.report(contextWith([grant(["reports.read"])]), {
      startDate: "2026-12-01",
      endDate: "2026-12-08",
      cashierMembershipId: operator,
    });
    expect(repository.calls.at(-1)?.command).toMatchObject({ cashierMembershipId: operator });
  });

  it("reads the caller's own open shift unless the till names the signed-in cashier", async () => {
    const { repository, service } = setup();
    await service.current(seller, registerId);
    await service.current(seller, registerId, operator);
    const reads = repository.calls.filter((call) => call.method === "current");
    expect(reads.map((call) => call.command)).toEqual([ids.membership, operator]);
    await expect(service.current(seller, registerId, "not-a-uuid")).rejects.toMatchObject({
      code: "INVALID_CASH_SHIFT",
    });
  });

  it("answers the shift already ended today only when no shift is open (SDK 0.80)", async () => {
    const { repository, service } = setup();
    const none = await service.current(seller, registerId, operator);
    expect(none.shift).toBeNull();
    expect(none.endedToday?.status).toBe("closed");
    expect(repository.calls.at(-1)).toMatchObject({ method: "endedToday", command: operator });

    repository.openShift = shift();
    expect(await service.current(seller, registerId)).toEqual({
      shift: shift(),
      endedToday: null,
    });
    expect(repository.calls.at(-1)?.method).toBe("current");
  });

  it("keeps parsing shifts from servers before 0.70 (no cashier or business day fields)", () => {
    const parsed = shift();
    expect(parsed.overdue).toBe(false);
    expect(parsed.cashierMembershipId).toBeUndefined();
    expect(
      shift({
        cashierMembershipId: ids.membership,
        cashierName: "Mona",
        businessDayEndsAt: "2026-12-09T04:00:00.000Z",
        overdue: true,
      }).overdue,
    ).toBe(true);
  });

  it("maps database errors to plain cash drawer errors", () => {
    expect(cashShiftDatabaseError({ code: "CS409" })).toMatchObject({
      code: "CASH_SHIFT_CONFLICT",
      httpStatus: 409,
    });
    expect(cashShiftDatabaseError({ code: "CS404" })).toMatchObject({ httpStatus: 404 });
    expect(cashShiftDatabaseError({ code: "CS422" })).toMatchObject({ httpStatus: 422 });
    expect(cashShiftDatabaseError({ code: "XX000" })).not.toBeInstanceOf(CashShiftError);
  });
});
