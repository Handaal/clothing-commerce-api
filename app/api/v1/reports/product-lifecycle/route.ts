import { ProductLifecycleListResponseSchema } from "../../../../../src/contracts";
import {
  managementOptionsResponse,
  parseRequest,
  runTenantManagementRoute,
} from "../../../../../src/http/management-route";
import { ProductLifecycleListQuerySchema } from "../../../../../src/reporting/request";
import { getManagementApiBoundary } from "../../../../../src/management/server-management-boundary";

/** Product lifecycle list: every product with current stock and units sold. Requires reports.read. */
export async function GET(request: Request) {
  const boundary = getManagementApiBoundary();
  return runTenantManagementRoute({
    request,
    contextResolver: boundary.contextResolver,
    responseSchema: ProductLifecycleListResponseSchema,
    handler: (context) =>
      boundary.reportingService.productLifecycleList(
        context,
        parseRequest(
          ProductLifecycleListQuerySchema,
          Object.fromEntries(new URL(request.url).searchParams),
        ),
      ),
  });
}

export function OPTIONS(request: Request) {
  return managementOptionsResponse(request);
}
