import { describe, expect, it, vi } from "vitest";
import { verifySecret } from "../../src/accounts/crypto";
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
  activationKey: "good-activation-key.signature",
  password: "long enough secret",
  pin: "2468",
};
const response = {
  tenantId: "11111111-1111-4111-8111-111111111111",
  tenantName: "My business",
};
function setup() {
  const activation = {
    isValid: vi.fn((key: string) => key === "good-activation-key.signature"),
    activate: vi.fn(),
  };
  const create = vi.fn<BusinessSetupRepository["create"]>(async () => response);
  const repository = {
    phase: vi.fn(async () => "new" as const),
    create,
    storefrontSite: vi.fn(async () => null),
  };
  return {
    repository,
    create,
    activation,
    service: new BusinessSetupService(repository, activation),
  };
}

describe("one-time business setup", () => {
  it("passes on business details and one-way verifiers, never a secret", async () => {
    const { service, create, activation } = setup();
    await expect(service.create("request-key", input)).resolves.toEqual(response);
    expect(activation.activate).toHaveBeenCalledWith("good-activation-key.signature");
    const [key, saved, account] = create.mock.calls[0];
    expect(key).toBe("request-key");
    expect(saved).toEqual(details);
    expect(JSON.stringify(create.mock.calls)).not.toMatch(/long enough|2468|activation-key/iu);
    expect(await verifySecret(input.password, account.password)).toBe(true);
    expect(await verifySecret(input.pin, account.pin)).toBe(true);
    expect(await verifySecret("2469", account.pin)).toBe(false);
  });
  it("refuses a key not made for this computer before saving anything", async () => {
    const wrong = setup();
    await expect(
      wrong.service.create("key", { ...input, activationKey: "someone-elses-key.signature" }),
    ).rejects.toMatchObject({ code: "INVALID_ACTIVATION_KEY", httpStatus: 403 });
    expect(wrong.activation.activate).not.toHaveBeenCalled();
    expect(wrong.create).not.toHaveBeenCalled();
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
