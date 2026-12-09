import { describe, expect, it, vi } from "vitest";
import {
  createVerifier,
  generateRecoveryCode,
  hashSessionToken,
  matchesSecretCode,
  normalizeCode,
  readAppSessionToken,
} from "../../src/accounts/crypto";
import { accountDatabaseError } from "../../src/accounts/errors";
import type { AccountRepository, SignInAttempt } from "../../src/accounts/repository";
import { AccountService } from "../../src/accounts/service";
import { AppSessionVerifier } from "../../src/authentication/app-session-verifier";
import type { AuthorizationContext, AuthorizationService } from "../../src/authorization";
import { AuthorizationError } from "../../src/authorization/errors";

const tenantId = "11111111-1111-4111-8111-111111111111";
const owner = "22222222-2222-4222-8222-222222222222";
const manager = "33333333-3333-4333-8333-333333333333";
const context = {
  tenant: { id: tenantId },
  membership: { id: owner },
} as unknown as AuthorizationContext;

async function setup(secret = "correct horse battery") {
  const account: NonNullable<SignInAttempt["account"]> = {
    subject: "subject-1",
    tenantId,
    membershipId: owner,
    username: "owner",
    displayName: "Owner",
    verifier: await createVerifier(secret),
  };
  const repository = {
    begin: vi.fn<AccountRepository["begin"]>(async (_kind, username) => ({
      locked: false,
      account: username.trim().toLowerCase() === "owner" ? account : null,
    })),
    succeeded: vi.fn<AccountRepository["succeeded"]>(async () => undefined),
    createSession: vi.fn<AccountRepository["createSession"]>(async () => new Date("2027-01-01")),
    resolveSession: vi.fn<AccountRepository["resolveSession"]>(async () => null),
    revokeSession: vi.fn<AccountRepository["revokeSession"]>(async () => undefined),
    setPassword: vi.fn<AccountRepository["setPassword"]>(async () => undefined),
    username: vi.fn<AccountRepository["username"]>(async (_t, m) =>
      m === owner ? "owner" : "manager",
    ),
    setRecovery: vi.fn<AccountRepository["setRecovery"]>(async () => undefined),
    consumeRecovery: vi.fn<AccountRepository["consumeRecovery"]>(async () => true),
    membershipsWithPassword: vi.fn<AccountRepository["membershipsWithPassword"]>(async () => [
      owner,
    ]),
  };
  const authorization = { authorize: vi.fn(async () => ({ authorization: context })) };
  return {
    repository,
    authorization,
    service: new AccountService(authorization as unknown as AuthorizationService, repository),
  };
}
const withToken = (token: string) =>
  new Request("http://localhost", { headers: { Authorization: `Bearer ${token}` } });

describe("password sign-in", () => {
  it("returns an opaque session and stores only its hash", async () => {
    const { service, repository } = await setup();
    const session = await service.login({ username: "Owner", password: "correct horse battery" });
    expect(readAppSessionToken(withToken(session.accessToken))).toBe(session.accessToken);
    expect(repository.createSession.mock.calls[0][1]).toBe(hashSessionToken(session.accessToken));
    expect(JSON.stringify(repository.createSession.mock.calls)).not.toContain(session.accessToken);
    expect(repository.succeeded).toHaveBeenCalledOnce();
  });
  it("answers unknown names and wrong passwords identically and clears nothing", async () => {
    const { service, repository } = await setup();
    const failure = { code: "INVALID_CREDENTIALS", httpStatus: 401 };
    await expect(service.login({ username: "owner", password: "wrong" })).rejects.toMatchObject(
      failure,
    );
    await expect(
      service.login({ username: "nobody", password: "correct horse battery" }),
    ).rejects.toMatchObject(failure);
    expect(repository.succeeded).not.toHaveBeenCalled();
    expect(repository.createSession).not.toHaveBeenCalled();
  });
  it("refuses a locked name even with the right password", async () => {
    const { service, repository } = await setup();
    repository.begin.mockResolvedValueOnce({ locked: true, account: null });
    await expect(
      service.login({ username: "owner", password: "correct horse battery" }),
    ).rejects.toMatchObject({ code: "ACCOUNT_LOCKED", httpStatus: 429 });
  });
});

