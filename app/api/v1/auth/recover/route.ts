import { AccountDoneSchema, AccountRecoverRequestSchema } from "../../../../../src/contracts";
import {
  managementOptionsResponse,
  runPublicBodyRoute,
  POS_CREDENTIAL_MAX_BODY_BYTES,
} from "../../../../../src/http/management-route";
import { getManagementApiBoundary } from "../../../../../src/management/server-management-boundary";

/** Forgotten password: the single-use recovery code sets a new one and signs every phone out. */
export async function POST(request: Request) {
  return runPublicBodyRoute({
    request,
    requestSchema: AccountRecoverRequestSchema,
    responseSchema: AccountDoneSchema,
    maxBodyBytes: POS_CREDENTIAL_MAX_BODY_BYTES,
    handler: ({ body }) => getManagementApiBoundary().accountService.recover(body),
  });
}

export function OPTIONS(request: Request) {
  return managementOptionsResponse(request);
}
