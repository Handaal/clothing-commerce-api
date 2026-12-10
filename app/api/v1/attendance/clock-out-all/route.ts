import { ClockOutAllRequestSchema, ClockOutAllResponseSchema } from "../../../../../src/contracts";
import {
  managementOptionsResponse,
  runTenantManagementBodyRoute,
} from "../../../../../src/http/management-route";
import { getManagementApiBoundary } from "../../../../../src/management/server-management-boundary";

// SDK 0.71: clock out everyone still clocked in (the POS offers this when a shift closes).
export async function POST(request: Request) {
  const boundary = getManagementApiBoundary();
  return runTenantManagementBodyRoute({
    request,
    contextResolver: boundary.contextResolver,
    requestSchema: ClockOutAllRequestSchema,
    responseSchema: ClockOutAllResponseSchema,
    handler: ({ context, body }) => boundary.attendanceService.clockOutAll(context, body),
  });
}

export function OPTIONS(request: Request) {
  return managementOptionsResponse(request);
}
