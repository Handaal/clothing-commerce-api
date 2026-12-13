import { ExpenseListResponseSchema } from "../../../../src/contracts";
import {
  managementOptionsResponse,
  parseRequest,
  runTenantManagementRoute,
} from "../../../../src/http/management-route";
import { ExpenseQuerySchema } from "../../../../src/shop-operations/request";
import { getManagementApiBoundary } from "../../../../src/management/server-management-boundary";

// SDK 0.79: rent, electricity and other running costs of the shop.
export async function GET(request: Request) {
  const boundary = getManagementApiBoundary();
  return runTenantManagementRoute({
    request,
    contextResolver: boundary.contextResolver,
    responseSchema: ExpenseListResponseSchema,
    handler: (context) =>
      boundary.shopOperationsService.listExpenses(
        context,
        parseRequest(ExpenseQuerySchema, Object.fromEntries(new URL(request.url).searchParams)),
      ),
  });
}

export function OPTIONS(request: Request) {
  return managementOptionsResponse(request);
}
