import { createAccountRepository } from "../accounts/repository";
import { AuthorizationContextResolver } from "../authorization/context-resolver";
import { AuthorizationService } from "../authorization/authorization-service";
import { createSupabaseAuthorizationRepository } from "../authorization/supabase-authorization-repository";
import {
  readPosAuthSigningConfiguration,
  readSupabasePrivilegedConfiguration,
} from "../config/auth-environment";
import { AppSessionVerifier } from "./app-session-verifier";
import { CompositeExternalIdentityVerifier } from "./composite-external-identity-verifier";
import { PosTokenVerifier } from "./pos-token";

/**
 * Production composition root for staff/admin requests. Creating it validates all server-only
 * configuration. No secret or privileged database client escapes this boundary.
 */
export function createServerAuthorizationBoundary(
  environment: Readonly<Record<string, string | undefined>> = process.env,
) {
  const supabaseConfiguration = readSupabasePrivilegedConfiguration(environment);
  const posSigning = readPosAuthSigningConfiguration(environment);
  const identityVerifier = new CompositeExternalIdentityVerifier(
    new AppSessionVerifier(createAccountRepository(supabaseConfiguration)),
    posSigning ? new PosTokenVerifier(new Uint8Array(posSigning.signingKey)) : null,
  );
  const repository = createSupabaseAuthorizationRepository(supabaseConfiguration);

  return {
    identityVerifier,
    contextResolver: new AuthorizationContextResolver(identityVerifier, repository),
    authorizationService: new AuthorizationService(repository),
  } as const;
}
