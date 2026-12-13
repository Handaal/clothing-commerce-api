import {
  OrderDetailResponseSchema,
  SetOrderShipmentRequestSchema,
} from "../../../../../../src/contracts";
import {
  managementOptionsResponse,
  parseRequest,
  runTenantManagementBodyRoute,
} from "../../../../../../src/http/management-route";
import { OrderPathSchema } from "../../../../../../src/management/request";
import { getManagementApiBoundary } from "../../../../../../src/management/server-management-boundary";

type RouteContext = { params: Promise<{ orderId: string }> };

// SDK 0.79: the courier and tracking number shown to staff and to the customer.
export async function PUT(request: Request, route: RouteContext) {
  const boundary = getManagementApiBoundary();
  return runTenantManagementBodyRoute({
    request,
    contextResolver: boundary.contextResolver,
    requestSchema: SetOrderShipmentRequestSchema,
    responseSchema: OrderDetailResponseSchema,
    handler: async ({ context, body }) =>
      boundary.shopOperationsService.setShipment(
        context,
        parseRequest(OrderPathSchema, await route.params).orderId,
        body,
      ),
  });
}

export function OPTIONS(request: Request) {
  return managementOptionsResponse(request);
}
