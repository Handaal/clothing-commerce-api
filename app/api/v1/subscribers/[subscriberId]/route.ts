import { RemoveSubscriberResponseSchema, SubscriberPathSchema } from "../../../../../src/contracts";
import {
  managementOptionsResponse,
  parseRequest,
  runTenantManagementRoute,
} from "../../../../../src/http/management-route";
import { getManagementApiBoundary } from "../../../../../src/management/server-management-boundary";

type RouteContext = { params: Promise<{ subscriberId: string }> };

// Remove one website sign-up (settings.manage).
export async function DELETE(request: Request, route: RouteContext) {
  const boundary = getManagementApiBoundary();
  return runTenantManagementRoute({
    request,
    contextResolver: boundary.contextResolver,
    responseSchema: RemoveSubscriberResponseSchema,
    handler: async (context) =>
      boundary.subscriberService.remove(
        context,
        parseRequest(SubscriberPathSchema, await route.params).subscriberId,
      ),
  });
}

export function OPTIONS(request: Request) {
  return managementOptionsResponse(request);
}
