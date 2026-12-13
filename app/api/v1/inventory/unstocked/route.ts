import { UnstockedVariantsResponseSchema } from "../../../../../src/contracts";
import {
  managementOptionsResponse,
  parseRequest,
  runTenantManagementRoute,
} from "../../../../../src/http/management-route";
import { UnstockedQuerySchema } from "../../../../../src/shop-operations/request";
import { getManagementApiBoundary } from "../../../../../src/management/server-management-boundary";

// SDK 0.79: active sizes that never had stock at the location, so a new product can be received.
export async function GET(request: Request) {
  const boundary = getManagementApiBoundary();
  return runTenantManagementRoute({
    request,
    contextResolver: boundary.contextResolver,
    responseSchema: UnstockedVariantsResponseSchema,
    handler: (context) =>
      boundary.shopOperationsService.unstocked(
        context,
        parseRequest(UnstockedQuerySchema, Object.fromEntries(new URL(request.url).searchParams)),
      ),
  });
}

export function OPTIONS(request: Request) {
  return managementOptionsResponse(request);
}
