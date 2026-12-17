import { randomUUID } from "node:crypto";

import { type AuthorizationContext, type AuthorizationService } from "../authorization";
import { AuthorizationError } from "../authorization/errors";
import type { VerifiedExternalIdentity } from "../authorization/model";
import type { AccountRepository } from "../accounts/repository";
import { PosTokenIssuer } from "../authentication/pos-token";
import type { PosAuthSigningConfiguration } from "../config/auth-environment";
import {
  type AddPosLoginRequest,
  type CreatePosLoginRequest,
  type PosLoginListResponse,
  type PosLoginRequest,
  type PosLoginResponse,
  type SetPosLoginPinRequest,
  type SignInPinResetRequest,
  type UpdatePosLoginRequest,
} from "../contracts";
import {
  DEFAULT_SCRYPT_PARAMS,
  deriveOnlinePinVerifier,
  verifyOnlinePin,
  type StaffPinVerifier,
} from "./offline-pin-crypto";
import { PosAuthError } from "./pos-auth-errors";
import type { PosAuthRepository } from "./pos-auth-repository";

const StaffManagePermission = "staff.manage";

// A constant decoy verifier so the unknown-username path runs ONE scrypt of the same cost as a real
// verify — timing equalisation that prevents distinguishing "no such user" from "wrong PIN" by latency.
const DECOY_VERIFIER: StaffPinVerifier = deriveOnlinePinVerifier(
  randomUUID(),
  DEFAULT_SCRYPT_PARAMS,
);

/**
 * The pos_pin authentication service. `login` is the public connected sign-in; the remaining methods are
 * the admin "Team" surface, each re-authorizing tenant-wide `staff.manage` before any write. The signing
 * configuration is null when the provider is dormant (no POS_AUTH_SIGNING_KEY), in which case `login`
 * rejects with a clear config error.
 */
export class PosAuthService {
  private readonly issuer: PosTokenIssuer | null;

  constructor(
    private readonly authorization: AuthorizationService,
    private readonly repository: PosAuthRepository,
    private readonly signing: PosAuthSigningConfiguration | null,
    private readonly accounts: Pick<AccountRepository, "membershipsWithPassword">,
    /** Resolves a verified person's authorization (ADR-049 sign-in-screen PIN reset). */
    private readonly contextFor:
      | ((identity: VerifiedExternalIdentity, tenantId: string) => Promise<AuthorizationContext>)
      | null = null,
  ) {
    this.issuer = signing ? new PosTokenIssuer(new Uint8Array(signing.signingKey)) : null;
  }

  private authorize(context: AuthorizationContext) {
    return this.authorization.authorize(context, { permissionKey: StaffManagePermission });
  }

  /**
   * Re-authenticate an existing POS account (username + PIN) for a sensitive self-service action, with the
   * same constant-time verify and lockout accounting as sign-in. Returns null on any failure.
   */
  async reauthenticate(username: string, pin: string): Promise<{ membershipId: string } | null> {
    const account = await this.verifiedAccount(username, pin);
    return account === null ? null : { membershipId: account.membershipId };
  }

  private async verifiedAccount(username: string, pin: string) {
    const resolved = await this.repository.begin(username);
    if (resolved.lockedUntil !== null) throw new PosAuthError("ACCOUNT_LOCKED");
    const account = resolved.account;
    const verified = verifyOnlinePin(pin, account?.verifier ?? DECOY_VERIFIER);
    const success = account !== null && verified;
    await this.repository.record(username, success);
    return success ? account : null;
  }

  /**
   * ADR-049: someone forgot their PIN and a manager is at the till. The manager types their own username + PIN
   * on the sign-in screen and sets the new PIN, with exactly the rules of the Team page (staff.manage, never
   * more than the manager holds, only an owner resets an owner). Nobody is signed in by it.
   */
  async resetPinAtSignIn(input: SignInPinResetRequest): Promise<{ ok: true }> {
    if (this.contextFor === null) throw new PosAuthError("POS_AUTH_NOT_CONFIGURED");
    const manager = await this.verifiedAccount(input.managerUsername, input.managerPin);
    if (manager === null) throw new PosAuthError("INVALID_CREDENTIALS");
    const person = (await this.repository.begin(input.username)).account;
    if (person === null || person.tenantId !== manager.tenantId) {
      throw new PosAuthError("POS_LOGIN_NOT_FOUND");
    }
    try {
      const context = await this.contextFor(
        { provider: "pos_pin", subject: manager.subject },
        manager.tenantId,
      );
      await this.setPin(context, person.membershipId, randomUUID(), { pin: input.newPin });
    } catch (error) {
      if (error instanceof AuthorizationError) throw new PosAuthError("MANAGER_REQUIRED");
      throw error;
    }
    return { ok: true };
  }

