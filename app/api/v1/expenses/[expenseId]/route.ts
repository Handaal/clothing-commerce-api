import {
  ExpenseSchema,
  RecordExpenseRequestSchema,
  VoidExpenseResponseSchema,
} from "../../../../../src/contracts";
import {
  managementOptionsResponse,
  runTenantManagementBodyRoute,
  runTenantManagementRoute,
} from "../../../../../src/http/management-route";
import { getManagementApiBoundary } from "../../../../../src/management/server-management-boundary";

type RouteContext = { params: Promise<{ expenseId: string }> };

// The caller makes the id, so sending the same expense again never records it twice.
export async function PUT(request: Request, route: RouteContext) {
  const boundary = getManagementApiBoundary();
  return runTenantManagementBodyRoute({
    request,
    contextResolver: boundary.contextResolver,
    requestSchema: RecordExpenseRequestSchema,
    responseSchema: ExpenseSchema,
    handler: async ({ context, body }) =>
      boundary.shopOperationsService.recordExpense(context, (await route.params).expenseId, body),
  });
}

// Kept in the books as removed; it no longer counts.
export async function DELETE(request: Request, route: RouteContext) {
  const boundary = getManagementApiBoundary();
  return runTenantManagementRoute({
    request,
    contextResolver: boundary.contextResolver,

    responseSchema: VoidExpenseResponseSchema,
    handler: async (context) =>
      boundary.shopOperationsService.voidExpense(context, (await route.params).expenseId),
  });
}

export function OPTIONS(request: Request) {
  return managementOptionsResponse(request);
}
