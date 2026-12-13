import {
  StorefrontTrackOrderRequestSchema,
  StorefrontTrackedOrderSchema,
} from "../../../../../../src/contracts";
import { parseJsonBody } from "../../../../../../src/http/management-route";
import { publicOptionsResponse, runPublicRoute } from "../../../../../../src/http/public-route";
import { getManagementApiBoundary } from "../../../../../../src/management/server-management-boundary";

// PUBLIC (SDK 0.79): the shopper cancels their own order, proven the same way as tracking it. Only while
// nothing was shipped or paid. Wrong number and wrong phone answer the same ORDER_NOT_FOUND.
export async function POST(request: Request) {
  const boundary = getManagementApiBoundary();
  return runPublicRoute({
    request,
    responseSchema: StorefrontTrackedOrderSchema,
    handler: async () =>
      boundary.afterPurchaseService.cancel(
        await parseJsonBody(request, StorefrontTrackOrderRequestSchema),
      ),
  });
}

export function OPTIONS(request: Request) {
  return publicOptionsResponse(request);
}
