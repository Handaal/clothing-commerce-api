import { SignInPinResetRequestSchema, AccountDoneSchema } from "../../../../../src/contracts";
import {
  managementOptionsResponse,
  runPublicBodyRoute,
  POS_CREDENTIAL_MAX_BODY_BYTES,
} from "../../../../../src/http/management-route";
import { getManagementApiBoundary } from "../../../../../src/management/server-management-boundary";

/** Forgotten till PIN (ADR-049): a manager at the till sets a new one with their own username + PIN. */
export async function POST(request: Request) {
  return runPublicBodyRoute({
    request,
    requestSchema: SignInPinResetRequestSchema,
    responseSchema: AccountDoneSchema,
    maxBodyBytes: POS_CREDENTIAL_MAX_BODY_BYTES,
    handler: ({ body }) => getManagementApiBoundary().posAuthService.resetPinAtSignIn(body),
  });
}

export function OPTIONS(request: Request) {
  return managementOptionsResponse(request);
}
