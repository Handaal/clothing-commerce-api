import {
  CreateCustomerReminderRequestSchema,
  CustomerReminderSchema,
  CustomerRemindersResponseSchema,
} from "../../../../../src/contracts";
import {
  managementOptionsResponse,
  runTenantManagementRoute,
  runTenantManagementWriteRoute,
} from "../../../../../src/http/management-route";
import { getManagementApiBoundary } from "../../../../../src/management/server-management-boundary";

export async function GET(request: Request) {
  const boundary = getManagementApiBoundary();
  return runTenantManagementRoute({
    request,
    contextResolver: boundary.contextResolver,
    responseSchema: CustomerRemindersResponseSchema,
    handler: (context) =>
      boundary.customersArService.reminders(
        context,
        Object.fromEntries(new URL(request.url).searchParams),
      ),
  });
}

export async function POST(request: Request) {
  const boundary = getManagementApiBoundary();
  return runTenantManagementWriteRoute({
    request,
    contextResolver: boundary.contextResolver,
    requestSchema: CreateCustomerReminderRequestSchema,
    responseSchema: CustomerReminderSchema,
    handler: ({ context, body, idempotencyKey }) =>
      boundary.customersArService.createReminder(context, idempotencyKey, body),
  });
}

export function OPTIONS(request: Request) {
  return managementOptionsResponse(request);
}
