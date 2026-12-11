import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import type { AuthorizationContext } from "../authorization";
import { AuthorizationError } from "../authorization/errors";
import type { CheckoutResult } from "../contracts/storefront/checkout";
import {
  RegisterPushDeviceRequestSchema,
  type PushDeviceResponse,
  type RegisterPushDeviceRequest,
  type UnregisterPushDeviceRequest,
} from "../contracts/management/push-devices";
import { ManagementReadPermission } from "../management/visibility";

/**
 * New-order phone alerts for Admin Mobile (SDK 0.76).
 *
 * Phones register their Expo push token; when a website order is placed the API claims the alert
 * once (a retried checkout never alerts twice) and hands the message to Expo's push service, which
 * delivers it through Apple / Google. Alerts are best-effort: a failure never affects the order.
 * Set PUSH_ALERTS_DISABLED=1 to send nothing (e.g. an installation without internet).
 */

export interface PushDevice {
  token: string;
  locale: "en" | "ar";
}

export interface PushDeviceRepository {
  register(input: {
    tenantId: string;
    membershipId: string;
    token: string;
    platform: "ios" | "android";
    locale: "en" | "ar";
  }): Promise<void>;
  unregister(input: { tenantId: string; membershipId: string; token: string }): Promise<void>;
  claimOrderAlert(tenantId: string, orderReference: string): Promise<PushDevice[]>;
  forget(tokens: string[]): Promise<void>;
}

const DeviceListSchema = z.array(
  z.object({ token: z.string(), locale: z.enum(["en", "ar"]).catch("en") }),
);

export class SupabasePushDeviceRepository implements PushDeviceRepository {
  constructor(private readonly client: SupabaseClient) {}

  private rpc(name: string, args: Record<string, unknown>) {
    return this.client.schema("online_private").rpc(name, args);
  }

  async register(input: {
    tenantId: string;
    membershipId: string;
    token: string;
    platform: "ios" | "android";
    locale: "en" | "ar";
  }) {
    const { error } = await this.rpc("register_push_device", {
      p_tenant: input.tenantId,
      p_membership: input.membershipId,
      p_token: input.token,
      p_platform: input.platform,
      p_locale: input.locale,
    });
    if (error) {
      if (error.code === "PD404") throw new AuthorizationError("PERMISSION_DENIED");
      throw new Error("An unexpected push device error occurred.");
    }
  }

  async unregister(input: { tenantId: string; membershipId: string; token: string }) {
    const { error } = await this.rpc("unregister_push_device", {
      p_tenant: input.tenantId,
      p_membership: input.membershipId,
      p_token: input.token,
    });
    if (error) throw new Error("An unexpected push device error occurred.");
  }

  async claimOrderAlert(tenantId: string, orderReference: string): Promise<PushDevice[]> {
    const { data, error } = await this.rpc("claim_order_push_alert", {
      p_tenant: tenantId,
      p_reference: orderReference,
    });
    if (error) throw new Error("An unexpected push alert error occurred.");
    return DeviceListSchema.parse(data ?? []);
  }

  async forget(tokens: string[]) {
    if (tokens.length === 0) return;
    await this.rpc("forget_push_tokens", { p_tokens: tokens });
  }
}

export function createSupabasePushDeviceRepository(configuration: {
  readonly url: string;
  readonly serviceRoleKey: string;
}): SupabasePushDeviceRepository {
  const client = createClient(configuration.url, configuration.serviceRoleKey, {
    auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: false },
  });
  return new SupabasePushDeviceRepository(client);
}

const canReadOrders = (context: AuthorizationContext) =>
  context.assignments.some((assignment) =>
    assignment.permissionKeys.includes(ManagementReadPermission.orders),
  );

export class PushDeviceService {
  constructor(private readonly repository: PushDeviceRepository) {}

