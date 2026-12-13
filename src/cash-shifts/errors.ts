const errors = {
  INVALID_CASH_SHIFT: [422, "The cash drawer request is not valid."],
  CASH_SHIFT_NOT_FOUND: [404, "The cash drawer shift does not exist on this till."],
  CASH_SHIFT_CONFLICT: [409, "This cash drawer shift was already recorded with different figures."],
  CASH_OUT_EXCEEDS_DRAWER: [422, "The drawer does not hold that much cash."],
  REGISTER_NOT_FOUND: [404, "The requested till does not exist."],
} as const;

export type CashShiftErrorCode = keyof typeof errors;

export class CashShiftError extends Error {
  readonly httpStatus: number;
  constructor(readonly code: CashShiftErrorCode) {
    super(errors[code][1]);
    this.name = "CashShiftError";
    this.httpStatus = errors[code][0];
  }
}

export function cashShiftDatabaseError(error: { code?: string }) {
  switch (error.code) {
    case "CS404":
      return new CashShiftError("CASH_SHIFT_NOT_FOUND");
    case "CS410":
      return new CashShiftError("CASH_OUT_EXCEEDS_DRAWER");
    case "CS409":
      return new CashShiftError("CASH_SHIFT_CONFLICT");
    case "CS422":
    case "22004":
    case "22023":
    case "23503":
    case "23514":
      return new CashShiftError("INVALID_CASH_SHIFT");
    case "23505":
      return new CashShiftError("CASH_SHIFT_CONFLICT");
    default:
      return new Error("An unexpected cash drawer persistence error occurred.");
  }
}
