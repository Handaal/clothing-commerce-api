import { CreateRecoveryCodeRequestSchema, RecoveryCodeSchema } from "../../../../../src/contracts";
import {
  managementOptionsResponse,
  runTenantManagementBodyRoute,
  POS_CREDENTIAL_MAX_BODY_BYTES,
} from "../../../../../src/http/management-route";
import { getManagementApiBoundary } from "../../../../../src/management/server-management-boundary";

/** Issue a new single-use recovery code (shown once) and cancel the previous one. */
export async function POST(request: Request) {
  const boundary = getManagementApiBoundary();
  return runTenantManagementBodyRoute({
    request,
    contextResolver: boundary.contextResolver,
    requestSchema: CreateRecoveryCodeRequestSchema,
    responseSchema: RecoveryCodeSchema,
    maxBodyBytes: POS_CREDENTIAL_MAX_BODY_BYTES,
    handler: async ({ context, body }) => boundary.accountService.createRecoveryCode(context, body),
  });
}

export function OPTIONS(request: Request) {
  return managementOptionsResponse(request);
}
