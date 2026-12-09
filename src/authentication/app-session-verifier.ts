import { hashSessionToken, readAppSessionToken } from "../accounts/crypto";
import type { AccountRepository } from "../accounts/repository";
import { APP_SESSION_TTL_SECONDS } from "../accounts/service";
import { AuthorizationError } from "../authorization/errors";
import type { VerifiedExternalIdentity } from "../authorization/model";
import type { ExternalIdentityVerifier } from "./external-identity";

/**
 * Admin Mobile sessions: an opaque token looked up by its hash on every request, so signing out, a password
 * change or a recovery takes effect at once. It resolves to the same `pos_pin` identity as the person's PIN.
 */
export class AppSessionVerifier implements ExternalIdentityVerifier {
  constructor(private readonly sessions: Pick<AccountRepository, "resolveSession">) {}

  async verifyRequest(request: Request): Promise<VerifiedExternalIdentity> {
    const token = readAppSessionToken(request);
    const subject =
      token === null
        ? null
        : await this.sessions.resolveSession(hashSessionToken(token), APP_SESSION_TTL_SECONDS);
    if (subject === null) throw new AuthorizationError("UNAUTHENTICATED");
    return { provider: "pos_pin", subject };
  }
}
