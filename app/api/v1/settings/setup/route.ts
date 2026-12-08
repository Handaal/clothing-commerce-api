import { ShopSetupSchema } from "../../../../../src/contracts/management/shop-setup";
import {
  runTenantManagementRoute,
  managementOptionsResponse,
} from "../../../../../src/http/management-route";
import { getManagementApiBoundary } from "../../../../../src/management/server-management-boundary";
export async function GET(request: Request) {
  const boundary = getManagementApiBoundary();
  return runTenantManagementRoute({
    request,
    contextResolver: boundary.contextResolver,
    responseSchema: ShopSetupSchema,
    handler: (context) => boundary.shopSetupService.get(context),
  });
}
export function OPTIONS(request: Request) {
  return managementOptionsResponse(request);
}