  /** Public connected sign-in. Unknown username and wrong PIN collapse to one indistinguishable failure. */
  async login(input: PosLoginRequest): Promise<PosLoginResponse> {
    if (this.issuer === null || this.signing === null) {
      throw new PosAuthError("POS_AUTH_NOT_CONFIGURED");
    }
    const resolved = await this.repository.begin(input.username);
    if (resolved.lockedUntil !== null) {
      // A locked window short-circuits WITHOUT recording another attempt, so a locked account cannot be
      // kept locked forever by a hammering attacker.
      throw new PosAuthError("ACCOUNT_LOCKED");
    }

    const account = resolved.account;
    // Always run exactly one scrypt (decoy when the user is unknown) before branching, for constant timing.
    const verified = verifyOnlinePin(input.pin, account?.verifier ?? DECOY_VERIFIER);
    const success = account !== null && verified;

    await this.repository.record(input.username, success);
    if (!success || account === null) {
      throw new PosAuthError("INVALID_CREDENTIALS");
    }

    const { token, expiresAt } = await this.issuer.issue(
      account.subject,
      this.signing.accessTtlSeconds,
    );
    return {
      accessToken: token,
      expiresAt: expiresAt.toISOString(),
      operator: {
        membershipId: account.membershipId,
        tenantId: account.tenantId,
        username: account.username,
        displayName: account.displayName,
        role: account.posRole,
        permissions: [...account.posPermissions],
      },
    };
  }

  /** Admin: provision a pos_pin account (server-minted subject + online verifier + POS UI access). */
  async createLogin(context: AuthorizationContext, key: string, input: CreatePosLoginRequest) {
    const proof = await this.authorize(context);
    const replay = await this.repository.peekCommand(proof, key);
    if (replay !== null) return replay;

    // Server-minted opaque subject — never client-supplied.
    const subject = randomUUID();
    const verifier = deriveOnlinePinVerifier(input.pin, DEFAULT_SCRYPT_PARAMS);
    return this.repository.createLogin(proof, key, subject, input, verifier);
  }

  /** SDK 0.79: a sign-in for someone already on the team, so nobody is entered twice. */
  async addLogin(
    context: AuthorizationContext,
    membershipId: string,
    key: string,
    input: AddPosLoginRequest,
  ) {
    const proof = await this.authorize(context);
    const replay = await this.repository.peekCommand(proof, key);
    if (replay !== null) return replay;
    const verifier = deriveOnlinePinVerifier(input.pin, DEFAULT_SCRYPT_PARAMS);
    return this.repository.addLogin(proof, key, membershipId, randomUUID(), input, verifier);
  }

  async listLogins(context: AuthorizationContext): Promise<PosLoginListResponse> {
    const proof = await this.authorize(context);
    const [logins, withPassword] = await Promise.all([
      this.repository.list(proof),
      this.accounts.membershipsWithPassword(proof.authorization.tenant.id),
    ]);
    return {
      items: logins.map((login) => ({
        ...login,
        hasAppPassword: withPassword.includes(login.membershipId),
      })),
    };
  }

  async updateLogin(
    context: AuthorizationContext,
    membershipId: string,
    key: string,
    input: UpdatePosLoginRequest,
  ) {
    const proof = await this.authorize(context);
    return this.repository.update(proof, key, membershipId, input);
  }

  async setPin(
    context: AuthorizationContext,
    membershipId: string,
    key: string,
    input: SetPosLoginPinRequest,
  ) {
    const proof = await this.authorize(context);
    const verifier = deriveOnlinePinVerifier(input.pin, DEFAULT_SCRYPT_PARAMS);
    return this.repository.setPin(proof, key, membershipId, verifier);
  }
}
