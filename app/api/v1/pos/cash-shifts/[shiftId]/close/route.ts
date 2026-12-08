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
    handler: ({ context, body }) => boundary.cashShiftService.close(context, shiftId, body),
  });
}

export function OPTIONS(request: Request) {
  return managementOptionsResponse(request);
}
