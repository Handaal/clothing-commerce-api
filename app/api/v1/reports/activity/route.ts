import { ActivityReportResponseSchema } from "../../../../../src/contracts";
import {
  managementOptionsResponse,
  parseRequest,
  runTenantManagementRoute,
} from "../../../../../src/http/management-route";
import { ActivityQuerySchema } from "../../../../../src/shop-operations/request";
import { getManagementApiBoundary } from "../../../../../src/management/server-management-boundary";

// SDK 0.79: who did what (money, stock, prices, staff, settings), newest first.
export async function GET(request: Request) {
  const boundary = getManagementApiBoundary();
  return runTenantManagementRoute({
    request,
    contextResolver: boundary.contextResolver,
    responseSchema: ActivityReportResponseSchema,
    handler: (context) =>
      boundary.shopOperationsService.activity(
        context,
        parseRequest(ActivityQuerySchema, Object.fromEntries(new URL(request.url).searchParams)),
      ),
  });
}

export function OPTIONS(request: Request) {
  return managementOptionsResponse(request);
}
