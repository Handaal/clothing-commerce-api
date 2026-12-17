import { AdvanceStaffListResponseSchema } from "../../../../../../src/contracts";
import {
  managementOptionsResponse,
  runTenantManagementRoute,
} from "../../../../../../src/http/management-route";
import { getManagementApiBoundary } from "../../../../../../src/management/server-management-boundary";

// SDK 0.86: who can get a staff advance (سلفة) from this till's drawer; names only, authorized like the drawer.
export async function GET(request: Request) {
  const boundary = getManagementApiBoundary();
  return runTenantManagementRoute({
    request,
    contextResolver: boundary.contextResolver,
    responseSchema: AdvanceStaffListResponseSchema,
    handler: (context) => {
      const query = new URL(request.url).searchParams;
      return boundary.cashShiftService.advanceStaff(context, query.get("registerId") ?? "");
    },
  });
}

export function OPTIONS(request: Request) {
  return managementOptionsResponse(request);
}
