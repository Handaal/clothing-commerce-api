// Cashier cash drawer shifts over the REAL HTTP server (Next.js API + disposable PostgreSQL), through the SDK
// exactly as the POS calls it.
//
//   C1  open with the counted float; exact replay returns the same shift; different figures are 409
//   C2  expected cash = float + cash the cashier kept from their sales (after change) + cash they took at a
//       till for a customer balance - cash they handed back at a till for a return; card money and cash
//       taken away from any till don't count
//   C2c a staff advance (سلفة, SDK 0.86): the till lists active staff; cash out for a member also writes
//       a payroll deduction dated that day and linked to the move; handing it back removes the deduction;
//       giving back an advance that was never given is 409; an unknown member is refused
//   C3  close with the count: difference = counted - expected (short); replay is the same; a second,
//       different count is 409; the report lists the shift with the difference
//   C4  a sale placed after the close does not change the closed shift
//   C5  opening a new shift while an older one was never closed ends the older one uncounted, and a late
//       close for it still records the real count
//   C6  a caller who cannot sell on the till's branch is refused (403) with no shift written
//   C7  shifts are per cashier: a second cashier opens their own shift on the same till while the first is
//       open, and the first cashier's sales do not count toward it
//   C8  the business day: with a 06:00 start hour a shift's day ends at the next 06:00 (tenant time zone),
//       a shift still open after that is overdue, the cashier's next shift closes it uncounted at that
//       day's end, and report periods start at 06:00
//   C9  shift length and one shift per day (SDK 0.80): saved with the business settings and carried by the POS
//       context; a shift ends after its length but never after its business day; a forgotten shift still closes
//       at its business day's end; a shift ended today is answered as endedToday
//
// Launched exclusively by `pnpm test:pos:cash-shifts:http` (isolated rt-<hex> stack; never the shared DB).
import { createTestDatabase } from "../support/test-database";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

import { ApiHttpError, createCommerceClient } from "../../packages/sdk/src/index";

const baseUrl = process.env.POS_TEST_API_BASE_URL;
const databaseUrl = process.env.POS_TEST_DATABASE_URL;
const token = process.env.POS_TEST_CLERK_TOKEN;
const restrictedToken = process.env.POS_TEST_CLERK_TOKEN_RESTRICTED;
if (!baseUrl || !databaseUrl || !token || !restrictedToken)
  throw new Error("Run through `pnpm test:pos:cash-shifts:http` (isolated harness environment).");

const T = "2a000001-0000-4000-8000-000000000001";
const V = "2a000007-0000-4000-8000-000000000001";
const REGISTER = "2a000005-0000-4000-8000-000000000001";

const db = createTestDatabase(databaseUrl);
const staff = createCommerceClient({ baseUrl, getToken: () => token }).withTenant(T);
const restricted = createCommerceClient({ baseUrl, getToken: () => restrictedToken }).withTenant(T);

async function expectApiError(promise: Promise<unknown>, status: number) {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(ApiHttpError);
    expect((error as ApiHttpError).status).toBe(status);
    return error as ApiHttpError;
  }
  throw new Error(`expected HTTP ${status}`);
}

const now = () => new Date().toISOString();
const sell = (body: Record<string, unknown>) =>
  staff.createPosSale({
    idempotencyKey: `cash-shift-${randomUUID()}`,
    registerId: REGISTER,
    lines: [{ variantId: V, quantity: 1 }],
    expectedTotalMinor: 2500,
    ...body,
  } as Parameters<typeof staff.createPosSale>[0]);

