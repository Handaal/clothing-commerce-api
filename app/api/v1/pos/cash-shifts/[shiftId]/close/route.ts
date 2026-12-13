import { after } from "next/server";

import { readSupabasePrivilegedConfiguration } from "../../../../../../../src/config/auth-environment";
import {
  alertDrawerDifference,
  createSupabasePushDeviceRepository,
} from "../../../../../../../src/notifications/push-alerts";
import { CashShiftSchema, CloseCashShiftRequestSchema } from "../../../../../../../src/contracts";
import {
  managementOptionsResponse,
  runTenantManagementBodyRoute,
} from "../../../../../../../src/http/management-route";
import { getManagementApiBoundary } from "../../../../../../../src/management/server-management-boundary";

type RouteContext = { params: Promise<{ shiftId: string }> };

// Idempotent by the till-made shift id: the same request again returns the same shift.
export async function PUT(request: Request, route: RouteContext) {
  const boundary = getManagementApiBoundary();
  const { shiftId } = await route.params;
  return runTenantManagementBodyRoute({
    request,
    contextResolver: boundary.contextResolver,
    requestSchema: CloseCashShiftRequestSchema,
    responseSchema: CashShiftSchema,
    handler: async ({ context, body }) => {
      const shift = await boundary.cashShiftService.close(context, shiftId, body);
      // SDK 0.79: tell the owner's phone when the cash does not match, once the cashier has their answer.
      after(() =>
        alertDrawerDifference(
          createSupabasePushDeviceRepository(readSupabasePrivilegedConfiguration(process.env)),
          context.tenant.id,
          shift,
        ),
      );
      return shift;
    },
  });
}

export function OPTIONS(request: Request) {
  return managementOptionsResponse(request);
}
