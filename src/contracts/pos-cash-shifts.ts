import { z } from "zod";
import {
  CurrencySchema,
  IsoDateTimeSchema,
  NonNegativeIntegerSchema,
  SafeIntegerSchema,
} from "./common/serialization";
import { ReportPeriodSchema } from "./management/reporting";

/**
 * Cashier cash drawer shifts (SDK 0.69; per cashier and business day since 0.70). Each cashier counts the
 * drawer when their shift starts and again when it ends. The shift id and times come from the till, so a
 * till that was offline sends them later; the same request again is answered with the same shift (exact
 * replay), a different one is a conflict. A cashier has at most one open shift.
 *
 * Expected cash = opening count + cash the cashier kept from their POS sales during the shift + cash they
 * took at a till for customer balances − cash they handed back at a till for returns. Difference =
 * counted − expected (positive: over, negative: short). Both are worked out when read, so late offline
 * sales still count. A shift must end with its business day, or earlier when the business set a shift length
 * (SDK 0.80): still open after `endsAt`, it is `overdue`.
 *
 * SDK 0.71 (copied from Modar): a running `shiftNumber` per business; cash in / cash out during a shift
 * (`PUT /pos/cash-shifts/{shiftId}/movements/{movementId}`) counted in the expected cash; and a `summary`
 * of everything the cashier sold during the shift, printed when it ends.
 */

const NoteSchema = z.string().trim().min(1).max(500).nullable().optional();

export const CashShiftStatusSchema = z.enum(["open", "closed", "closed_without_count"]);
export type CashShiftStatus = z.infer<typeof CashShiftStatusSchema>;

export const OpenCashShiftRequestSchema = z.strictObject({
  registerId: z.uuid(),
  /** When the drawer was counted on the till (ISO 8601 UTC). */
  openedAt: IsoDateTimeSchema,
  openingCashMinor: NonNegativeIntegerSchema,
  /** The staff member who counted, when different from the signed-in caller (offline sign-in). */
  operatorMembershipId: z.uuid().optional(),
  note: NoteSchema,
});
export type OpenCashShiftRequest = z.infer<typeof OpenCashShiftRequestSchema>;

export const CloseCashShiftRequestSchema = z.strictObject({
  registerId: z.uuid(),
  closedAt: IsoDateTimeSchema,
  countedCashMinor: NonNegativeIntegerSchema,
  operatorMembershipId: z.uuid().optional(),
  note: NoteSchema,
});
export type CloseCashShiftRequest = z.infer<typeof CloseCashShiftRequestSchema>;

export const CashMovementKindSchema = z.enum(["in", "out"]);
export type CashMovementKind = z.infer<typeof CashMovementKindSchema>;

export const RecordCashMovementRequestSchema = z.strictObject({
  registerId: z.uuid(),
  kind: CashMovementKindSchema,
  amountMinor: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  /** Why the cash moved, e.g. "Paid the courier", "Took cash to the bank". */
  reason: z.string().trim().min(1).max(200),
  /** When it happened on the till (ISO 8601 UTC). */
  occurredAt: IsoDateTimeSchema,
  operatorMembershipId: z.uuid().optional(),
  /**
   * SDK 0.86: a staff advance (سلفة). With "out" the cash goes to this staff member and the same amount is
   * deducted from their pay for the period of the withdrawal; with "in" it is handed back (that deduction is
   * removed). Leave it out for every other move.
   */
  advanceForMembershipId: z.uuid().optional(),
});
export type RecordCashMovementRequest = z.infer<typeof RecordCashMovementRequestSchema>;

export const CashMovementSchema = z.object({
  id: z.uuid(),
  kind: CashMovementKindSchema,
  amountMinor: z.number().int().positive(),
  reason: z.string(),
  occurredAt: IsoDateTimeSchema,
  byName: z.string().nullable(),
});
export type CashMovement = z.infer<typeof CashMovementSchema>;

const MethodAmountSchema = z.object({ method: z.string(), amountMinor: SafeIntegerSchema });

