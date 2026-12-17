import { OwnerRescueCodeRequestSchema, OwnerRescueCodeSchema } from "../../../../../src/contracts";
import {
  managementOptionsResponse,
  runPublicBodyRoute,
  POS_CREDENTIAL_MAX_BODY_BYTES,
} from "../../../../../src/http/management-route";
import { getManagementApiBoundary } from "../../../../../src/management/server-management-boundary";

/** Owner rescue (ADR-049): the request code the owner reads to Shifted. Every username gets one. */
export async function POST(request: Request) {
  return runPublicBodyRoute({
    request,
    requestSchema: OwnerRescueCodeRequestSchema,
    responseSchema: OwnerRescueCodeSchema,
    maxBodyBytes: POS_CREDENTIAL_MAX_BODY_BYTES,
    handler: ({ body }) => getManagementApiBoundary().accountService.ownerRescueCode(body),
  });
}

export function OPTIONS(request: Request) {
  return managementOptionsResponse(request);
}
