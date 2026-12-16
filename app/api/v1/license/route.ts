import { ActivateLicenseRequestSchema, LicenseStatusSchema } from "../../../../src/contracts";
import {
  managementOptionsResponse,
  runIdentityManagementRoute,
  runPublicBodyRoute,
} from "../../../../src/http/management-route";
import { activateLicense, requestLicenseStatus } from "../../../../src/licensing/license";

export const dynamic = "force-dynamic";

/** Public: a till's own licence (from the key it sends), or the shop's for phones and the website. */
export async function GET(request: Request) {
  return runIdentityManagementRoute({
    request,
    responseSchema: LicenseStatusSchema,
    handler: async () => requestLicenseStatus(request.headers),
  });
}

/**
 * Public: remember a till's key (or a renewal) for the shop. Only a key Shifted signed is accepted; the till
 * itself checks that the key was made for its computer.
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
