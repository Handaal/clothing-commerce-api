import { AddPosLoginRequestSchema, StaffDetailSchema } from "../../../../../../../src/contracts";
import {
  managementOptionsResponse,
  parseRequest,
  POS_CREDENTIAL_MAX_BODY_BYTES,
  runTenantManagementWriteRoute,
} from "../../../../../../../src/http/management-route";
import { StaffPathSchema } from "../../../../../../../src/staff/request";
import { getManagementApiBoundary } from "../../../../../../../src/management/server-management-boundary";

type RouteContext = { params: Promise<{ membershipId: string }> };

// SDK 0.79: a till sign-in for someone already on the team. Requires tenant-wide staff.manage.
export async function POST(request: Request, route: RouteContext) {
  const boundary = getManagementApiBoundary();
  return runTenantManagementWriteRoute({
    request,
    contextResolver: boundary.contextResolver,
    requestSchema: AddPosLoginRequestSchema,
    maxBodyBytes: POS_CREDENTIAL_MAX_BODY_BYTES,
    responseSchema: StaffDetailSchema,
    handler: async ({ context, body, idempotencyKey }) =>
      boundary.posAuthService.addLogin(
        context,
        parseRequest(StaffPathSchema, await route.params).membershipId,
        idempotencyKey,
        body,
      ),
  });
}

export function OPTIONS(request: Request) {
  return managementOptionsResponse(request);
}
