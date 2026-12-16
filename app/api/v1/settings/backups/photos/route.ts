import { BackupPhotoListSchema } from "../../../../../../src/contracts";
import {
  managementOptionsResponse,
  runTenantManagementRoute,
} from "../../../../../../src/http/management-route";
import { getManagementApiBoundary } from "../../../../../../src/management/server-management-boundary";

// SDK 0.83: every photo file, so a till can copy the ones its backup folder does not have yet.
export async function GET(request: Request) {
  const boundary = getManagementApiBoundary();
  return runTenantManagementRoute({
    request,
    contextResolver: boundary.contextResolver,
    responseSchema: BackupPhotoListSchema,
    handler: (context) => boundary.backupService.photoList(context),
  });
}

export function OPTIONS(request: Request) {
  return managementOptionsResponse(request);
}
