import { z } from "zod";
import { BackupStatusSchema } from "../../../../../src/contracts";
import {
  managementOptionsResponse,
  runTenantManagementBodyRoute,
  runTenantManagementRoute,
} from "../../../../../src/http/management-route";
import { getManagementApiBoundary } from "../../../../../src/management/server-management-boundary";

// SDK 0.71: backup settings, whether backups work on this computer, and the last 20 runs.
export async function GET(request: Request) {
  const boundary = getManagementApiBoundary();
  return runTenantManagementRoute({
    request,
    contextResolver: boundary.contextResolver,
    responseSchema: BackupStatusSchema,
    handler: (context) => boundary.backupService.status(context),
  });
}

// "Back up now".
export async function POST(request: Request) {
  const boundary = getManagementApiBoundary();
  return runTenantManagementBodyRoute({
    request,
    contextResolver: boundary.contextResolver,
    requestSchema: z.object({}).strict(),
    responseSchema: BackupStatusSchema,
    handler: ({ context }) => boundary.backupService.runNow(context),
  });
}

export function OPTIONS(request: Request) {
  return managementOptionsResponse(request);
}
