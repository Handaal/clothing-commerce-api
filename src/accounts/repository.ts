import { createDatabaseClient, type DatabaseClient, type DatabaseConfiguration } from "../database";
import { z } from "zod";

import type { StaffPinVerifier } from "../pos/offline-pin-crypto";
import { StoredVerifierSchema, type StoredVerifier } from "./crypto";
import { accountDatabaseError } from "./errors";
import type { RescueState } from "./rescue";

const RescueStateSchema = z
  .object({
    tenantId: z.uuid(),
    membershipId: z.uuid(),
    marker: z.string().regex(/^[0-9a-f]{64}$/),
  })
  .nullable();

/** The till PIN verifier as the SQL functions store it (the same shape setup sends). */
const pinJson = (pin: StaffPinVerifier) => ({
  salt: pin.saltBase64,
  hash: pin.hashBase64,
  n: pin.n,
  r: pin.r,
  p: pin.p,
  keyLength: pin.keyLength,
});

const SignInSchema = z.object({
  locked: z.boolean(),
  account: z
    .object({
      subject: z.string().min(1),
      tenantId: z.uuid(),
      membershipId: z.uuid(),
      username: z.string().min(1),
      displayName: z.string().min(1),
      verifier: StoredVerifierSchema,
    })
    .nullable(),
});
export type SignInAttempt = z.infer<typeof SignInSchema>;
export type SignInKind = "password" | "recovery";

/** The only code that reaches `staff_private.account_*`. Callers authorize before using the member methods. */
export interface AccountRepository {
  begin(kind: SignInKind, username: string): Promise<SignInAttempt>;
  succeeded(kind: SignInKind, username: string): Promise<void>;
  createSession(
    account: { tenantId: string; membershipId: string; subject: string },
    tokenHash: string,
    ttlSeconds: number,
  ): Promise<Date>;
  resolveSession(tokenHash: string, ttlSeconds: number): Promise<string | null>;
  revokeSession(tokenHash: string): Promise<void>;
  setPassword(input: {
    tenantId: string;
    actorMembershipId: string;
    membershipId: string;
    verifier: StoredVerifier | null;
    keepTokenHash: string | null;
  }): Promise<void>;
  username(tenantId: string, membershipId: string): Promise<string | null>;
  setRecovery(tenantId: string, membershipId: string, verifier: StoredVerifier): Promise<void>;
  consumeRecovery(
    account: { tenantId: string; membershipId: string },
    checked: StoredVerifier,
    password: StoredVerifier,
  ): Promise<boolean>;
  membershipsWithPassword(tenantId: string): Promise<string[]>;
  /** ADR-049: the checked recovery code sets the till PIN and is replaced by a new one. */
  consumeRecoveryForPin(
    account: { tenantId: string; membershipId: string },
    checked: StoredVerifier,
    pin: StaffPinVerifier,
    recovery: StoredVerifier,
  ): Promise<boolean>;
  /** An active owner's rescue state, or null for anyone else. */
  rescueState(username: string): Promise<RescueState | null>;
  applyRescue(
    state: RescueState,
    pin: StaffPinVerifier,
    recovery: StoredVerifier,
    unusedPassword: StoredVerifier,
  ): Promise<boolean>;
}

class PostgresAccountRepository implements AccountRepository {
  constructor(private readonly client: DatabaseClient) {}
  private async call(name: string, args: Record<string, unknown>): Promise<unknown> {
    const { data, error } = await this.client.schema("staff_private").rpc(name, args);
    if (error) throw accountDatabaseError(error);
    return data;
  }
  async begin(kind: SignInKind, username: string) {
    const args = { p_kind: kind, p_username: username };
    return SignInSchema.parse(await this.call("account_sign_in_begin", args));
  }
  async succeeded(kind: SignInKind, username: string) {
    await this.call("account_attempt_succeeded", { p_kind: kind, p_username: username });
  }
  async createSession(
    account: { tenantId: string; membershipId: string; subject: string },
    tokenHash: string,
    ttlSeconds: number,
  ) {
    const expires = await this.call("account_session_create", {
      p_tenant: account.tenantId,
      p_membership: account.membershipId,
      p_subject: account.subject,
      p_token_hash: tokenHash,
      p_ttl_seconds: ttlSeconds,
    });
    return new Date(z.string().parse(expires));
  }
  async resolveSession(tokenHash: string, ttlSeconds: number) {
    const args = { p_token_hash: tokenHash, p_ttl_seconds: ttlSeconds };
    return z
      .string()
      .nullable()
      .parse(await this.call("account_session_resolve", args));
  }
  async revokeSession(tokenHash: string) {
    await this.call("account_session_revoke", { p_token_hash: tokenHash });
  }
  async setPassword(input: Parameters<AccountRepository["setPassword"]>[0]) {
    await this.call("account_password_set", {
      p_tenant: input.tenantId,
      p_actor: input.actorMembershipId,
      p_membership: input.membershipId,
      p_verifier: input.verifier,
      p_keep_token_hash: input.keepTokenHash,
    });
  }
  async username(tenantId: string, membershipId: string) {
    const args = { p_tenant: tenantId, p_membership: membershipId };
    return z
      .string()
      .nullable()
      .parse(await this.call("account_own_username", args));
  }
  async setRecovery(tenantId: string, membershipId: string, verifier: StoredVerifier) {
    await this.call("account_recovery_set", {
      p_tenant: tenantId,
      p_membership: membershipId,
      p_verifier: verifier,
    });
  }
  async consumeRecovery(
    account: { tenantId: string; membershipId: string },
    checked: StoredVerifier,
    password: StoredVerifier,
  ) {
    const used = await this.call("account_recovery_use", {
      p_tenant: account.tenantId,
      p_membership: account.membershipId,
      p_checked: checked,
      p_verifier: password,
    });
    return z.boolean().parse(used);
  }
  async membershipsWithPassword(tenantId: string) {
    const ids = await this.call("accounts_with_password", { p_tenant: tenantId });
    return z.array(z.uuid()).parse(ids);
  }
  async consumeRecoveryForPin(
    account: { tenantId: string; membershipId: string },
    checked: StoredVerifier,
    pin: StaffPinVerifier,
    recovery: StoredVerifier,
  ) {
    const used = await this.call("account_recovery_use_pin", {
      p_tenant: account.tenantId,
      p_membership: account.membershipId,
      p_checked: checked,
      p_pin: pinJson(pin),
      p_recovery: recovery,
    });
    return z.boolean().parse(used);
  }
  async rescueState(username: string) {
    return RescueStateSchema.parse(
      await this.call("account_rescue_state", { p_username: username }),
    );
  }
  async applyRescue(
    state: RescueState,
    pin: StaffPinVerifier,
    recovery: StoredVerifier,
    unusedPassword: StoredVerifier,
  ) {
    const applied = await this.call("account_rescue_apply", {
      p_tenant: state.tenantId,
      p_membership: state.membershipId,
      p_marker: state.marker,
      p_pin: pinJson(pin),
      p_recovery: recovery,
      p_password: unusedPassword,
    });
    return z.boolean().parse(applied);
  }
}

export function createAccountRepository(configuration: DatabaseConfiguration): AccountRepository {
  return new PostgresAccountRepository(createDatabaseClient(configuration));
}
