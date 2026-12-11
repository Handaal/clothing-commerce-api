import { describe, expect, it, vi } from "vitest";

import { AuthorizationError } from "../../src/authorization/errors";
import type { AuthorizationContext } from "../../src/authorization";
import type { CheckoutResult } from "../../src/contracts/storefront/checkout";
import {
  RegisterPushDeviceRequestSchema,
  UnregisterPushDeviceRequestSchema,
} from "../../src/contracts/management/push-devices";
import {
  alertNewOnlineOrder,
  newOrderMessages,
  PushDeviceService,
  type PushDeviceRepository,
} from "../../src/notifications/push-alerts";

const TOKEN = "ExponentPushToken[abcDEF123456]";

function repository(devices = [{ token: TOKEN, locale: "en" as const }]) {
  return {
    register: vi.fn(async () => undefined),
    unregister: vi.fn(async () => undefined),
    claimOrderAlert: vi.fn(async () => devices),
    forget: vi.fn(async () => undefined),
  } satisfies PushDeviceRepository;
}

function context(permissions: string[]): AuthorizationContext {
  return {
    authentication: { provider: "account", subject: "s" },
    userIdentity: { id: "u" },
    tenant: { id: "t1" },
    membership: { id: "m1" },
    assignments: [{ permissionKeys: permissions, scopeMode: "tenant", targets: [] } as never],
  };
}

const order = {
  orderReference: "2n1042",
  totalMinor: 125000,
  currency: "EGP",
} as CheckoutResult;

describe("push device contract", () => {
  it("accepts Expo tokens only and defaults the language", () => {
    expect(RegisterPushDeviceRequestSchema.parse({ token: TOKEN, platform: "ios" }).locale).toBe(
      "en",
    );
    expect(UnregisterPushDeviceRequestSchema.safeParse({ token: "not-a-token" }).success).toBe(
      false,
    );
  });
});

describe("PushDeviceService", () => {
  it("registers the phone for a member who can read orders", async () => {
    const repo = repository();
    const service = new PushDeviceService(repo);
    await expect(
      service.register(context(["orders.read"]), {
        token: TOKEN,
        platform: "android",
        locale: "ar",
      }),
    ).resolves.toEqual({ registered: true });
    expect(repo.register).toHaveBeenCalledWith({
      tenantId: "t1",
      membershipId: "m1",
      token: TOKEN,
      platform: "android",
      locale: "ar",
    });
  });

  it("refuses members who cannot see orders", async () => {
    const service = new PushDeviceService(repository());
    await expect(
      service.register(context(["catalog.read"]), { token: TOKEN, platform: "ios" }),
    ).rejects.toBeInstanceOf(AuthorizationError);
  });

  it("always lets a member remove their own phone", async () => {
    const repo = repository();
    await expect(
      new PushDeviceService(repo).unregister(context([]), { token: TOKEN }),
    ).resolves.toEqual({ registered: false });
    expect(repo.unregister).toHaveBeenCalledWith({
      tenantId: "t1",
      membershipId: "m1",
      token: TOKEN,
    });
  });
});

describe("new-order alerts", () => {
  it("writes the alert in each phone's language", () => {
    const [en, ar] = newOrderMessages(
      [
        { token: TOKEN, locale: "en" },
        { token: "ExpoPushToken[zzzzzzzzzz]", locale: "ar" },
      ],
      order,
    );
    expect(en?.title).toBe("New website order");
    expect(en?.body).toContain("2n1042");
    expect(en?.body).toContain("1,250");
    expect(ar?.title).toBe("طلب جديد من الموقع");
    expect(en?.data).toEqual({
      kind: "new-order",
      orderReference: "2n1042",
      href: "/orders?view=to-ship",
    });
  });

  it("sends once, and forgets phones Expo says are gone", async () => {
    const repo = repository();
    const send = vi.fn(async () => ({ goneTokens: [TOKEN] }));
    await alertNewOnlineOrder(repo, "t1", order, send, {});
    expect(repo.claimOrderAlert).toHaveBeenCalledWith("t1", "2n1042");
    expect(send).toHaveBeenCalledTimes(1);
    expect(repo.forget).toHaveBeenCalledWith([TOKEN]);
  });

  it("sends nothing when the order was already alerted or alerts are off", async () => {
    const send = vi.fn(async () => ({ goneTokens: [] }));
    await alertNewOnlineOrder(repository([]), "t1", order, send, {});
    const repo = repository();
    await alertNewOnlineOrder(repo, "t1", order, send, { PUSH_ALERTS_DISABLED: "1" });
    expect(send).not.toHaveBeenCalled();
    expect(repo.claimOrderAlert).not.toHaveBeenCalled();
  });

  it("never throws into the checkout", async () => {
    const repo = repository();
    repo.claimOrderAlert.mockRejectedValueOnce(new Error("db down"));
    await expect(alertNewOnlineOrder(repo, "t1", order, vi.fn(), {})).resolves.toBeUndefined();
  });
});
