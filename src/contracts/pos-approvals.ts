import { z } from "zod";
import { IsoDateTimeSchema, NonNegativeIntegerSchema } from "./common/serialization";

/**
 * Manager approval at the till (SDK 0.71, copied from Modar). A cashier asks for approval when they go over
 * the business's instant-discount limit (`cashierDiscountLimitPercent`) or when returns need approval
 * (`requireRefundApproval`). A manager types their POS username and override password on the till; the
 * API checks it and answers with a one-use approval id, valid for 10 minutes, which the sale
 * (`approvalId`) or return (`approvalId`) then sends. Five wrong tries on a till lock it for 10 minutes.
 */
export const PosApprovalKindSchema = z.enum(["discount", "refund"]);
export type PosApprovalKind = z.infer<typeof PosApprovalKindSchema>;

export const PosApprovalRequestSchema = z.strictObject({
  registerId: z.uuid(),
  kind: PosApprovalKindSchema,
  username: z.string().trim().min(1).max(100),
  /** The approver's override password, or (SDK 0.79) the PIN they sign in to the till with. Send one. */
  password: z.string().min(1).max(500).optional(),
  pin: z
    .string()
    .regex(/^\d{4,200}$/u)
    .optional(),
  /** SDK 0.79: the discount being approved. The sale is refused if its discount ends up bigger. */
  amountMinor: NonNegativeIntegerSchema.optional(),
});
export type PosApprovalRequest = z.infer<typeof PosApprovalRequestSchema>;

export const PosApprovalResponseSchema = z.object({
  approvalId: z.uuid(),
  approverName: z.string().nullable(),
  expiresAt: IsoDateTimeSchema,
});
export type PosApprovalResponse = z.infer<typeof PosApprovalResponseSchema>;

/** SDK 0.79: who may approve on a till, so the cashier picks a name (never the cashier themself). */
export const PosApproverSchema = z.object({
  username: z.string(),
  displayName: z.string(),
  kinds: z.array(PosApprovalKindSchema),
  hasPin: z.boolean(),
  hasPassword: z.boolean(),
});
export type PosApprover = z.infer<typeof PosApproverSchema>;
export const PosApproverListResponseSchema = z.object({ items: z.array(PosApproverSchema) });
export type PosApproverListResponse = z.infer<typeof PosApproverListResponseSchema>;
