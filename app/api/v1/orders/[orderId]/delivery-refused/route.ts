import {
  OrderDetailResponseSchema,
  RefuseDeliveryRequestSchema,
} from "../../../../../../src/contracts";
import {
  managementOptionsResponse,
  parseRequest,
  runTenantManagementBodyRoute,
} from "../../../../../../src/http/management-route";
import { OrderPathSchema } from "../../../../../../src/management/request";
import { getManagementApiBoundary } from "../../../../../../src/management/server-management-boundary";

type RouteContext = { params: Promise<{ orderId: string }> };

// SDK 0.79: the customer refused the parcel. Recording it twice changes nothing the second time.
export async function POST(request: Request, route: RouteContext) {
  const boundary = getManagementApiBoundary();
  return runTenantManagementBodyRoute({
    request,
    contextResolver: boundary.contextResolver,
    requestSchema: RefuseDeliveryRequestSchema,
    responseSchema: OrderDetailResponseSchema,
    handler: async ({ context, body }) =>
      boundary.shopOperationsService.refuseDelivery(
        context,
        parseRequest(OrderPathSchema, await route.params).orderId,
        body,
      ),
  });
}

export function OPTIONS(request: Request) {
  return managementOptionsResponse(request);
}
