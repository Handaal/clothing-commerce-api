import { beforeEach, describe, expect, it, vi } from "vitest";
import { BusinessSetupError } from "../../src/onboarding/errors";
const mocks = vi.hoisted(() => ({ status: vi.fn(), create: vi.fn() }));
vi.mock("../../src/management/server-management-boundary", () => ({
  getManagementApiBoundary: () => ({ businessSetupService: mocks }),
}));
import { GET, POST } from "../../app/api/v1/setup/route";
const input = {
  businessName: "New shop",
  ownerName: "Owner",
  currency: "EGP",
  timezone: "Africa/Cairo",
  locale: "en",
  countryCode: "EG",
  activationKey: "good-activation-key.signature",
  username: "owner",
  password: "long enough secret",
  pin: "2468",
};
const result = {
  tenantId: "11111111-1111-4111-8111-111111111111",
  tenantName: "New shop",
};
function request(
  body: unknown = input,
  headers: Record<string, string> = { "Idempotency-Key": "same-key" },
) {
  return new Request("http://localhost/api/v1/setup", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.status.mockResolvedValue({ phase: "new" });
  mocks.create.mockResolvedValue(result);
});
describe("business setup HTTP boundary", () => {
  it("validates the command and returns the ordinary no-store/request-id envelope", async () => {
    const r = await POST(request());
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual(result);
    expect(r.headers.get("Cache-Control")).toBe("no-store");
    expect(r.headers.get("X-Request-Id")).toBeTruthy();
    expect(mocks.create).toHaveBeenCalledWith("same-key", input);
  });
  it("rejects missing keys, forged identity fields and oversized bodies before persistence", async () => {
    expect((await POST(request(input, {}))).status).toBe(400);
    expect((await POST(request({ ...input, subject: "someone-else" }))).status).toBe(400);
    expect((await POST(request({ ...input, businessName: "x".repeat(17 * 1024) }))).status).toBe(
      413,
    );
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("reports the phase publicly and maps domain conflicts without leaking persistence errors", async () => {
    const phase = await GET(new Request("http://localhost/api/v1/setup"));
    expect(await phase.json()).toEqual({ phase: "new" });
    mocks.create.mockRejectedValueOnce(new BusinessSetupError("INVALID_ACTIVATION_KEY"));
    expect((await POST(request())).status).toBe(403);
    mocks.create.mockRejectedValueOnce(new BusinessSetupError("IDEMPOTENCY_CONFLICT"));
    expect((await POST(request())).status).toBe(409);
    mocks.create.mockRejectedValueOnce(new Error("private SQL and provider subject"));
    const failure = await POST(request());
    expect(failure.status).toBe(500);
    expect(await failure.text()).not.toContain("private SQL");
  });
});
