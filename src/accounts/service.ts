import type { AuthorizationContext, AuthorizationService } from "../authorization";
import type {
  AccountLoginRequest,
  AccountLoginResponse,
  AccountRecoverRequest,
  ChangePasswordRequest,
  CreateRecoveryCodeRequest,
  SetMemberPasswordRequest,
} from "../contracts/accounts";
import {
  createVerifier,
  generateRecoveryCode,
  generateSessionToken,
  hashSessionToken,
  normalizeCode,
  readAppSessionToken,
  verifySecret,
  type StoredVerifier,
} from "./crypto";
import { AccountError } from "./errors";
import type { AccountRepository, SignInKind } from "./repository";

/** An app session lasts 30 days from its last use. Suspending the person still ends access immediately. */
export const APP_SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;

const done = { ok: true } as const;

/** Username + password accounts for Admin Mobile (ADR-045). Tills keep using username + PIN. */
export class AccountService {
  private decoy: Promise<StoredVerifier> | undefined;

  constructor(
    private readonly authorization: AuthorizationService,
    private readonly repository: AccountRepository,
  ) {}

  /** Counts the attempt first, then always runs one hash, so unknown names cost the same as wrong secrets. */
  private async check(kind: SignInKind, username: string, secret: string) {
    const attempt = await this.repository.begin(kind, username);
    if (attempt.locked) throw new AccountError("ACCOUNT_LOCKED");
    this.decoy ??= createVerifier(generateSessionToken());
    const matches = await verifySecret(secret, attempt.account?.verifier ?? (await this.decoy));
    if (!matches || attempt.account === null) return null;
    await this.repository.succeeded(kind, username);
    return attempt.account;
  }

  async login(input: AccountLoginRequest): Promise<AccountLoginResponse> {
    const account = await this.check("password", input.username, input.password);
    if (account === null) throw new AccountError("INVALID_CREDENTIALS");
    const token = generateSessionToken();
    const expiresAt = await this.repository.createSession(
      account,
      hashSessionToken(token),
      APP_SESSION_TTL_SECONDS,
    );
    const { tenantId, membershipId, username, displayName } = account;
    return {
      accessToken: token,
      expiresAt: expiresAt.toISOString(),
      account: { tenantId, membershipId, username, displayName },
    };
  }

  /** Ends only the session the request carries. Safe to repeat. */
  async logout(request: Request) {
    const token = readAppSessionToken(request);
    if (token !== null) await this.repository.revokeSession(hashSessionToken(token));
    return done;
  }

  async recover(input: AccountRecoverRequest) {
    assertNotUsername(input.newPassword, input.username);
    const code = normalizeCode(input.recoveryCode);
    const account = await this.check("recovery", input.username, code);
    const used =
      account !== null &&
      (await this.repository.consumeRecovery(
        account,
        account.verifier,
        await createVerifier(input.newPassword),
      ));
    if (!used) throw new AccountError("INVALID_RECOVERY_CODE");
    // Forgotten-password guesses must not keep the person locked out after a successful recovery.
    await this.repository.succeeded("password", input.username);
    return done;
  }

  private async ownAccount(context: AuthorizationContext, password: string) {
    const username = await this.repository.username(context.tenant.id, context.membership.id);
    const account = username === null ? null : await this.check("password", username, password);
    if (account === null) throw new AccountError("PASSWORD_INCORRECT");
    return account;
  }

  async changeOwnPassword(
    context: AuthorizationContext,
    request: Request,
    input: ChangePasswordRequest,
  ) {
    const account = await this.ownAccount(context, input.currentPassword);
    assertNotUsername(input.newPassword, account.username);
    const token = readAppSessionToken(request);
    await this.repository.setPassword({
      tenantId: context.tenant.id,
      actorMembershipId: context.membership.id,
      membershipId: context.membership.id,
      verifier: await createVerifier(input.newPassword),
      keepTokenHash: token === null ? null : hashSessionToken(token),
    });
    return done;
  }

  async createRecoveryCode(context: AuthorizationContext, input: CreateRecoveryCodeRequest) {
    await this.ownAccount(context, input.password);
    const recoveryCode = generateRecoveryCode();
    await this.repository.setRecovery(
      context.tenant.id,
      context.membership.id,
      await createVerifier(normalizeCode(recoveryCode)),
    );
    return { recoveryCode };
  }

  /** Give, reset or take away a team member's Admin Mobile password. */
  async setMemberPassword(
    context: AuthorizationContext,
    membershipId: string,
    input: SetMemberPasswordRequest,
  ) {
    const proof = await this.authorization.authorize(context, { permissionKey: "staff.manage" });
    const tenantId = proof.authorization.tenant.id;
    const actorMembershipId = proof.authorization.membership.id;
    if (actorMembershipId === membershipId) {
      // Nobody replaces their own existing password without proving they know it.
      const withPassword = await this.repository.membershipsWithPassword(tenantId);
      if (withPassword.includes(membershipId)) throw new AccountError("CURRENT_PASSWORD_REQUIRED");
    }
    if (input.password !== null) {
      const username = await this.repository.username(tenantId, membershipId);
      if (username === null) throw new AccountError("ACCOUNT_NOT_FOUND");
      assertNotUsername(input.password, username);
    }
    await this.repository.setPassword({
      tenantId,
      actorMembershipId,
      membershipId,
      verifier: input.password === null ? null : await createVerifier(input.password),
      keepTokenHash: null,
    });
    return done;
  }
}

function assertNotUsername(password: string, username: string) {
  if (password.toLowerCase().includes(username.trim().toLowerCase())) {
    throw new AccountError("WEAK_PASSWORD");
  }
}