/** What the cashier sold at the POS while the shift was open (every payment method). */
export const CashShiftSummarySchema = z.object({
  salesByMethod: z.array(MethodAmountSchema),
  salesTotalMinor: SafeIntegerSchema,
  refundsByMethod: z.array(MethodAmountSchema),
  refundsTotalMinor: SafeIntegerSchema,
  netSalesMinor: SafeIntegerSchema,
  discountsMinor: SafeIntegerSchema,
  saleCount: NonNegativeIntegerSchema,
  returnCount: NonNegativeIntegerSchema,
  itemsSold: NonNegativeIntegerSchema,
});
export type CashShiftSummary = z.infer<typeof CashShiftSummarySchema>;

export const CashShiftSchema = z.object({
  id: z.uuid(),
  /** Running number per business, given when the shift opens (SDK 0.71; older servers omit it). */
  shiftNumber: z.number().int().positive().optional(),
  /** The cashier the shift belongs to (who opened it). Older servers omit it. */
  cashierMembershipId: z.uuid().optional(),
  cashierName: z.string().nullable().optional(),
  /** The till the shift was opened on. */
  registerId: z.uuid(),
  registerName: z.string(),
  branchId: z.uuid(),
  branchName: z.string(),
  currency: CurrencySchema,
  status: CashShiftStatusSchema,
  /** End of the business day the shift started in. */
  businessDayEndsAt: IsoDateTimeSchema.optional(),
  /**
   * When the shift must be ended: its length (`shiftDurationHours`), never past its business day. Follows the
   * current settings (SDK 0.80; older servers omit it).
   */
  endsAt: IsoDateTimeSchema.optional(),
  /** Still open after `endsAt`. */
  overdue: z.boolean().default(false),
  openedAt: IsoDateTimeSchema,
  openedByMembershipId: z.uuid(),
  openedByName: z.string().nullable(),
  openingCashMinor: NonNegativeIntegerSchema,
  openingNote: z.string().nullable(),
  closedAt: IsoDateTimeSchema.nullable(),
  closedByMembershipId: z.uuid().nullable(),
  closedByName: z.string().nullable(),
  countedCashMinor: NonNegativeIntegerSchema.nullable(),
  closingNote: z.string().nullable(),
  /** Cash the cashier kept from their POS sales during the shift (after change). */
  cashSalesMinor: NonNegativeIntegerSchema,
  cashSaleCount: NonNegativeIntegerSchema,
  /** Cash the cashier took at a till toward customer balances. */
  cashCustomerPaymentsMinor: NonNegativeIntegerSchema,
  /** Cash the cashier handed back at a till for returns. */
  cashRefundsMinor: NonNegativeIntegerSchema,
  /** Cash put into / taken out of the drawer during the shift (SDK 0.71). */
  cashInMinor: NonNegativeIntegerSchema.default(0),
  cashOutMinor: NonNegativeIntegerSchema.default(0),
  movements: z.array(CashMovementSchema).default([]),
  summary: CashShiftSummarySchema.optional(),
  expectedCashMinor: SafeIntegerSchema,
  /** counted − expected; null when the drawer was not counted. */
  differenceMinor: SafeIntegerSchema.nullable(),
});
export type CashShift = z.infer<typeof CashShiftSchema>;

export const CurrentCashShiftResponseSchema = z.object({
  /** The cashier's open shift. */
  shift: CashShiftSchema.nullable(),
  /**
   * With no open shift: the shift the cashier already worked and ended in the current business day, on any
   * till (SDK 0.80). A till in a business with `oneShiftPerDay` does not start another one.
   */
  endedToday: CashShiftSchema.nullable().default(null),
});
export type CurrentCashShiftResponse = z.infer<typeof CurrentCashShiftResponseSchema>;

/** SDK 0.86: active staff, with or without a sign-in, who can get an advance from the till's drawer. */
export const AdvanceStaffListResponseSchema = z.object({
  items: z.array(z.object({ membershipId: z.uuid(), displayName: z.string().nullable() })),
});
export type AdvanceStaffListResponse = z.infer<typeof AdvanceStaffListResponseSchema>;

export const CashShiftReportResponseSchema = z.object({
  period: ReportPeriodSchema,
  shifts: z.array(CashShiftSchema),
});
export type CashShiftReportResponse = z.infer<typeof CashShiftReportResponseSchema>;
