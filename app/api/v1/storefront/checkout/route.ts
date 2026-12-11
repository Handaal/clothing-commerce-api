import { after } from "next/server";

import {
  CheckoutRequestSchema,
  CheckoutResultSchema,
} from "../../../../../src/contracts/storefront/checkout";
import { createCheckoutService } from "../../../../../src/checkout/checkout-service";
import { readSupabasePrivilegedConfiguration } from "../../../../../src/config/auth-environment";
import { parseJsonBody, requireIdempotencyKey } from "../../../../../src/http/management-route";
import { publicOptionsResponse, runPublicRoute } from "../../../../../src/http/public-route";
import {
  alertNewOnlineOrder,
  createSupabasePushDeviceRepository,
} from "../../../../../src/notifications/push-alerts";

export async function POST(request: Request) {
  return runPublicRoute({
    request,
    responseSchema: CheckoutResultSchema,
    handler: async () => {
      const key = requireIdempotencyKey(request);
      const intent = await parseJsonBody(request, CheckoutRequestSchema);
      const configuration = readSupabasePrivilegedConfiguration(process.env);
      const result = await createCheckoutService(configuration).place(key, intent);
      // SDK 0.76: alert the shop's phones once the customer has their answer.
      after(() =>
        alertNewOnlineOrder(
          createSupabasePushDeviceRepository(configuration),
          intent.tenantId,
          result,
        ),
      );
      return result;
    },
  });
}
export function OPTIONS(request: Request) {
  return publicOptionsResponse(request);
}
