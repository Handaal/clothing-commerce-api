// Till cash drawer shifts over the REAL HTTP server (Next.js API + disposable PostgreSQL), through the SDK
// exactly as the POS calls it.
//
//   C1  open with the counted float; exact replay returns the same shift; different figures are 409
//   C2  expected cash = float + cash kept from this till's sales (after change) + cash taken here for a
//       customer balance - cash handed back here for a return; card money and other tills don't count
//   C3  close with the count: difference = counted - expected (short); replay is the same; a second,
//       different count is 409; the report lists the shift with the difference
//   C4  a sale placed after the close does not change the closed shift
//   C5  opening a new shift while an older one was never closed ends the older one uncounted, and a late
//       close for it still records the real count
//   C6  a caller who cannot sell on the till's branch is refused (403) with no shift written
//
// Launched exclusively by `pnpm test:pos:cash-shifts:http` (isolated rt-<hex> stack; never the shared DB).
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

import { ApiHttpError, createCommerceClient } from "../../packages/sdk/src/index";

const baseUrl = process.env.POS_TEST_API_BASE_URL;
const dbUrl = process.env.POS_TEST_SUPABASE_URL;
const serviceKey = process.env.POS_TEST_SUPABASE_SERVICE_ROLE_KEY;
const token = process.env.POS_TEST_CLERK_TOKEN;
const restrictedToken = process.env.POS_TEST_CLERK_TOKEN_RESTRICTED;
if (!baseUrl || !dbUrl || !serviceKey || !token || !restrictedToken)
  throw new Error("Run through `pnpm test:pos:cash-shifts:http` (isolated harness environment).");

const T = "2a000001-0000-4000-8000-000000000001";
const V = "2a000007-0000-4000-8000-000000000001";
const REGISTER = "2a000005-0000-4000-8000-000000000001";

const db = createClient(dbUrl, serviceKey, { auth: { persistSession: false } });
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

describe.sequential("till cash drawer shifts over the real HTTP server", () => {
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
});
