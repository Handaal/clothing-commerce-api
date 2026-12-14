import { describe, expect, it, vi } from "vitest";

vi.mock("../../src/authorization", async (original) => ({
  ...(await original<typeof import("../../src/authorization")>()),
  assertAuthorizedOperationProof: () => undefined,
}));

import type { AuthorizedOperationContext } from "../../src/authorization";
import { AttendanceRepository } from "../../src/attendance/repository";
import type { DatabaseClient } from "../../src/database";

const proof = {
  authorization: {
    tenant: { id: "a0000000-0000-4000-8000-000000000001" },
    membership: { id: "a0000000-0000-4000-8000-000000000002" },
  },
} as unknown as AuthorizedOperationContext;

/** A payment the way the database writes it: the time ends in `+00:00`, not `Z`. */
const stored = {
  id: "a0000000-0000-4000-8000-000000000003",
  periodStart: "2026-11-01",
  periodEnd: "2026-11-30",
  totalMinor: 500_000,
  currency: "EGP",
  paidBy: "a0000000-0000-4000-8000-000000000002",
  paidAt: "2026-12-14T18:07:26.985709+00:00",
  notes: null,
};

function repository(answer: unknown) {
  const rpc = async () => ({ data: answer, error: null });
  return new AttendanceRepository({ schema: () => ({ rpc }) } as unknown as DatabaseClient);
}

describe("payroll cycle payment", () => {
  it("reads a month that was marked as paid", async () => {
    const payment = await repository(stored).getCyclePayment(proof, "2026-11-01");
    expect(payment).toEqual({ ...stored, paidAt: "2026-12-14T18:07:26.985709Z" });
  });

  it("answers with the payment right after marking it", async () => {
    const payment = await repository(stored).markCyclePaid(proof, {
      periodStart: "2026-11-01",
      periodEnd: "2026-11-30",
      totalMinor: 500_000,
      currency: "EGP",
      notes: null,
    });
    expect(payment.paidAt).toBe("2026-12-14T18:07:26.985709Z");
  });

  it("has no payment for a month that was not paid", async () => {
    expect(await repository(null).getCyclePayment(proof, "2026-11-01")).toBeNull();
  });
});
