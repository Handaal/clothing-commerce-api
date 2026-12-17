import { OwnerRescueRequestSchema, RecoveryCodeSchema } from "../../../../../src/contracts";
import {
  managementOptionsResponse,
  runPublicBodyRoute,
  POS_CREDENTIAL_MAX_BODY_BYTES,
} from "../../../../../src/http/management-route";
import { getManagementApiBoundary } from "../../../../../src/management/server-management-boundary";

/** Owner rescue (ADR-049): Shifted's signed rescue key sets a new PIN and a new recovery code. Works once. */
export async function POST(request: Request) {
  return runPublicBodyRoute({
    request,
    requestSchema: OwnerRescueRequestSchema,
    responseSchema: RecoveryCodeSchema,
    maxBodyBytes: POS_CREDENTIAL_MAX_BODY_BYTES,
    handler: ({ body }) => getManagementApiBoundary().accountService.ownerRescue(body),
  });
}

export function OPTIONS(request: Request) {
  return managementOptionsResponse(request);
}
