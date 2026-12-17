import { createAccountRepository } from "../accounts/repository";
import { AuthorizationContextResolver } from "../authorization/context-resolver";
import { AuthorizationService } from "../authorization/authorization-service";
import type { VerifiedExternalIdentity } from "../authorization/model";
import { createPostgresAuthorizationRepository } from "../authorization/postgres-authorization-repository";
import { readPosAuthSigningConfiguration } from "../config/auth-environment";
import { readDatabaseConfiguration } from "../database";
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
  const databaseConfiguration = readDatabaseConfiguration(environment);
  const posSigning = readPosAuthSigningConfiguration(environment);
  const identityVerifier = new CompositeExternalIdentityVerifier(
    new AppSessionVerifier(createAccountRepository(databaseConfiguration)),
    posSigning ? new PosTokenVerifier(new Uint8Array(posSigning.signingKey)) : null,
  );
  const repository = createPostgresAuthorizationRepository(databaseConfiguration);

  /**
   * The authorization of a person the API has just verified itself (a manager's username + PIN), with the same
   * checks as a signed-in request. Never fed from anything a client sends.
   */
  const contextForVerifiedIdentity = (identity: VerifiedExternalIdentity, tenantId: string) =>
    new AuthorizationContextResolver({ verifyRequest: async () => identity }, repository).resolve({
      request: new Request("http://internal.invalid/"),
      requestedTenantId: tenantId,
    });

  return {
    identityVerifier,
    contextResolver: new AuthorizationContextResolver(identityVerifier, repository),
    authorizationService: new AuthorizationService(repository),
    contextForVerifiedIdentity,
  } as const;
}
