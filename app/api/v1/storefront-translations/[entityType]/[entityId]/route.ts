import {
  UpdateStorefrontTranslationRequestSchema,
  UpdateStorefrontTranslationResponseSchema,
} from "../../../../../../src/contracts";
import {
  managementOptionsResponse,
  runTenantManagementWriteRoute,
} from "../../../../../../src/http/management-route";
import { getManagementApiBoundary } from "../../../../../../src/management/server-management-boundary";

// SDK 0.73: replace one product/category/collection/vendor/promotion's Arabic text, or the home hero's
// ("home", any id: the tenant's own). All-blank fields remove it. catalog.author; keyed for retries.
export async function PUT(
  request: Request,
  { params }: { params: Promise<{ entityType: string; entityId: string }> },
) {
  const boundary = getManagementApiBoundary();
  return runTenantManagementWriteRoute({
    request,
    contextResolver: boundary.contextResolver,
    requestSchema: UpdateStorefrontTranslationRequestSchema,
    responseSchema: UpdateStorefrontTranslationResponseSchema,
    handler: async ({ context, body }) => {
      const { entityType, entityId } = await params;
      return boundary.merchandisingService.updateStorefrontTranslation(
        context,
        entityType,
        entityId,
        body,
      );
    },
  });
}

export function OPTIONS(request: Request) {
  return managementOptionsResponse(request);
}
