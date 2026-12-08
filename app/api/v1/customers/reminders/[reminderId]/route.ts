import { z } from "zod";
import {
  CustomerReminderSchema,
  DeleteCustomerReminderResponseSchema,
  UpdateCustomerReminderRequestSchema,
} from "../../../../../../src/contracts";
import {
  managementOptionsResponse,
  parseRequest,
  runTenantManagementWriteRoute,
} from "../../../../../../src/http/management-route";
import { getManagementApiBoundary } from "../../../../../../src/management/server-management-boundary";

const ReminderPathSchema = z.object({ reminderId: z.string().uuid() });

type RouteContext = { params: Promise<{ reminderId: string }> };

export async function PATCH(request: Request, route: RouteContext) {
  const boundary = getManagementApiBoundary();
  return runTenantManagementWriteRoute({
    request,
    contextResolver: boundary.contextResolver,
    requestSchema: UpdateCustomerReminderRequestSchema,
    responseSchema: CustomerReminderSchema,
    handler: async ({ context, body, idempotencyKey }) =>
      boundary.customersArService.updateReminder(
        context,
        parseRequest(ReminderPathSchema, await route.params).reminderId,
        idempotencyKey,
        body,
      ),
  });
}

export async function DELETE(request: Request, route: RouteContext) {
  const boundary = getManagementApiBoundary();
  return runTenantManagementWriteRoute({
    request,
    contextResolver: boundary.contextResolver,
    requestSchema: z.object({}).strict(),
    responseSchema: DeleteCustomerReminderResponseSchema,
    handler: async ({ context, idempotencyKey }) =>
      boundary.customersArService.deleteReminder(
        context,
        parseRequest(ReminderPathSchema, await route.params).reminderId,
        idempotencyKey,
      ),
  });
}

export function OPTIONS(request: Request) {
  return managementOptionsResponse(request);
}
