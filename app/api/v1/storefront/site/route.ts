import { StorefrontSiteSchema } from "../../../../../src/contracts";
import { publicOptionsResponse, runPublicRoute } from "../../../../../src/http/public-route";
import { getManagementApiBoundary } from "../../../../../src/management/server-management-boundary";

// PUBLIC: the shop this installation's website serves. These IDs are already public request context.
export async function GET(request: Request) {
  const boundary = getManagementApiBoundary();
  return runPublicRoute({
    request,
    responseSchema: StorefrontSiteSchema,
    handler: async () => ({ site: await boundary.businessSetupService.storefrontSite() }),
  });
}

export function OPTIONS(request: Request) {
  return publicOptionsResponse(request);
}
