export type PosAuthErrorCode =
  // Collapsed single failure for unknown username OR wrong PIN — the transport never distinguishes them.
  | "INVALID_CREDENTIALS"
  | "ACCOUNT_LOCKED"
  // The pos_pin provider is dormant because POS_AUTH_SIGNING_KEY is unset on this deployment.
  | "POS_AUTH_NOT_CONFIGURED"
  | "POS_LOGIN_NOT_FOUND"
  | "POS_LOGIN_ESCALATION_DENIED"
  // ADR-043: demoting/deactivating the last active POS admin of a tenant (SQLSTATE ST414).
  | "LAST_POS_ADMIN"
  // Cashier/manager change with no suitable server role to move to (SQLSTATE ST415).
  | "POS_ROLE_UNAVAILABLE"
  // Creating an account with the Owner role without being an owner (SQLSTATE ST416).
  | "OWNER_REQUIRED"
  // Giving a sign-in to someone who has one, or to someone who is not active (SQLSTATE ST409).
  | "POS_LOGIN_EXISTS"
  // Another person already uses the username (SQLSTATE 23505).
  | "POS_USERNAME_TAKEN"
  | "IDEMPOTENCY_CONFLICT"
  // ADR-049: the person approving a PIN reset at the sign-in screen may not manage staff.
  | "MANAGER_REQUIRED";

const status: Record<PosAuthErrorCode, 401 | 403 | 404 | 409 | 429 | 503> = {
  INVALID_CREDENTIALS: 401,
  ACCOUNT_LOCKED: 429,
  POS_AUTH_NOT_CONFIGURED: 503,
  POS_LOGIN_NOT_FOUND: 404,
  POS_LOGIN_ESCALATION_DENIED: 403,
  LAST_POS_ADMIN: 409,
  POS_ROLE_UNAVAILABLE: 409,
  OWNER_REQUIRED: 403,
  POS_LOGIN_EXISTS: 409,
  POS_USERNAME_TAKEN: 409,
  IDEMPOTENCY_CONFLICT: 409,
  MANAGER_REQUIRED: 403,
};

const message: Record<PosAuthErrorCode, string> = {
  INVALID_CREDENTIALS: "The username or PIN is incorrect.",
  ACCOUNT_LOCKED: "Too many failed attempts. Try again shortly.",
  POS_AUTH_NOT_CONFIGURED: "POS-native sign-in is not configured on this server.",
  POS_LOGIN_NOT_FOUND: "The POS login does not exist.",
  POS_LOGIN_ESCALATION_DENIED: "This change would affect permissions the caller does not hold.",
  LAST_POS_ADMIN: "The change would leave the business without an active POS administrator.",
  POS_ROLE_UNAVAILABLE: "There is no suitable role to move this person to.",
  OWNER_REQUIRED: "Only an owner can do this.",
  POS_LOGIN_EXISTS: "This person already has a sign-in, or is no longer active.",
  POS_USERNAME_TAKEN: "That username is already in use.",
  IDEMPOTENCY_CONFLICT: "The request key was reused with a different payload.",
  MANAGER_REQUIRED: "Only a manager can set a new PIN.",
};

export class PosAuthError extends Error {
  readonly httpStatus: 401 | 403 | 404 | 409 | 429 | 503;
  constructor(readonly code: PosAuthErrorCode) {
    super(message[code]);
    this.name = "PosAuthError";
    this.httpStatus = status[code];
  }
}

/** Map a database error to a typed PosAuthError, mirroring the SQLSTATE codes the RPCs raise. */
export function posAuthDatabaseError(error: { code?: string; message?: string }): PosAuthError {
  switch (error.code) {
    case "ST404":
      return new PosAuthError("POS_LOGIN_NOT_FOUND");
    case "ST403":
      return new PosAuthError("POS_LOGIN_ESCALATION_DENIED");
    case "ST409":
      return new PosAuthError("POS_LOGIN_EXISTS");
    case "23505":
      return new PosAuthError("POS_USERNAME_TAKEN");
    case "ST412": // The last person who can manage staff.
    case "ST414":
      return new PosAuthError("LAST_POS_ADMIN");
    case "ST415":
      return new PosAuthError("POS_ROLE_UNAVAILABLE");
    case "ST416":
      return new PosAuthError("OWNER_REQUIRED");
    case "ID409":
      // begin_command raises ID409 when a key is reused with a different intent.
      return new PosAuthError("IDEMPOTENCY_CONFLICT");
    default:
      throw Object.assign(new Error(error.message ?? "POS auth database error"), { cause: error });
  }
}
