import { CurrentCashShiftResponseSchema } from "../../../../../../src/contracts";
import {
  managementOptionsResponse,
  runTenantManagementRoute,
} from "../../../../../../src/http/management-route";
import { getManagementApiBoundary } from "../../../../../../src/management/server-management-boundary";

export async function GET(request: Request) {
  const boundary = getManagementApiBoundary();
  return runTenantManagementRoute({
    request,
    contextResolver: boundary.contextResolver,
    responseSchema: CurrentCashShiftResponseSchema,
    handler: (context) => {
      const query = new URL(request.url).searchParams;
      return boundary.cashShiftService.current(
        context,
        query.get("registerId") ?? "",
        query.get("cashierMembershipId"),
      );
    },
  });
}

export function OPTIONS(request: Request) {
  return managementOptionsResponse(request);
}
