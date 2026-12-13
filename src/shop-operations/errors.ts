const errors = {
  ORDER_NOT_FOUND: [404, "The requested order does not exist."],
  ORDER_NOT_ONLINE: [422, "Only website orders are delivered."],
  ORDER_NOT_SHIPPED: [409, "Nothing on this order has been shipped yet. Cancel it instead."],
  ORDER_CANCELLED: [409, "The order is already cancelled."],
  ORDER_ALREADY_PAID: [409, "The money for this order was collected. Record a return instead."],
  INVALID_REQUEST: [422, "The request is not valid."],
  EXPENSE_CONFLICT: [409, "This expense was already recorded with different details."],
  EXPENSE_NOT_FOUND: [404, "The expense does not exist."],
  REGISTER_NOT_FOUND: [404, "The requested till does not exist."],
} as const;
export type ShopOperationErrorCode = keyof typeof errors;

/** Mapped by the management runners (code + httpStatus). */
export class ShopOperationError extends Error {
  readonly httpStatus: number;
  constructor(readonly code: ShopOperationErrorCode) {
    super(errors[code][1]);
    this.name = "ShopOperationError";
    this.httpStatus = errors[code][0];
  }
}

const databaseCodes: Record<string, ShopOperationErrorCode> = {
  CD404: "ORDER_NOT_FOUND",
  CD409: "ORDER_CANCELLED",
  CD423: "ORDER_NOT_SHIPPED",
  CD424: "ORDER_NOT_ONLINE",
  CD425: "ORDER_ALREADY_PAID",
  ID409: "EXPENSE_CONFLICT",
  ST404: "REGISTER_NOT_FOUND",
  "22004": "INVALID_REQUEST",
  "22023": "INVALID_REQUEST",
  "22P02": "INVALID_REQUEST",
  "23514": "INVALID_REQUEST",
};

export function shopOperationDatabaseError(error: { code?: string }): Error {
  const code = error.code ? databaseCodes[error.code] : undefined;
  return code
    ? new ShopOperationError(code)
    : new Error("An unexpected shop operation persistence error occurred.");
}
