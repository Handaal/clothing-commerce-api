import {
  managementOptionsResponse,
  runTenantManagementFileRoute,
} from "../../../../../../src/http/management-route";
import { getManagementApiBoundary } from "../../../../../../src/management/server-management-boundary";

// SDK 0.83: a backup kept on the hosted server (?name=zee-backup-….dump), for a till to save on its own
// computer. settings.manage only: a dump holds every record.
export async function GET(request: Request) {
  const boundary = getManagementApiBoundary();
  const name = new URL(request.url).searchParams.get("name") ?? "";
  return runTenantManagementFileRoute({
    request,
    contextResolver: boundary.contextResolver,
    handler: (context) => boundary.backupService.openFile(context, name),
  });
}

export function OPTIONS(request: Request) {
  return managementOptionsResponse(request);
}
