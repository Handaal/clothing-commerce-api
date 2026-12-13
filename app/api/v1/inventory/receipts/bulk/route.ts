import {
  ReceiveManyRequestSchema,
  ReceiveManyResponseSchema,
} from "../../../../../../src/contracts";
import {
  managementOptionsResponse,
  runTenantManagementWriteRoute,
} from "../../../../../../src/http/management-route";
import { getManagementApiBoundary } from "../../../../../../src/management/server-management-boundary";

// SDK 0.79: receive every size of a delivery at once.
export async function POST(request: Request) {
  const boundary = getManagementApiBoundary();
  return runTenantManagementWriteRoute({
    request,
    contextResolver: boundary.contextResolver,
    requestSchema: ReceiveManyRequestSchema,
    responseSchema: ReceiveManyResponseSchema,
    handler: async ({ context, body, idempotencyKey }) =>
      boundary.inventoryService.receiveMany(context, body, idempotencyKey),
  });
}

export function OPTIONS(request: Request) {
  return managementOptionsResponse(request);
}
