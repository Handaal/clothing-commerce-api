import { describe, expect, it, vi } from "vitest";
import { verifySecret } from "../../src/accounts/crypto";
import { readSetupCode } from "../../src/config/auth-environment";
import { CreateBusinessRequestSchema } from "../../src/contracts/management/onboarding";
import { IdentityMembershipResolver } from "../../src/management/identity-membership-resolver";
import type { IdentityMembershipRepository } from "../../src/management/identity-membership-resolver";
import type { BusinessSetupRepository } from "../../src/onboarding/repository";
import { BusinessSetupService } from "../../src/onboarding/service";

const details = {
  businessName: "My business",
  currency: "EGP",
  timezone: "Africa/Cairo",
  locale: "en",
  countryCode: "EG",
  ownerName: "Owner",
  username: "owner",
} as const;
const input = {
  ...details,
  setupCode: "abcd efgh-2345",
  password: "long enough secret",
  pin: "2468",
};
const response = {
  tenantId: "11111111-1111-4111-8111-111111111111",
  tenantName: "My business",
};
function setup(setupCode: string | null = "ABCD-EFGH-2345") {
  const create = vi.fn<BusinessSetupRepository["create"]>(async () => response);
  const repository = {
    phase: vi.fn(async () => "new" as const),
    create,
    storefrontSite: vi.fn(async () => null),
  };
  return { repository, create, service: new BusinessSetupService(repository, setupCode) };
}

describe("one-time business setup", () => {
  it("passes on business details and one-way verifiers, never a secret", async () => {
    const { service, create } = setup();
    await expect(service.create("request-key", input)).resolves.toEqual(response);
    const [key, saved, account] = create.mock.calls[0];
    expect(key).toBe("request-key");
    expect(saved).toEqual(details);
    expect(JSON.stringify(create.mock.calls)).not.toMatch(/long enough|2468|efgh/iu);
    expect(await verifySecret(input.password, account.password)).toBe(true);
    expect(await verifySecret(input.pin, account.pin)).toBe(true);
    expect(await verifySecret("2469", account.pin)).toBe(false);
  });
  it("refuses a wrong code or an unconfigured server before any persistence", async () => {
    const wrong = setup();
    await expect(
      wrong.service.create("key", { ...input, setupCode: "ABCD-EFGH-2346" }),
    ).rejects.toMatchObject({ code: "INVALID_SETUP_CODE", httpStatus: 403 });
    const missing = setup(null);
    await expect(missing.service.create("key", input)).rejects.toMatchObject({
      code: "SETUP_NOT_CONFIGURED",
      httpStatus: 503,
    });
    expect(wrong.create).not.toHaveBeenCalled();
    expect(missing.create).not.toHaveBeenCalled();
  });
  it("treats a blank code as unset and a short one as a configuration error", () => {
    expect(readSetupCode({})).toBeNull();
    expect(readSetupCode({ COMMERCE_SETUP_CODE: "  " })).toBeNull();
    expect(() => readSetupCode({ COMMERCE_SETUP_CODE: "1234-5678" })).toThrow();
    expect(() => readSetupCode({ COMMERCE_SETUP_CODE: "------------" })).toThrow();
  });
  it("rejects caller-selected subjects, grants and weak owner credentials", () => {
    const ok = (extra: object) => CreateBusinessRequestSchema.safeParse({ ...input, ...extra });
    expect(ok({}).success).toBe(true);
    for (const forbidden of ["subject", "userIdentityId", "tenantId", "roleId", "permissions"]) {
      expect(ok({ [forbidden]: "forged" }).success).toBe(false);
    }
    for (const bad of [
      { timezone: "Invalid/Zone" },
      { businessName: "   " },
      { username: "Has Space" },
      { password: "short" },
      { password: "my-OWNER-password" },
      { pin: "12a4" },
    ]) {
      expect(ok(bad).success).toBe(false);
    }
  });
});

it("an account without a provider binding never reaches any business", async () => {
  const repository = {
    findProviderBindings: vi.fn(async () => []),
    findUserIdentities: vi.fn(),
    findMembershipsForIdentity: vi.fn(),
    findActiveTenantSummaries: vi.fn(),
  } as IdentityMembershipRepository;
  const verifier = { verifyRequest: async () => ({ provider: "pos_pin", subject: "unknown" }) };
  await expect(
    new IdentityMembershipResolver(verifier, repository).resolve(new Request("http://localhost")),
  ).rejects.toMatchObject({ code: "PROVIDER_BINDING_MISSING" });
});
