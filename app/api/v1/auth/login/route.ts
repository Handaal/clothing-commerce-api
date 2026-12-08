import {
  AccountLoginRequestSchema,
  AccountLoginResponseSchema,
} from "../../../../../src/contracts";
import {
  managementOptionsResponse,
  runPublicBodyRoute,
  POS_CREDENTIAL_MAX_BODY_BYTES,
} from "../../../../../src/http/management-route";
import { getManagementApiBoundary } from "../../../../../src/management/server-management-boundary";

/** Admin Mobile sign-in with username + password. Public by nature; guesses are throttled per username. */
export async function POST(request: Request) {
  return runPublicBodyRoute({
    request,
    requestSchema: AccountLoginRequestSchema,
    responseSchema: AccountLoginResponseSchema,
    maxBodyBytes: POS_CREDENTIAL_MAX_BODY_BYTES,
    handler: ({ body }) => getManagementApiBoundary().accountService.login(body),
  });
}

export function OPTIONS(request: Request) {
  return managementOptionsResponse(request);
}