describe.sequential("cashier cash drawer shifts over the real HTTP server", () => {
  const shiftId = randomUUID();
  let opening: Awaited<ReturnType<typeof staff.openCashShift>>;

  it("C1 — opens with the counted float, replays exactly and refuses different figures", async () => {
    const body = { registerId: REGISTER, openedAt: now(), openingCashMinor: 10_000 };
    opening = await staff.openCashShift(shiftId, body);
    expect(opening).toMatchObject({
      id: shiftId,
      registerId: REGISTER,
      status: "open",
      openingCashMinor: 10_000,
      expectedCashMinor: 10_000,
      countedCashMinor: null,
      differenceMinor: null,
    });
    expect(await staff.openCashShift(shiftId, body)).toMatchObject({ id: shiftId, status: "open" });
    await expectApiError(staff.openCashShift(shiftId, { ...body, openingCashMinor: 9_000 }), 409);
    expect((await staff.getCurrentCashShift(REGISTER)).shift?.id).toBe(shiftId);
  });

  it("C2 — expected cash follows cash sales, cash balance payments and cash refunds at this till", async () => {
    // Cash sale: 3000 handed, 500 change → 2500 kept.
    const cashSale = await sell({ cashReceivedMinor: 3000 });
    // Split sale: only the 1000 cash part reaches the drawer.
    await sell({
      tenders: [
        { method: "cash", amountMinor: 1000, cashReceivedMinor: 1000 },
        { method: "card", amountMinor: 1500 },
      ],
    });
    // Card-only sale: nothing in the drawer.
    await sell({ tenders: [{ method: "card", amountMinor: 2500 }] });
    // Installment: 1000 deposit in cash, then 400 paid off at this till in cash and 300 by card.
    const installment = await sell({
      cashReceivedMinor: 1000,
      amountPaidMinor: 1000,
      customer: { name: "Drawer Customer", phone: `+2010${Math.floor(1e7 + Math.random() * 9e7)}` },
    });
    const { data: order, error } = await db
      .from("orders")
      .select("customer_id")
      .eq("id", installment.order.id)
      .single();
    if (error) throw error;
    const customerId = String(order.customer_id);
    await staff.recordCustomerPayment({
      customerId,
      idempotencyKey: `cash-shift-pay-${randomUUID()}`,
      amountMinor: 400,
      method: "cash",
      registerId: REGISTER,
    });
    await staff.recordCustomerPayment({
      customerId,
      idempotencyKey: `cash-shift-pay-${randomUUID()}`,
      amountMinor: 300,
      method: "card",
      registerId: REGISTER,
    });
    // A cash payment recorded away from any till (Admin Mobile) does not touch this drawer.
    await staff.recordCustomerPayment({
      customerId,
      idempotencyKey: `cash-shift-pay-${randomUUID()}`,
      amountMinor: 100,
      method: "cash",
    });
    // Cash handed back here for a return of the first sale.
    const eligibility = await staff.getReturnEligibility(cashSale.order.id);
    await staff.createReturn({
      orderId: cashSale.order.id,
      idempotencyKey: `cash-shift-return-${randomUUID()}`,
      inventoryLocationId: null,
      refundMode: "manual_confirmed",
      settlementReference: "drawer",
      registerId: REGISTER,
      lines: [
        {
          orderLineId: eligibility.lines[0]!.orderLineId,
          quantity: 1,
          reason: "too small",
          disposition: "non_restock",
        },
      ],
    });

    const current = (await staff.getCurrentCashShift(REGISTER)).shift!;
    expect(current).toMatchObject({
      cashSalesMinor: 2500 + 1000 + 1000,
      cashSaleCount: 3,
      cashCustomerPaymentsMinor: 400,
      cashRefundsMinor: 2500,
      expectedCashMinor: 10_000 + 4500 + 400 - 2500,
    });
  });

  it("C2b — cash in and cash out (SDK 0.71) move the expected cash, replay exactly and show in the summary", async () => {
    const cashIn = randomUUID();
    const body = {
      registerId: REGISTER,
      kind: "in" as const,
      amountMinor: 500,
      reason: "Change from the bank",
      occurredAt: now(),
    };
    const afterIn = await staff.recordCashMovement(shiftId, cashIn, body);
    expect(afterIn).toMatchObject({ cashInMinor: 500, expectedCashMinor: 12_400 + 500 });
    expect(await staff.recordCashMovement(shiftId, cashIn, body)).toMatchObject({
      cashInMinor: 500,
    });
    await expectApiError(
      staff.recordCashMovement(shiftId, cashIn, { ...body, amountMinor: 600 }),
      409,
    );
    const afterOut = await staff.recordCashMovement(shiftId, randomUUID(), {
      ...body,
      kind: "out",
      reason: "Paid the cleaner",
      occurredAt: now(),
    });
    expect(afterOut).toMatchObject({
      cashInMinor: 500,
      cashOutMinor: 500,
      expectedCashMinor: 12_400,
    });
    expect(afterOut.movements.map((m) => m.kind)).toEqual(["in", "out"]);
    expect(afterOut.shiftNumber).toBeGreaterThan(0);
    expect(afterOut.summary).toMatchObject({ saleCount: 4, returnCount: 1 });
    expect(afterOut.summary?.salesByMethod.find((m) => m.method === "cash")?.amountMinor).toBe(
      4500,
    );
  });

  it("C2c — a staff advance takes cash out and deducts it from that person's pay (SDK 0.86)", async () => {
    const MEMBER = "2a000012-0000-4000-8000-000000000002";
    const roster = await staff.listAdvanceStaff(REGISTER);
    expect(roster.items.some((person) => person.membershipId === MEMBER)).toBe(true);
    await expectApiError(restricted.listAdvanceStaff(REGISTER), 403);

    const advance = randomUUID();
    const body = {
      registerId: REGISTER,
      kind: "out" as const,
      amountMinor: 2_000,
      reason: "سلفة",
      occurredAt: now(),
      advanceForMembershipId: MEMBER,
    };
    const after = await staff.recordCashMovement(shiftId, advance, body);
    expect(after).toMatchObject({ cashOutMinor: 2_500, expectedCashMinor: 10_400 });
    // Exact replay is the same move; the same id for someone else is a conflict.
    await staff.recordCashMovement(shiftId, advance, body);
    await expectApiError(
      staff.recordCashMovement(shiftId, advance, {
        ...body,
        advanceForMembershipId: "2a000012-0000-4000-8000-000000000003",
      }),
      409,
    );
    const { data: deductions } = await db
      .from("employee_adjustments")
      .select("membership_id, type, amount_minor, reason, effective_date, cash_movement_id")
      .eq("cash_movement_id", advance);
    expect(deductions).toHaveLength(1);
    expect(deductions![0]).toMatchObject({
      membership_id: MEMBER,
      type: "deduction",
      amount_minor: 2_000,
      reason: "سلفة",
    });
    const payroll = await staff.listAdjustments({ from: "2000-01-01", to: "2100-12-31" });
    expect(
      payroll.items.some((item) => item.membershipId === MEMBER && item.amountMinor === 2_000),
    ).toBe(true);

    await expectApiError(
      staff.recordCashMovement(shiftId, randomUUID(), {
        ...body,
        amountMinor: 999,
        advanceForMembershipId: randomUUID(),
      }),
      422,
    );
    await expectApiError(
      staff.recordCashMovement(shiftId, randomUUID(), {
        ...body,
        kind: "in",
        amountMinor: 1_234,
        reason: "Advance returned",
      }),
      409,
    );

    const back = await staff.recordCashMovement(shiftId, randomUUID(), {
      ...body,
      kind: "in",
      reason: "Advance returned",
      occurredAt: now(),
    });
    expect(back).toMatchObject({ expectedCashMinor: 12_400 });
    const { data: gone } = await db
      .from("employee_adjustments")
      .select("id")
      .eq("cash_movement_id", advance);
    expect(gone).toHaveLength(0);
  });

  it("C3 — close with the count flags the difference, replays and appears in the report", async () => {
    const body = { registerId: REGISTER, closedAt: now(), countedCashMinor: 12_300 };
    const closed = await staff.closeCashShift(shiftId, body);
    expect(closed).toMatchObject({
      status: "closed",
      countedCashMinor: 12_300,
      expectedCashMinor: 12_400,
      differenceMinor: -100,
    });
    expect(closed.closedByName).toBeTruthy();
    expect(await staff.closeCashShift(shiftId, body)).toMatchObject({ differenceMinor: -100 });
    await expectApiError(staff.closeCashShift(shiftId, { ...body, countedCashMinor: 12_400 }), 409);
    expect((await staff.getCurrentCashShift(REGISTER)).shift).toBeNull();

    const today = new Date().toISOString().slice(0, 10);
    const report = await staff.getCashShiftReport({
      startDate: today,
      endDate: today,
      registerId: REGISTER,
    });
    expect(report.shifts.find((s) => s.id === shiftId)).toMatchObject({
      differenceMinor: -100,
      expectedCashMinor: 12_400,
    });
  });

  it("C4 — a sale after the close does not change the closed shift", async () => {
    await sell({ cashReceivedMinor: 2500 });
    const today = new Date().toISOString().slice(0, 10);
    const report = await staff.getCashShiftReport({ startDate: today, endDate: today });
    expect(report.shifts.find((s) => s.id === shiftId)).toMatchObject({
      expectedCashMinor: 12_400,
    });
  });

  it("C5 — a new shift ends an uncounted older one, and a late close still records the count", async () => {
    const older = randomUUID();
    const newer = randomUUID();
    await staff.openCashShift(older, {
      registerId: REGISTER,
      openedAt: now(),
      openingCashMinor: 5_000,
    });
    await staff.openCashShift(newer, {
      registerId: REGISTER,
      openedAt: now(),
      openingCashMinor: 5_000,
    });
    const today = new Date().toISOString().slice(0, 10);
    const report = await staff.getCashShiftReport({ startDate: today, endDate: today });
    expect(report.shifts.find((s) => s.id === older)).toMatchObject({
      status: "closed_without_count",
      differenceMinor: null,
    });
    expect((await staff.getCurrentCashShift(REGISTER)).shift?.id).toBe(newer);
    const late = await staff.closeCashShift(older, {
      registerId: REGISTER,
      closedAt: now(),
      countedCashMinor: 5_000,
    });
    expect(late).toMatchObject({ status: "closed", differenceMinor: 0 });
    await staff.closeCashShift(newer, {
      registerId: REGISTER,
      closedAt: now(),
      countedCashMinor: 5_000,
    });
  });

  it("C6 — a caller who cannot sell on the till's branch is refused with no shift written", async () => {
    const id = randomUUID();
    await expectApiError(
      restricted.openCashShift(id, { registerId: REGISTER, openedAt: now(), openingCashMinor: 1 }),
      403,
    );
    const { data } = await db.from("pos_cash_shifts").select("id").eq("id", id);
    expect(data).toEqual([]);
  });

  it("C7 — a second cashier has their own shift on the same till", async () => {
    const cashierA = opening.openedByMembershipId;
    const { data: members, error } = await db
      .from("memberships")
      .select("id")
      .eq("tenant_id", T)
      .or(`id.neq.${cashierA}`)
      .limit(1);
    if (error) throw error;
    const cashierB = String(members![0]!.id);
    const mine = randomUUID();
    const theirs = randomUUID();
    await staff.openCashShift(mine, {
      registerId: REGISTER,
      openedAt: now(),
      openingCashMinor: 1_000,
    });
    const other = await staff.openCashShift(theirs, {
      registerId: REGISTER,
      openedAt: now(),
      openingCashMinor: 2_000,
      operatorMembershipId: cashierB,
    });
    expect(other).toMatchObject({ status: "open", cashierMembershipId: cashierB, overdue: false });
    await sell({ cashReceivedMinor: 2500 });
    const forA = (await staff.getCurrentCashShift(REGISTER)).shift!;
    const forB = (await staff.getCurrentCashShift(REGISTER, cashierB)).shift!;
    expect(forA).toMatchObject({
      id: mine,
      cashierMembershipId: cashierA,
      expectedCashMinor: 3_500,
    });
    expect(forB).toMatchObject({ id: theirs, status: "open", expectedCashMinor: 2_000 });
    const byCashier = await staff.getCashShiftReport({
      startDate: new Date(Date.now() - 86_400_000).toISOString().slice(0, 10),
      endDate: new Date(Date.now() + 86_400_000).toISOString().slice(0, 10),
      cashierMembershipId: cashierB,
    });
    expect(byCashier.shifts.map((s) => s.id)).toEqual([theirs]);
    for (const [id, operatorMembershipId, counted] of [
      [mine, undefined, 3_500],
      [theirs, cashierB, 2_000],
    ] as const)
      await staff.closeCashShift(id, {
        registerId: REGISTER,
        closedAt: now(),
        countedCashMinor: counted,
        ...(operatorMembershipId ? { operatorMembershipId } : {}),
      });
  });

  it("C8 — a shift ends with its business day; reports read business days", async () => {
    const { error } = await db.from("tenants").update({ business_day_start_hour: 6 }).eq("id", T);
    if (error) throw error;
    const { data: tenant } = await db
      .from("tenants")
      .select("default_timezone")
      .eq("id", T)
      .single();
    const tz = String(tenant!.default_timezone);
    const localHour = (iso: string) =>
      Number(
        new Intl.DateTimeFormat("en-GB", {
          timeZone: tz,
          hour: "2-digit",
          hourCycle: "h23",
        }).format(new Date(iso)),
      );
    try {
      const stale = randomUUID();
      const openedAt = new Date(Date.now() - 30 * 3_600_000).toISOString();
      const old = await staff.openCashShift(stale, {
        registerId: REGISTER,
        openedAt,
        openingCashMinor: 500,
      });
      expect(old.overdue).toBe(true);
      expect(localHour(old.businessDayEndsAt!)).toBe(6);
      const dayEnd = Date.parse(old.businessDayEndsAt!);
      expect(dayEnd).toBeGreaterThan(Date.parse(openedAt));
      expect(dayEnd - Date.parse(openedAt)).toBeLessThanOrEqual(24 * 3_600_000);

      const fresh = randomUUID();
      const next = await staff.openCashShift(fresh, {
        registerId: REGISTER,
        openedAt: now(),
        openingCashMinor: 500,
      });
      expect(next).toMatchObject({ status: "open", overdue: false });
      const { data: row } = await db
        .from("pos_cash_shifts")
        .select("closed_at")
        .eq("id", stale)
        .single();
      expect(Date.parse(String(row!.closed_at))).toBe(dayEnd);

      const day = new Date().toISOString().slice(0, 10);
      const report = await staff.getCashShiftReport({ startDate: day, endDate: day });
      expect(localHour(report.period.fromInclusive)).toBe(6);
      expect(localHour(report.period.toExclusive)).toBe(6);
      const summary = await staff.getReportSummary({ startDate: day, endDate: day });
      expect(localHour(summary.period.fromInclusive)).toBe(6);
      await staff.closeCashShift(fresh, {
        registerId: REGISTER,
        closedAt: now(),
        countedCashMinor: 500,
      });
    } finally {
      await db.from("tenants").update({ business_day_start_hour: 0 }).eq("id", T);
    }
  });

  it("C9 — the shift length and shifts per day settings", async () => {
    const save = (input: Parameters<typeof staff.updateBusinessSettings>[0]) =>
      staff.updateBusinessSettings(input);
    const key = () => `shift-settings-${randomUUID()}`;
    const hour = 3_600_000;
    try {
      expect(await staff.getBusinessSettings()).toMatchObject({
        shiftDurationHours: null,
        oneShiftPerDay: false,
      });
      expect(
        await save({ shiftDurationHours: 2, oneShiftPerDay: true, idempotencyKey: key() }),
      ).toMatchObject({ shiftDurationHours: 2, oneShiftPerDay: true });
      // A save that does not mention them keeps them.
      expect(await save({ lowStockThreshold: 4, idempotencyKey: key() })).toMatchObject({
        shiftDurationHours: 2,
        oneShiftPerDay: true,
      });
      expect((await staff.getPosContext()).business.tenant).toMatchObject({
        shiftDurationHours: 2,
        oneShiftPerDay: true,
      });
      for (const bad of [0, 24])
        await expect(
          save({ shiftDurationHours: bad, idempotencyKey: key() }),
        ).rejects.toBeInstanceOf(Error);

      // Opened 30 hours ago: both its length and its business day are over.
      const stale = randomUUID();
      const staleOpenedAt = new Date(Date.now() - 30 * hour).toISOString();
      const old = await staff.openCashShift(stale, {
        registerId: REGISTER,
        openedAt: staleOpenedAt,
        openingCashMinor: 500,
      });
      const expectEnd = (shift: typeof old, hours: number) =>
        expect(Date.parse(shift.endsAt!)).toBe(
          Math.min(Date.parse(shift.openedAt) + hours * hour, Date.parse(shift.businessDayEndsAt!)),
        );
      expectEnd(old, 2);
      expect(old.overdue).toBe(true);

      const id = randomUUID();
      const opened = await staff.openCashShift(id, {
        registerId: REGISTER,
        openedAt: now(),
        openingCashMinor: 500,
      });
      expectEnd(opened, 2);
      expect(opened.overdue).toBe(false);
      // The forgotten shift closed at its day's end, not at its length: no sale can fall outside it.
      const { data: row } = await db
        .from("pos_cash_shifts")
        .select("closed_at")
        .eq("id", stale)
        .single();
      expect(Date.parse(String(row!.closed_at))).toBe(Date.parse(old.businessDayEndsAt!));

      // The end follows the setting: cleared, the same shift runs to the end of its business day.
      await save({ shiftDurationHours: null, idempotencyKey: key() });
      const current = await staff.getCurrentCashShift(REGISTER);
      expect(current.shift?.id).toBe(id);
      expect(current.shift?.endsAt).toBe(current.shift?.businessDayEndsAt);
      expect(current.endedToday).toBeNull();

      await staff.closeCashShift(id, {
        registerId: REGISTER,
        closedAt: now(),
        countedCashMinor: 500,
      });
      const after = await staff.getCurrentCashShift(REGISTER);
      expect(after.shift).toBeNull();
      expect(after.endedToday?.id).toBe(id);

      // A till that was offline may still send a second shift; its count is never lost.
      const late = randomUUID();
      expect(
        await staff.openCashShift(late, {
          registerId: REGISTER,
          openedAt: now(),
          openingCashMinor: 500,
        }),
      ).toMatchObject({ status: "open" });
      await staff.closeCashShift(late, {
        registerId: REGISTER,
        closedAt: now(),
        countedCashMinor: 500,
      });
    } finally {
      await db
        .from("tenants")
        .update({ shift_duration_hours: null, one_shift_per_day: false })
        .eq("id", T);
    }
  });
});
