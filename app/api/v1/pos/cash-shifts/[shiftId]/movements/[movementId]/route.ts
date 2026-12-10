import {
  CashShiftSchema,
  RecordCashMovementRequestSchema,
} from "../../../../../../../../src/contracts";
import {
  managementOptionsResponse,
  runTenantManagementBodyRoute,
} from "../../../../../../../../src/http/management-route";
import { getManagementApiBoundary } from "../../../../../../../../src/management/server-management-boundary";

type RouteContext = { params: Promise<{ shiftId: string; movementId: string }> };

// Cash in / cash out during a shift. Idempotent by the till-made movement id.
export async function PUT(request: Request, route: RouteContext) {
  const boundary = getManagementApiBoundary();
  const { shiftId, movementId } = await route.params;
  return runTenantManagementBodyRoute({
    request,
    contextResolver: boundary.contextResolver,
    requestSchema: RecordCashMovementRequestSchema,
    responseSchema: CashShiftSchema,
    handler: ({ context, body }) =>
      boundary.cashShiftService.recordMovement(context, shiftId, movementId, body),
  });
}

export function OPTIONS(request: Request) {
  return managementOptionsResponse(request);
}
