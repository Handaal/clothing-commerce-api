import { describe, expect, it } from "vitest";

import { CreatePosSaleRequestSchema, PosQuoteResponseSchema } from "../../src/contracts/pos";
import {
  computeManualDiscountMinor,
  ManualDiscountInputSchema,
  toDbManualDiscount,
} from "../../src/pos/manual-discount";

// Must stay identical to promotions_private.apply_manual_discount (migration 20261129120000).
describe("cashier (manual) discount rule", () => {
  it("takes a percentage (basis points) off the amount left to pay, rounding down", () => {
    expect(computeManualDiscountMinor(119_700, { kind: "percentage", percentBp: 1000 })).toBe(
      11_970,
    );
    expect(computeManualDiscountMinor(999, { kind: "percentage", percentBp: 1250 })).toBe(124);
    expect(computeManualDiscountMinor(5000, { kind: "percentage", percentBp: 10000 })).toBe(5000);
  });

  it("takes a fixed amount off, never more than the amount left to pay", () => {
    expect(computeManualDiscountMinor(5000, { kind: "fixed_amount", amountMinor: 1500 })).toBe(
      1500,
    );
    expect(computeManualDiscountMinor(5000, { kind: "fixed_amount", amountMinor: 5000 })).toBe(
      5000,
    );
    expect(
      computeManualDiscountMinor(5000, { kind: "fixed_amount", amountMinor: 5001 }),
    ).toBeNull();
  });

  it("refuses a discount that rounds to nothing or an empty basket", () => {
    expect(computeManualDiscountMinor(50, { kind: "percentage", percentBp: 1 })).toBeNull();
    expect(computeManualDiscountMinor(0, { kind: "fixed_amount", amountMinor: 1 })).toBeNull();
  });

  it("validates the input shape", () => {
    expect(ManualDiscountInputSchema.safeParse({ kind: "percentage", percentBp: 0 }).success).toBe(
      false,
    );
    expect(
      ManualDiscountInputSchema.safeParse({ kind: "percentage", percentBp: 10001 }).success,
    ).toBe(false);
    expect(
      ManualDiscountInputSchema.safeParse({ kind: "fixed_amount", amountMinor: 100, reason: "VIP" })
        .success,
    ).toBe(true);
  });

  it("serializes to the database payload folded into the replay fingerprint", () => {
    expect(toDbManualDiscount({ kind: "percentage", percentBp: 1500, reason: "VIP" })).toEqual({
      kind: "percentage",
      value: 1500,
      reason: "VIP",
    });
    expect(toDbManualDiscount({ kind: "fixed_amount", amountMinor: 2500 })).toEqual({
      kind: "fixed_amount",
      value: 2500,
    });
  });

  it("is accepted on the sale request and defaults to zero on an older quote response", () => {
    const sale = CreatePosSaleRequestSchema.safeParse({
      registerId: "00000000-0000-4000-8000-000000000001",
      expectedTotalMinor: 9000,
      cashReceivedMinor: 9000,
      lines: [{ variantId: "00000000-0000-4000-8000-000000000002", quantity: 1 }],
      manualDiscount: { kind: "fixed_amount", amountMinor: 1000 },
    });
    expect(sale.success).toBe(true);
    const quote = PosQuoteResponseSchema.parse({
      currency: "EGP",
      grossSubtotalMinor: 10000,
      discountTotalMinor: 0,
      totalMinor: 10000,
      codeStatus: "none",
      promotion: null,
    });
    expect(quote.manualDiscountMinor).toBe(0);
  });
});
