import { z } from "zod";
import {
  CurrencySchema,
  IsoDateTimeSchema,
  NonNegativeIntegerSchema,
  SafeIntegerSchema,
} from "./common/serialization";
import { ReportPeriodSchema } from "./management/reporting";

/**
 * Till cash drawer shifts (SDK 0.69). The cashier counts the drawer when a shift starts and again when
 * it ends. The shift id and times come from the till, so a till that was offline sends them later; the
 * same request again is answered with the same shift (exact replay), a different one is a conflict.
 *
 * Expected cash = opening count + cash kept from this till's sales during the shift + cash taken here
 * for customer balances − cash handed back here for returns. Difference = counted − expected
 * (positive: over, negative: short). Both are worked out when read, so late offline sales still count.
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

export const CashShiftSchema = z.object({
  id: z.uuid(),
  registerId: z.uuid(),
  registerName: z.string(),
  branchId: z.uuid(),
  branchName: z.string(),
  currency: CurrencySchema,
  status: CashShiftStatusSchema,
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
  /** Cash kept from this till's sales during the shift (after change). */
  cashSalesMinor: NonNegativeIntegerSchema,
  cashSaleCount: NonNegativeIntegerSchema,
  /** Cash taken at this till toward customer balances. */
  cashCustomerPaymentsMinor: NonNegativeIntegerSchema,
  /** Cash handed back at this till for returns. */
  cashRefundsMinor: NonNegativeIntegerSchema,
  expectedCashMinor: SafeIntegerSchema,
  /** counted − expected; null when the drawer was not counted. */
  differenceMinor: SafeIntegerSchema.nullable(),
});
export type CashShift = z.infer<typeof CashShiftSchema>;

export const CurrentCashShiftResponseSchema = z.object({ shift: CashShiftSchema.nullable() });
export type CurrentCashShiftResponse = z.infer<typeof CurrentCashShiftResponseSchema>;

export const CashShiftReportResponseSchema = z.object({
  period: ReportPeriodSchema,
  shifts: z.array(CashShiftSchema),
});
export type CashShiftReportResponse = z.infer<typeof CashShiftReportResponseSchema>;