  /** This phone gets new-order alerts. Members who cannot read orders are refused. */
  async register(
    context: AuthorizationContext,
    input: RegisterPushDeviceRequest,
  ): Promise<PushDeviceResponse> {
    if (!canReadOrders(context)) throw new AuthorizationError("PERMISSION_DENIED");
    const body = RegisterPushDeviceRequestSchema.parse(input);
    await this.repository.register({
      tenantId: context.tenant.id,
      membershipId: context.membership.id,
      token: body.token,
      platform: body.platform,
      locale: body.locale,
    });
    return { registered: true };
  }

  /** Stop alerting this phone. Always allowed for the member's own phone. */
  async unregister(
    context: AuthorizationContext,
    input: UnregisterPushDeviceRequest,
  ): Promise<PushDeviceResponse> {
    await this.repository.unregister({
      tenantId: context.tenant.id,
      membershipId: context.membership.id,
      token: input.token,
    });
    return { registered: false };
  }
}

/* ------------------------------------------------------------------ sending */

export interface PushMessage {
  to: string;
  title: string;
  body: string;
  sound: "default";
  priority: "high";
  data: Record<string, string>;
}

export type PushSender = (messages: PushMessage[]) => Promise<{ goneTokens: string[] }>;

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
const ExpoTicketsSchema = z.object({
  data: z
    .array(
      z.object({
        status: z.string(),
        details: z.object({ error: z.string().optional() }).partial().optional(),
      }),
    )
    .optional(),
});

/** Hands messages to Expo's push service (up to 100 per request, as Expo allows). */
export const sendWithExpo: PushSender = async (messages) => {
  const goneTokens: string[] = [];
  for (let start = 0; start < messages.length; start += 100) {
    const batch = messages.slice(start, start + 100);
    const response = await fetch(EXPO_PUSH_URL, {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify(batch),
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) continue;
    const parsed = ExpoTicketsSchema.safeParse(await response.json());
    parsed.data?.data?.forEach((ticket, index) => {
      if (ticket.details?.error === "DeviceNotRegistered") goneTokens.push(batch[index]!.to);
    });
  }
  return { goneTokens };
};

const COPY = {
  en: { title: "New website order", body: (ref: string, total: string) => `${ref} · ${total}` },
  ar: { title: "طلب جديد من الموقع", body: (ref: string, total: string) => `${ref} · ${total}` },
} as const;

/** "EGP 1,250.00" style total for the alert text. */
export function formatAlertTotal(totalMinor: number, currency: string, locale: "en" | "ar") {
  try {
    return new Intl.NumberFormat(locale === "ar" ? "ar-EG" : "en-EG", {
      style: "currency",
      currency,
    }).format(totalMinor / 100);
  } catch {
    return `${(totalMinor / 100).toFixed(2)} ${currency}`;
  }
}

export function newOrderMessages(devices: PushDevice[], order: CheckoutResult): PushMessage[] {
  return devices.map((device) => {
    const copy = COPY[device.locale];
    return {
      to: device.token,
      title: copy.title,
      body: copy.body(
        order.orderReference,
        formatAlertTotal(order.totalMinor, order.currency, device.locale),
      ),
      sound: "default",
      priority: "high",
      data: {
        kind: "new-order",
        orderReference: order.orderReference,
        href: "/orders?view=to-ship",
      },
    };
  });
}

/**
 * Alert the shop's phones about a website order. Never throws: the order is already placed and
 * the customer must get their answer whatever happens to the alert.
 */
export async function alertNewOnlineOrder(
  repository: PushDeviceRepository,
  tenantId: string,
  order: CheckoutResult,
  send: PushSender = sendWithExpo,
  environment: Record<string, string | undefined> = process.env,
): Promise<void> {
  if (environment.PUSH_ALERTS_DISABLED === "1") return;
  try {
    const devices = await repository.claimOrderAlert(tenantId, order.orderReference);
    if (devices.length === 0) return;
    const { goneTokens } = await send(newOrderMessages(devices, order));
    await repository.forget(goneTokens);
  } catch {
    // Best-effort by design (see above).
  }
}
