const errors = {
  SETUP_NOT_CONFIGURED: [503, "This server has no setup code yet. Ask whoever installed it."],
  INVALID_SETUP_CODE: [403, "The setup code is not correct."],
  BUSINESS_SETUP_COMPLETED: [409, "The business has already been created. Sign in to continue."],
  IDEMPOTENCY_CONFLICT: [409, "This request key was already used with different business details."],
  INVALID_BUSINESS_SETUP: [422, "The business details are not valid."],
} as const;
export class BusinessSetupError extends Error {
  readonly httpStatus: number;
  constructor(readonly code: keyof typeof errors) {
    super(errors[code][1]);
    this.name = "BusinessSetupError";
    this.httpStatus = errors[code][0];
  }
}
export function businessSetupDatabaseError(error: { code?: string }): Error {
  switch (error.code) {
    case "OB409":
      return new BusinessSetupError("BUSINESS_SETUP_COMPLETED");
    case "ID409":
      return new BusinessSetupError("IDEMPOTENCY_CONFLICT");
    case "22023":
      return new BusinessSetupError("INVALID_BUSINESS_SETUP");
    default:
      return new Error("Business setup could not be saved.", { cause: error });
  }
}
