const errors = {
  // Unknown username and wrong password are deliberately indistinguishable.
  INVALID_CREDENTIALS: [401, "The username or password is incorrect."],
  INVALID_RECOVERY_CODE: [401, "The username or recovery code is incorrect."],
  ACCOUNT_LOCKED: [429, "Too many failed attempts. Try again shortly."],
  // 422, not 401: the caller is signed in, so the app must not sign them out.
  PASSWORD_INCORRECT: [422, "Your current password is incorrect."],
  WEAK_PASSWORD: [422, "The password must not contain the username."],
  CURRENT_PASSWORD_REQUIRED: [409, "Change your own password from your account instead."],
  ACCOUNT_NOT_FOUND: [404, "The account does not exist."],
  ACCOUNT_ESCALATION_DENIED: [403, "This account can do things you are not allowed to do."],
  OWNER_REQUIRED: [403, "Only an owner can do this."],
  // 422: the key was typed by a person who is not signed in; nothing about the account is revealed.
  RESCUE_KEY_INVALID: [
    422,
    "That rescue key does not fit this request. Ask Shifted for a new one.",
  ],
} as const;

export class AccountError extends Error {
  readonly httpStatus: number;
  constructor(readonly code: keyof typeof errors) {
    super(errors[code][1]);
    this.name = "AccountError";
    this.httpStatus = errors[code][0];
  }
}

export function accountDatabaseError(error: { code?: string }): Error {
  switch (error.code) {
    case "ST404":
      return new AccountError("ACCOUNT_NOT_FOUND");
    case "ST403":
      return new AccountError("ACCOUNT_ESCALATION_DENIED");
    case "ST416":
      return new AccountError("OWNER_REQUIRED");
    default:
      return new Error("An unexpected account persistence error occurred.", { cause: error });
  }
}
