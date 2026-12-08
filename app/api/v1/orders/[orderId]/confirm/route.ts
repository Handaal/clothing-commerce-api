import {
  ConfirmOrderRequestSchema,
  OrderDetailResponseSchema,
} from "../../../../../../src/contracts";
import {
  managementOptionsResponse,
  parseRequest,
  runTenantManagementWriteRoute,
} from "../../../../../../src/http/management-route";
import { OrderPathSchema } from "../../../../../../src/management/request";
import { getManagementApiBoundary } from "../../../../../../src/management/server-management-boundary";

/**
 * Staff confirmed an ONLINE order with the customer (Idempotency-Key required; a repeat is a harmless
 * replay). Required before anything ships. Returns the refreshed order detail.
 */
export async function POST(request: Request, { params }: { params: Promise<{ orderId: string }> }) {
  const boundary = getManagementApiBoundary();
  return runTenantManagementWriteRoute({
    request,
    contextResolver: boundary.contextResolver,
    requestSchema: ConfirmOrderRequestSchema,
    responseSchema: OrderDetailResponseSchema,
    handler: async ({ context }) => {
      const { orderId } = parseRequest(OrderPathSchema, await params);
      return boundary.onlineOrderOperationsService.confirm(context, orderId);
    },
  });
}

export function OPTIONS(request: Request) {
  return managementOptionsResponse(request);
}
