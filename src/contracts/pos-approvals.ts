import { z } from "zod";
import { IsoDateTimeSchema } from "./common/serialization";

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
  password: z.string().min(1).max(500),
});
export type PosApprovalRequest = z.infer<typeof PosApprovalRequestSchema>;

export const PosApprovalResponseSchema = z.object({
  approvalId: z.uuid(),
  approverName: z.string().nullable(),
  expiresAt: IsoDateTimeSchema,
});
export type PosApprovalResponse = z.infer<typeof PosApprovalResponseSchema>;
