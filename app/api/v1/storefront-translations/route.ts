import { StorefrontTranslationListResponseSchema } from "../../../../src/contracts";
import {
  managementOptionsResponse,
  runTenantManagementRoute,
} from "../../../../src/http/management-route";
import { getManagementApiBoundary } from "../../../../src/management/server-management-boundary";

// SDK 0.73: every saved Arabic text of one entity type (?entityType=product|category|collection|
// vendor|promotion|home), for the Admin Mobile / POS editors. catalog.author tenant-wide.
export async function GET(request: Request) {
  const boundary = getManagementApiBoundary();
  return runTenantManagementRoute({
    request,
    contextResolver: boundary.contextResolver,
    responseSchema: StorefrontTranslationListResponseSchema,
    handler: (context) =>
      boundary.merchandisingService.listStorefrontTranslations(
        context,
        new URL(request.url).searchParams.get("entityType"),
      ),
  });
}

export function OPTIONS(request: Request) {
  return managementOptionsResponse(request);
}
