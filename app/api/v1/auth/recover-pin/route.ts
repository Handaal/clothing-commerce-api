import { PinRecoverRequestSchema, RecoveryCodeSchema } from "../../../../../src/contracts";
import {
  managementOptionsResponse,
  runPublicBodyRoute,
  POS_CREDENTIAL_MAX_BODY_BYTES,
} from "../../../../../src/http/management-route";
import { getManagementApiBoundary } from "../../../../../src/management/server-management-boundary";

/** Forgotten till PIN (ADR-049): the recovery code sets a new PIN and is replaced by a new code, shown once. */
export async function POST(request: Request) {
  return runPublicBodyRoute({
    request,
    requestSchema: PinRecoverRequestSchema,
    responseSchema: RecoveryCodeSchema,
    maxBodyBytes: POS_CREDENTIAL_MAX_BODY_BYTES,
    handler: ({ body }) => getManagementApiBoundary().accountService.recoverPin(body),
  });
}

export function OPTIONS(request: Request) {
  return managementOptionsResponse(request);
}
