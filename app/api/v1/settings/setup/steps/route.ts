import {
  ShopSetupSchema,
  SaveShopSetupStepRequestSchema,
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
    requestSchema: SaveShopSetupStepRequestSchema,
    responseSchema: ShopSetupSchema,
    maxBodyBytes: 8192,
    handler: ({ context, body, idempotencyKey }) =>
      boundary.shopSetupService.save(context, idempotencyKey, body),
  });
}
export function OPTIONS(request: Request) {
  return managementOptionsResponse(request);
}
