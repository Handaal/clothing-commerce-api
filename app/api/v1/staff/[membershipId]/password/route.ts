import { AccountDoneSchema, SetMemberPasswordRequestSchema } from "../../../../../../src/contracts";
import {
  managementOptionsResponse,
  runTenantManagementBodyRoute,
  POS_CREDENTIAL_MAX_BODY_BYTES,
  parseRequest,
} from "../../../../../../src/http/management-route";
import { getManagementApiBoundary } from "../../../../../../src/management/server-management-boundary";
import { StaffPathSchema } from "../../../../../../src/staff/request";

type RouteContext = { params: Promise<{ membershipId: string }> };

/** Give, reset or (null) remove a team member's Admin Mobile password. Requires staff.manage. */
export async function PUT(request: Request, route: RouteContext) {
  const boundary = getManagementApiBoundary();
  return runTenantManagementBodyRoute({
    request,
    contextResolver: boundary.contextResolver,
    requestSchema: SetMemberPasswordRequestSchema,
    responseSchema: AccountDoneSchema,
    maxBodyBytes: POS_CREDENTIAL_MAX_BODY_BYTES,
    handler: async ({ context, body }) =>
      boundary.accountService.setMemberPassword(
        context,
        parseRequest(StaffPathSchema, await route.params).membershipId,
        body,
      ),
  });
}

export function OPTIONS(request: Request) {
  return managementOptionsResponse(request);
}
