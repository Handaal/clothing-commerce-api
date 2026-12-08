import { AccountDoneSchema } from "../../../../../src/contracts";
import {
  managementOptionsResponse,
  runIdentityManagementRoute,
} from "../../../../../src/http/management-route";
import { getManagementApiBoundary } from "../../../../../src/management/server-management-boundary";

/** Ends the Admin Mobile session the request carries. Always succeeds, so signing out never gets stuck. */
export async function POST(request: Request) {
  return runIdentityManagementRoute({
    request,
    responseSchema: AccountDoneSchema,
    handler: () => getManagementApiBoundary().accountService.logout(request),
  });
}

export function OPTIONS(request: Request) {
  return managementOptionsResponse(request);
}
