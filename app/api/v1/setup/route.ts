import {
  CreateBusinessRequestSchema,
  CreateBusinessResponseSchema,
  InstallationSetupSchema,
} from "../../../../src/contracts";
import {
  managementOptionsResponse,
  runPublicBodyRoute,
  POS_CREDENTIAL_MAX_BODY_BYTES,
  requireIdempotencyKey,
  runIdentityManagementRoute,
} from "../../../../src/http/management-route";
import { getManagementApiBoundary } from "../../../../src/management/server-management-boundary";

// Read at request time: the answer changes the moment either app creates or finishes the business.
export const dynamic = "force-dynamic";

/** Public: what an app shows before anybody is signed in. Reveals nothing about the business. */
export async function GET(request: Request) {
  return runIdentityManagementRoute({
    request,
    responseSchema: InstallationSetupSchema,
    handler: () => getManagementApiBoundary().businessSetupService.status(),
  });
}

/** Creates the installation's only business and its owner account. Authorized by the activation key (ADR-046), which it also saves. */
export async function POST(request: Request) {
  return runPublicBodyRoute({
    request,
    requestSchema: CreateBusinessRequestSchema,
    responseSchema: CreateBusinessResponseSchema,
    maxBodyBytes: POS_CREDENTIAL_MAX_BODY_BYTES,
    handler: ({ body }) =>
      getManagementApiBoundary().businessSetupService.create(requireIdempotencyKey(request), body),
  });
}

export function OPTIONS(request: Request) {
  return managementOptionsResponse(request);
}