describe("sessions on requests", () => {
  it("accepts only live app tokens and never looks up anything else", async () => {
    const { service, repository } = await setup();
    const verifier = new AppSessionVerifier(repository);
    const { accessToken } = await service.login({
      username: "owner",
      password: "correct horse battery",
    });
    repository.resolveSession.mockResolvedValueOnce("subject-1");
    await expect(verifier.verifyRequest(withToken(accessToken))).resolves.toEqual({
      provider: "pos_pin",
      subject: "subject-1",
    });
    await expect(verifier.verifyRequest(withToken(accessToken))).rejects.toBeInstanceOf(
      AuthorizationError,
    );
    repository.resolveSession.mockClear();
    for (const request of [new Request("http://localhost"), withToken("a.b.c"), withToken("app_x")])
      await expect(verifier.verifyRequest(request)).rejects.toBeInstanceOf(AuthorizationError);
    expect(repository.resolveSession).not.toHaveBeenCalled();
  });
  it("signs out only the session it was given", async () => {
    const { service, repository } = await setup();
    await service.logout(withToken("not-an-app-token"));
    expect(repository.revokeSession).not.toHaveBeenCalled();
    const token = `app_${"A".repeat(43)}`;
    await service.logout(withToken(token));
    expect(repository.revokeSession).toHaveBeenCalledWith(hashSessionToken(token));
  });
});

describe("changing and recovering passwords", () => {
  it("needs the current password and keeps only the current phone signed in", async () => {
    const { service, repository } = await setup();
    const token = `app_${"B".repeat(43)}`;
    const change = (currentPassword: string, newPassword = "another good secret") =>
      service.changeOwnPassword(context, withToken(token), { currentPassword, newPassword });
    await expect(change("wrong")).rejects.toMatchObject({
      code: "PASSWORD_INCORRECT",
      httpStatus: 422,
    });
    await expect(change("correct horse battery", "the-owner-2026")).rejects.toMatchObject({
      code: "WEAK_PASSWORD",
    });
    expect(repository.setPassword).not.toHaveBeenCalled();
    await change("correct horse battery");
    expect(repository.setPassword.mock.calls[0][0]).toMatchObject({
      membershipId: owner,
      keepTokenHash: hashSessionToken(token),
    });
  });
  it("a hand-typed recovery code works once", async () => {
    const code = generateRecoveryCode();
    expect(code).toMatch(/^([A-HJ-NP-Z2-9]{4}-){4}[A-HJ-NP-Z2-9]{4}$/u);
    const { service, repository } = await setup(normalizeCode(code));
    const recover = () =>
      service.recover({
        username: "owner",
        recoveryCode: code.toLowerCase().replaceAll("-", " "),
        newPassword: "brand new secret",
      });
    await expect(recover()).resolves.toEqual({ ok: true });
    repository.consumeRecovery.mockResolvedValueOnce(false);
    await expect(recover()).rejects.toMatchObject({ code: "INVALID_RECOVERY_CODE" });
  });
  it("managing someone else needs staff.manage, and never bypasses your own current password", async () => {
    const { service, repository, authorization } = await setup();
    await expect(
      service.setMemberPassword(context, owner, { password: "another good secret" }),
    ).rejects.toMatchObject({ code: "CURRENT_PASSWORD_REQUIRED" });
    await service.setMemberPassword(context, manager, { password: "another good secret" });
    await service.setMemberPassword(context, manager, { password: null });
    expect(repository.setPassword.mock.calls.map(([call]) => call.verifier === null)).toEqual([
      false,
      true,
    ]);
    authorization.authorize.mockRejectedValueOnce(new AuthorizationError("PERMISSION_DENIED"));
    await expect(
      service.setMemberPassword(context, manager, { password: null }),
    ).rejects.toMatchObject({ code: "PERMISSION_DENIED" });
    expect(repository.setPassword).toHaveBeenCalledTimes(2);
  });
});

it("explains that only an owner can reset an owner's password", () => {
  expect(accountDatabaseError({ code: "ST416" })).toMatchObject({
    code: "OWNER_REQUIRED",
    httpStatus: 403,
  });
});

it("setup codes ignore case, spaces and dashes only", () => {
  expect(matchesSecretCode("abcd efgh 2345", "ABCD-EFGH-2345")).toBe(true);
  expect(matchesSecretCode("ABCD-EFGH-234", "ABCD-EFGH-2345")).toBe(false);
});
