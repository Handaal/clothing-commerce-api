import { z } from "zod";
import {
  CurrencySchema,
  IsoDateTimeSchema,
  NonNegativeIntegerSchema,
  PositiveIntegerSchema,
} from "../common/serialization";

export const ReturnLineInputSchema = z.strictObject({
  orderLineId: z.uuid(),
  quantity: PositiveIntegerSchema,
  reason: z.string().trim().min(1).max(500),
  disposition: z.enum(["restock", "non_restock"]),
});
export const CreateReturnRequestSchema = z.strictObject({
  lines: z.array(ReturnLineInputSchema).min(1).max(100),
  inventoryLocationId: z.uuid().nullable().default(null),
  refundMode: z.enum(["pending", "manual_confirmed"]).default("pending"),
  settlementReference: z.string().trim().min(1).max(200).nullable().default(null),
  /** SDK 0.69: the till the refund was handed back at, so its cash drawer count can allow for it. */
  registerId: z.uuid().optional(),
  /** SDK 0.71: a manager's approval (kind `refund`) when the business requires one for returns. */
  approvalId: z.uuid().optional(),
});
export type CreateReturnRequest = z.input<typeof CreateReturnRequestSchema>;
export type ReturnCommand = z.output<typeof CreateReturnRequestSchema>;
export const SettleRefundRequestSchema = z.strictObject({
  settlementReference: z.string().trim().min(1).max(200),
});
export type SettleRefundRequest = z.infer<typeof SettleRefundRequestSchema>;
/** How the customer paid. A refund goes back to the payment(s) the sale was taken with. */
export const RefundMethodSchema = z.enum([
  "cash",
  "cash_on_delivery",
  "electronic",
  "card",
  "instapay",
  "wallet",
]);
export type RefundMethod = z.infer<typeof RefundMethodSchema>;
export const RefundSchema = z.object({
  id: z.uuid(),
  /** Null (SDK 0.79) when the money was paid towards the sale's balance later, or none changes hands. */
  paymentId: z.uuid().nullable(),
  returnId: z.uuid(),
  method: RefundMethodSchema,
  status: z.enum(["pending", "succeeded", "failed"]),
  amountMinor: NonNegativeIntegerSchema,
  currency: CurrencySchema,
  settlementReference: z.string().nullable(),
  settledAt: IsoDateTimeSchema.nullable(),
});
export type Refund = z.infer<typeof RefundSchema>;
export const ReturnDetailResponseSchema = z.object({
  id: z.uuid(),
  orderId: z.uuid(),
  channel: z.enum(["pos", "online"]),
  source: z.enum(["admin-mobile", "pos", "management"]),
  actorMembershipId: z.uuid(),
  status: z.literal("accepted"),
  currency: CurrencySchema,
  /** The value of the returned goods. */
  amountMinor: NonNegativeIntegerSchema,
  /** SDK 0.79: the part that came off what the customer still owed; the rest is `refund`. */
  debtCreditMinor: NonNegativeIntegerSchema.optional(),
  inventoryLocationId: z.uuid().nullable(),
  inventoryOperationId: z.uuid().nullable(),
  createdAt: IsoDateTimeSchema,
  lines: z.array(
    ReturnLineInputSchema.extend({
      lineNumber: PositiveIntegerSchema,
      variantId: z.uuid(),
      amountMinor: NonNegativeIntegerSchema,
    }),
  ),
  /** The whole refund. On a sale paid several ways this is the total; `refunds` has the parts. */
  refund: RefundSchema,
  /** SDK 0.78: the refund split by the payment it goes back to, in the order the payments were taken. */
  refunds: z.array(RefundSchema).min(1).optional(),
});
export type ReturnDetailResponse = z.infer<typeof ReturnDetailResponseSchema>;
export const ReturnEligibilityResponseSchema = z.object({
  orderId: z.uuid(),
  currency: CurrencySchema,
  eligible: z.boolean(),
  reason: z.string().nullable(),
  maxRefundableMinor: NonNegativeIntegerSchema,
  /**
   * SDK 0.79: on a sale with a balance, what is still owed on it (a return comes off this first) and how
   * much of the balance was paid after the sale. `maxRefundableMinor` includes both.
   */
  debt: z
    .object({
      owedMinor: NonNegativeIntegerSchema,
      balancePaidMinor: NonNegativeIntegerSchema,
      balanceMethod: RefundMethodSchema,
    })
    .nullable()
    .optional(),
  /** SDK 0.79: this person may only make the return with a manager's approval at the till. */
  approvalRequired: z.boolean().optional(),
  /** SDK 0.78: the sale's payments in refund order, and how much of each can still be given back. */
  payments: z
    .array(
      z.object({
        paymentId: z.uuid(),
        method: RefundMethodSchema,
        paidMinor: NonNegativeIntegerSchema,
        refundableMinor: NonNegativeIntegerSchema,
      }),
    )
    .optional(),
  policy: z.object({
    windowDays: NonNegativeIntegerSchema.nullable(),
    allowedReasons: z.array(z.string()).nullable(),
    manualRefundsEnabled: z.boolean(),
    maxManualRefundMinor: NonNegativeIntegerSchema.nullable(),
  }),
  lines: z.array(
    z.object({
      orderLineId: z.uuid(),
      lineNumber: PositiveIntegerSchema,
      variantId: z.uuid(),
      purchasedQuantity: PositiveIntegerSchema,
      fulfilledQuantity: NonNegativeIntegerSchema,
      returnedQuantity: NonNegativeIntegerSchema,
      eligibleQuantity: NonNegativeIntegerSchema,
      unitPriceMinor: NonNegativeIntegerSchema,
    }),
  ),
});
export type ReturnEligibilityResponse = z.infer<typeof ReturnEligibilityResponseSchema>;
export const ReturnHistoryResponseSchema = z.object({
  items: z.array(ReturnDetailResponseSchema),
  pageInfo: z.object({ hasMore: z.boolean(), nextCursor: z.uuid().nullable() }),
});
export type ReturnHistoryResponse = z.infer<typeof ReturnHistoryResponseSchema>;
export const OrderReturnSummarySchema = z.object({
  lines: z.array(
    z.object({
      orderLineId: z.uuid(),
      lineNumber: PositiveIntegerSchema,
      returnedQuantity: NonNegativeIntegerSchema,
    }),
  ),
  pendingRefundMinor: NonNegativeIntegerSchema,
  refundedMinor: NonNegativeIntegerSchema,
});
export type OrderReturnSummary = z.infer<typeof OrderReturnSummarySchema>;
