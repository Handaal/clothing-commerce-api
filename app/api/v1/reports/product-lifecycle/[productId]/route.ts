import { ProductLifecycleResponseSchema } from "../../../../../../src/contracts";
import {
  managementOptionsResponse,
  parseRequest,
  runTenantManagementRoute,
} from "../../../../../../src/http/management-route";
import { ProductLifecycleQuerySchema } from "../../../../../../src/reporting/request";
import { getManagementApiBoundary } from "../../../../../../src/management/server-management-boundary";

type RouteContext = { params: Promise<{ productId: string }> };

/** Everything that happened to one product, newest first. Requires reports.read. */
export async function GET(request: Request, route: RouteContext) {
  const boundary = getManagementApiBoundary();
  const { productId } = await route.params;
  return runTenantManagementRoute({
    request,
    contextResolver: boundary.contextResolver,
    responseSchema: ProductLifecycleResponseSchema,
    handler: (context) =>
      boundary.reportingService.productLifecycle(
        context,
        parseRequest(ProductLifecycleQuerySchema, {
          ...Object.fromEntries(new URL(request.url).searchParams),
          productId,
        }),
      ),
  });
}

export function OPTIONS(request: Request) {
  return managementOptionsResponse(request);
}
