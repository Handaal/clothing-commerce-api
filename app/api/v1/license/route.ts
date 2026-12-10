import { ActivateLicenseRequestSchema, LicenseStatusSchema } from "../../../../src/contracts";
import {
  managementOptionsResponse,
  runIdentityManagementRoute,
  runPublicBodyRoute,
} from "../../../../src/http/management-route";
import { activateLicense, licenseStatus } from "../../../../src/licensing/license";

export const dynamic = "force-dynamic";

/** Public: whether this shop is activated, and the machine code to send for a key. */
export async function GET(request: Request) {
  return runIdentityManagementRoute({
    request,
    responseSchema: LicenseStatusSchema,
    handler: async () => licenseStatus(),
  });
}

/**
 * Public: activate or renew with a key. Only a key Shifted signed for this computer's machine code is
 * accepted, so anyone reaching this can at most re-enter a key that was already valid here.
 */
export async function POST(request: Request) {
  return runPublicBodyRoute({
    request,
    requestSchema: ActivateLicenseRequestSchema,
    responseSchema: LicenseStatusSchema,
    maxBodyBytes: 8 * 1024,
    handler: async ({ body }) => activateLicense(body.key),
  });
}

export function OPTIONS(request: Request) {
  return managementOptionsResponse(request);
}
