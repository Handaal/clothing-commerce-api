import { AccountDoneSchema, ChangePasswordRequestSchema } from "../../../../../src/contracts";
import {
  managementOptionsResponse,
  runTenantManagementBodyRoute,
  POS_CREDENTIAL_MAX_BODY_BYTES,
} from "../../../../../src/http/management-route";
import { getManagementApiBoundary } from "../../../../../src/management/server-management-boundary";

/** Change the caller's own password. Their other phones are signed out; this one stays. */
export async function POST(request: Request) {
  const boundary = getManagementApiBoundary();
  return runTenantManagementBodyRoute({
    request,
    contextResolver: boundary.contextResolver,
    requestSchema: ChangePasswordRequestSchema,
    responseSchema: AccountDoneSchema,
    maxBodyBytes: POS_CREDENTIAL_MAX_BODY_BYTES,
    handler: async ({ context, body }) =>
      boundary.accountService.changeOwnPassword(context, request, body),
  });
}

export function OPTIONS(request: Request) {
  return managementOptionsResponse(request);
}
