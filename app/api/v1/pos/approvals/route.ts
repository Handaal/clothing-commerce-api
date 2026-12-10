import { PosApprovalRequestSchema, PosApprovalResponseSchema } from "../../../../../src/contracts";
import {
  managementOptionsResponse,
  runTenantManagementBodyRoute,
} from "../../../../../src/http/management-route";
import { getManagementApiBoundary } from "../../../../../src/management/server-management-boundary";

// SDK 0.71: a manager approves an over-limit discount or a return at the till (username + override password).
export async function POST(request: Request) {
  const boundary = getManagementApiBoundary();
  return runTenantManagementBodyRoute({
    request,
    contextResolver: boundary.contextResolver,
    requestSchema: PosApprovalRequestSchema,
    responseSchema: PosApprovalResponseSchema,
    handler: ({ context, body }) => boundary.posApprovalService.request(context, body),
  });
}

export function OPTIONS(request: Request) {
  return managementOptionsResponse(request);
}
