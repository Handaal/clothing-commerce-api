import {
  ShopSetupSchema,
  CompleteShopSetupRequestSchema,
} from "../../../../../../src/contracts/management/shop-setup";
import {
  runTenantManagementWriteRoute,
  managementOptionsResponse,
} from "../../../../../../src/http/management-route";
import { getManagementApiBoundary } from "../../../../../../src/management/server-management-boundary";
export async function POST(request: Request) {
  const boundary = getManagementApiBoundary();
  return runTenantManagementWriteRoute({
    request,
    contextResolver: boundary.contextResolver,
    requestSchema: CompleteShopSetupRequestSchema,
    responseSchema: ShopSetupSchema,
    handler: ({ context, idempotencyKey }) =>
      boundary.shopSetupService.complete(context, idempotencyKey),
  });
}
export function OPTIONS(request: Request) {
  return managementOptionsResponse(request);
}
