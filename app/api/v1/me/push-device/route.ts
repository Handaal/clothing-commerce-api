import {
  PushDeviceResponseSchema,
  RegisterPushDeviceRequestSchema,
  UnregisterPushDeviceRequestSchema,
} from "../../../../../src/contracts";
import {
  managementOptionsResponse,
  runTenantManagementBodyRoute,
} from "../../../../../src/http/management-route";
import { getManagementApiBoundary } from "../../../../../src/management/server-management-boundary";

/** SDK 0.76: this phone gets new-order alerts (members who can read orders). */
export async function PUT(request: Request) {
  const boundary = getManagementApiBoundary();
  return runTenantManagementBodyRoute({
    request,
    contextResolver: boundary.contextResolver,
    requestSchema: RegisterPushDeviceRequestSchema,
    responseSchema: PushDeviceResponseSchema,
    handler: async ({ context, body }) => boundary.pushDeviceService.register(context, body),
  });
}

/** SDK 0.76: stop new-order alerts on this phone (sign out). */
export async function DELETE(request: Request) {
  const boundary = getManagementApiBoundary();
  return runTenantManagementBodyRoute({
    request,
    contextResolver: boundary.contextResolver,
    requestSchema: UnregisterPushDeviceRequestSchema,
    responseSchema: PushDeviceResponseSchema,
    handler: async ({ context, body }) => boundary.pushDeviceService.unregister(context, body),
  });
}

export function OPTIONS(request: Request) {
  return managementOptionsResponse(request);
}
