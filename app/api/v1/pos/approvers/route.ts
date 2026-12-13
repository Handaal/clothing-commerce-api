import { PosApproverListResponseSchema } from "../../../../../src/contracts";
import {
  managementOptionsResponse,
  parseRequest,
  runTenantManagementRoute,
} from "../../../../../src/http/management-route";
import { RegisterQuerySchema } from "../../../../../src/shop-operations/request";
import { getManagementApiBoundary } from "../../../../../src/management/server-management-boundary";

// SDK 0.79: whose name a cashier can pick when an approval is needed.
export async function GET(request: Request) {
  const boundary = getManagementApiBoundary();
  return runTenantManagementRoute({
    request,
    contextResolver: boundary.contextResolver,
    responseSchema: PosApproverListResponseSchema,
    handler: (context) =>
      boundary.posApprovalService.approvers(
        context,
        parseRequest(RegisterQuerySchema, Object.fromEntries(new URL(request.url).searchParams))
          .registerId,
      ),
  });
}

export function OPTIONS(request: Request) {
  return managementOptionsResponse(request);
}
