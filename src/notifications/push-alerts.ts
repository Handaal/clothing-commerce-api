import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import type { AuthorizationContext } from "../authorization";
import { AuthorizationError } from "../authorization/errors";
import type { CashShift } from "../contracts/pos-cash-shifts";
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

  /** SDK 0.79: the phones of people who may read reports; empty when this alert was already sent. */
  async claimMoneyAlert(tenantId: string, reference: string): Promise<PushDevice[]> {
    const { data, error } = await this.rpc("claim_money_alert", {
      p_tenant: tenantId,
      p_reference: reference,
    });
    if (error) throw new Error("An unexpected push alert error occurred.");
    return DeviceListSchema.parse(data ?? []);
  }

  /** The end-of-day figures of every business whose day is ending and was not told yet. */
  async claimDaySummaries(at: Date): Promise<DaySummary[]> {
    const { data, error } = await this.rpc("claim_day_summaries", { p_at: at.toISOString() });
    if (error) throw new Error("An unexpected push alert error occurred.");
    return z.array(DaySummarySchema).parse(data ?? []);
  }

  async forget(tokens: string[]) {
    if (tokens.length === 0) return;
    await this.rpc("forget_push_tokens", { p_tokens: tokens });
  }
}

const DaySummarySchema = z.object({
  day: z.string(),
  currency: z.string(),
  orders: z.number().int(),
  salesMinor: z.number().int(),
  refundsMinor: z.number().int(),
  drawerDifferenceMinor: z.number().int(),
  devices: DeviceListSchema,
});
export type DaySummary = z.infer<typeof DaySummarySchema>;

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

/* ------------------------------------------------------------------ money alerts (SDK 0.79) */

const message = (
  device: PushDevice,
  title: string,
  body: string,
  data: Record<string, string>,
): PushMessage => ({ to: device.token, title, body, sound: "default", priority: "high", data });

/** A till was closed and the counted cash is not what it should be. */
export function drawerDifferenceMessages(devices: PushDevice[], shift: CashShift): PushMessage[] {
  const difference = shift.differenceMinor ?? 0;
  return devices.map((device) => {
    const amount = formatAlertTotal(Math.abs(difference), shift.currency, device.locale);
    const who = shift.cashierName ?? shift.openedByName ?? shift.registerName;
    const arabic = device.locale === "ar";
    const title = arabic
      ? difference < 0
        ? "نقص في درج النقدية"
        : "زيادة في درج النقدية"
      : difference < 0
        ? "Cash drawer is short"
        : "Cash drawer is over";
    return message(device, title, `${amount} · ${who}`, {
      kind: "drawer-difference",
      href: "/reports/activity",
    });
  });
}

export function daySummaryMessages(summary: DaySummary): PushMessage[] {
  return summary.devices.map((device) => {
    const money = (minor: number) => formatAlertTotal(minor, summary.currency, device.locale);
    const arabic = device.locale === "ar";
    const parts = [
      arabic
        ? `المبيعات ${money(summary.salesMinor)} (${summary.orders} عملية)`
        : `Sales ${money(summary.salesMinor)} (${summary.orders} ${summary.orders === 1 ? "sale" : "sales"})`,
    ];
    if (summary.refundsMinor > 0)
      parts.push(`${arabic ? "المرتجعات" : "Refunds"} ${money(summary.refundsMinor)}`);
    if (summary.drawerDifferenceMinor !== 0)
      parts.push(
        `${arabic ? "فرق الدرج" : "Drawer difference"} ${money(summary.drawerDifferenceMinor)}`,
      );
    return message(device, arabic ? "ملخص اليوم" : "Today at the shop", parts.join(" · "), {
      kind: "day-summary",
      href: "/reports",
    });
  });
}

type MoneyAlertRepository = Pick<
  SupabasePushDeviceRepository,
  "claimMoneyAlert" | "claimDaySummaries" | "forget"
>;

/** Best effort, like every alert: closing the till never depends on it. */
export async function alertDrawerDifference(
  repository: MoneyAlertRepository,
  tenantId: string,
  shift: CashShift,
  send: PushSender = sendWithExpo,
  environment: Record<string, string | undefined> = process.env,
): Promise<void> {
  if (environment.PUSH_ALERTS_DISABLED === "1" || !shift.differenceMinor) return;
  try {
    const devices = await repository.claimMoneyAlert(tenantId, `shift:${shift.id}`);
    if (devices.length === 0) return;
    const { goneTokens } = await send(drawerDifferenceMessages(devices, shift));
    await repository.forget(goneTokens);
  } catch {
    // Best-effort by design.
  }
}

/** Called every hour; the database answers once per business per day, from 21:00 its own time. */
export async function sendDaySummaries(
  repository: MoneyAlertRepository,
  at = new Date(),
  send: PushSender = sendWithExpo,
  environment: Record<string, string | undefined> = process.env,
): Promise<void> {
  if (environment.PUSH_ALERTS_DISABLED === "1") return;
  try {
    for (const summary of await repository.claimDaySummaries(at)) {
      const { goneTokens } = await send(daySummaryMessages(summary));
      await repository.forget(goneTokens);
    }
  } catch {
    // Best-effort by design.
  }
}
