import type { VerifiedExternalIdentity } from "../authorization/model";
import type { ExternalIdentityVerifier } from "./external-identity";
import { NotAPosToken, PosTokenVerifier } from "./pos-token";

/**
 * Accepts the platform's two bearer credentials (ADR-045), both resolving to a `pos_pin` identity:
 *
 *   • a JWT with `iss === "pos"` → till sign-in (PosTokenVerifier)
 *   • anything else              → Admin Mobile session (AppSessionVerifier)
 *
 * A POS-shaped but invalid token is a hard failure and is never retried as an app session. When
 * `POS_AUTH_SIGNING_KEY` is unset `posVerifier` is absent and till tokens are simply not accepted.
 */
export class CompositeExternalIdentityVerifier implements ExternalIdentityVerifier {
  constructor(
    private readonly appSessionVerifier: ExternalIdentityVerifier,
    private readonly posVerifier: PosTokenVerifier | null,
  ) {}

  async verifyRequest(request: Request): Promise<VerifiedExternalIdentity> {
    if (this.posVerifier !== null) {
      try {
        return await this.posVerifier.verifyRequest(request);
      } catch (error) {
        if (!(error instanceof NotAPosToken)) throw error;
      }
    }
    return this.appSessionVerifier.verifyRequest(request);
  }
}
