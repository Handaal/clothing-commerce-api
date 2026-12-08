import { ManualDiscountInputSchema, type ManualDiscountInput } from "../contracts/pos";

/**
 * Cashier ("instant") discount on a connected POS sale: a percentage or a fixed amount taken off the
 * basket AFTER any promotion/voucher. The server is authoritative — this exact rule is mirrored by
 * `promotions_private.apply_manual_discount` (migration 20261129120000) and the two must not drift:
 *
 *   basis      = gross subtotal − promotion discount
 *   percentage = floor(basis × percentBp / 10000)      (percentBp 1..10000, i.e. 0.01 % .. 100 %)
 *   fixed      = amountMinor                           (must not exceed the basis)
 *
 * A discount that rounds to zero or exceeds the basis is refused (MANUAL_DISCOUNT_OUT_OF_RANGE).
 */
export { ManualDiscountInputSchema, type ManualDiscountInput };

/** The discount in minor units, or null when it rounds to zero or exceeds the basis. */
export function computeManualDiscountMinor(
  basisMinor: number,
  discount: ManualDiscountInput,
): number | null {
  if (!Number.isSafeInteger(basisMinor) || basisMinor <= 0) return null;
  const value =
    discount.kind === "percentage"
      ? Number((BigInt(basisMinor) * BigInt(discount.percentBp)) / 10000n)
      : discount.amountMinor;
  if (value <= 0 || value > basisMinor) return null;
  return value;
}

/** Database payload for `record_sale(p_manual_discount)`; also folded into the replay fingerprint. */
export function toDbManualDiscount(discount: ManualDiscountInput): Record<string, unknown> {
  return {
    kind: discount.kind,
    value: discount.kind === "percentage" ? discount.percentBp : discount.amountMinor,
    ...(discount.reason ? { reason: discount.reason } : {}),
  };
}
