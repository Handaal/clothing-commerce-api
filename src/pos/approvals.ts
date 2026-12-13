import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { AuthorizationContext, AuthorizationService } from "../authorization";
import { AuthorizationError } from "../authorization/errors";
import {
  PosApprovalRequestSchema,
  type PosApprovalKind,
  type PosApprovalRequest,
  type PosApprovalResponse,
  type PosApproverListResponse,
} from "../contracts/pos-approvals";
import { PosPermission } from "./model";
import type { OverrideVerifierEntry } from "./offline-repository";
import { verifyOverrideServerPassword } from "./override-password-crypto";
import type { PosSaleRepository } from "./repository";
import { SupabaseOfflinePosRepository } from "./supabase-offline-pos-repository";

/**
 * Manager approvals at the till (SDK 0.71, copied from the Modar cafe POS). Two business settings decide
 * when a cashier needs one:
 *
 *  - `cashierDiscountLimitPercent` (default 100 = no limit): an instant discount bigger than this share of
 *    the basket needs approval from everyone except the business owner (the protected Owner role). Managers
 *    are limited too, and cannot approve their own discount.
 *  - `requireRefundApproval` (default off): a return made at a till needs approval unless the cashier holds
 *    settings.manage (owners and managers).
 *
 * The approver types their POS username and override password (ADR-042 D-6). The API checks the password
 * against the stored one-way verifier, records the outcome, and answers with a one-use approval id (10
 * minutes). The approver must hold promotions.manage (discount) or payments.refund (refund) on the till's
 * branch and must not be the cashier asking. Five refusals on a till within 10 minutes lock it for 10 minutes.
 */

const APPROVER_PERMISSION: Record<PosApprovalKind, "promotions.manage" | "payments.refund"> = {
  discount: "promotions.manage",
  refund: "payments.refund",
};

export type PosApprovalErrorCode =
  | "INVALID_APPROVAL"
  | "REGISTER_NOT_FOUND"
  | "APPROVAL_REFUSED"
  | "APPROVAL_LOCKED"
  | "APPROVAL_REQUIRED"
  | "APPROVAL_NOT_VALID";

const errors: Record<PosApprovalErrorCode, readonly [number, string]> = {
  INVALID_APPROVAL: [422, "The approval request is not valid."],
  REGISTER_NOT_FOUND: [404, "The requested till does not exist."],
  APPROVAL_REFUSED: [403, "The manager's name, PIN or password was not accepted."],
  APPROVAL_LOCKED: [429, "Too many wrong tries on this till. Wait 10 minutes and try again."],
  APPROVAL_REQUIRED: [403, "A manager must approve this at the till."],
  APPROVAL_NOT_VALID: [
    403,
    "The approval has expired, was already used, or covers a smaller amount. Ask the manager again.",
  ],
};

export class PosApprovalError extends Error {
  readonly httpStatus: number;
  constructor(readonly code: PosApprovalErrorCode) {
    super(errors[code][1]);
    this.name = "PosApprovalError";
    this.httpStatus = errors[code][0];
  }
}

export interface ApprovalSettings {
  readonly cashierDiscountLimitPercent: number;
  readonly requireRefundApproval: boolean;
}

export interface PosApproverEntry {
  readonly membershipId: string;
  readonly username: string;
  readonly displayName: string;
  readonly permissions: readonly string[];
  readonly hasPin: boolean;
  readonly hasPassword: boolean;
}

/** Checks a till PIN with the same lockout as signing in; null when it is wrong. */
export type PinCheck = (username: string, pin: string) => Promise<{ membershipId: string } | null>;

export interface PosApprovalRepository {
  roster(tenantId: string, registerId: string): Promise<OverrideVerifierEntry[]>;
  locked(tenantId: string, registerId: string): Promise<boolean>;
  record(input: {
    tenantId: string;
    registerId: string;
    kind: PosApprovalKind;
    requestedBy: string;
    approver: string | null;
    granted: boolean;
    amountMinor: number | null;
  }): Promise<{ id: string; expiresAt: string; approverName: string | null }>;
  approvers(tenantId: string, registerId: string): Promise<PosApproverEntry[]>;
  /** Uses the approval once for the command with this idempotency key; throws when not valid. */
  use(
    tenantId: string,
    approvalId: string,
    kind: PosApprovalKind,
    key: string,
    amountMinor: number | null,
  ): Promise<string>;
  settings(tenantId: string): Promise<ApprovalSettings>;
  /** Whether this person holds the protected Owner role (same rule as staff_private.holds_owner_role). */
  isOwner(tenantId: string, membershipId: string): Promise<boolean>;
}

export class PosApprovalService {
  constructor(
    private readonly authorization: AuthorizationService,
    private readonly registers: Pick<PosSaleRepository, "getRegisterContext">,
    private readonly repository: PosApprovalRepository,
    private readonly checkPin: PinCheck | null = null,
  ) {}

  /** Whether the caller holds a permission on a branch (never throws for a plain "no"). */
  async holds(context: AuthorizationContext, permissionKey: string, branchId: string | null) {
    try {
      await this.authorization.authorize(
        context,
        branchId
          ? { permissionKey, resources: [{ kind: "branch", id: branchId }] }
          : { permissionKey },
      );
      return true;
    } catch (error) {
      if (error instanceof AuthorizationError) return false;
      throw error;
    }
  }

  settings(tenantId: string) {
    return this.repository.settings(tenantId);
  }

  /** The instant-discount limit for the signed-in person: the business's limit, or 100 (none) for an owner. */
  async discountLimitPercent(context: AuthorizationContext): Promise<number> {
    const { cashierDiscountLimitPercent } = await this.repository.settings(context.tenant.id);
    if (cashierDiscountLimitPercent >= 100) return 100;
    return (await this.repository.isOwner(context.tenant.id, context.membership.id))
      ? 100
      : cashierDiscountLimitPercent;
  }

  async request(
    context: AuthorizationContext,
    input: PosApprovalRequest,
  ): Promise<PosApprovalResponse> {
    const parsed = PosApprovalRequestSchema.safeParse(input);
    if (!parsed.success) throw new PosApprovalError("INVALID_APPROVAL");
    const body = parsed.data;
    const register = await this.registers.getRegisterContext(context.tenant.id, body.registerId);
    if (!register) throw new PosApprovalError("REGISTER_NOT_FOUND");
    // Only someone who can sell on this till may ask.
    await this.authorization.authorize(context, {
      permissionKey: PosPermission.createOrder,
      resources: [{ kind: "branch", id: register.branchId }],
    });
    const tenantId = context.tenant.id;
    if (await this.repository.locked(tenantId, register.registerId))
      throw new PosApprovalError("APPROVAL_LOCKED");

    if ((body.password === undefined) === (body.pin === undefined))
      throw new PosApprovalError("INVALID_APPROVAL");
    const wanted = body.username.toLowerCase();
    const needed = APPROVER_PERMISSION[body.kind];
    const amountMinor = body.amountMinor ?? null;
    if (body.pin !== undefined) {
      // SDK 0.79: the approver's own till PIN. Wrong PINs count towards that person's sign-in lock too.
      const person = this.checkPin ? await this.checkPin(wanted, body.pin) : null;
      const approver = (await this.repository.approvers(tenantId, register.registerId)).find(
        (candidate) => candidate.membershipId === person?.membershipId,
      );
      const granted =
        approver !== undefined &&
        approver.permissions.includes(needed) &&
        approver.membershipId !== context.membership.id;
      const recorded = await this.repository.record({
        tenantId,
        registerId: register.registerId,
        kind: body.kind,
        requestedBy: context.membership.id,
        approver: granted ? approver.membershipId : null,
        granted,
        amountMinor,
      });
      if (!granted) throw new PosApprovalError("APPROVAL_REFUSED");
      return {
        approvalId: recorded.id,
        approverName: recorded.approverName,
        expiresAt: recorded.expiresAt,
      };
    }
    const entry = (await this.repository.roster(tenantId, register.registerId)).find(
      (candidate) => candidate.username.toLowerCase() === wanted,
    );
    // The password is always checked (even for an unknown name) so timing does not reveal names.
    const checked = verifyOverrideServerPassword(body.password!, entry?.verifier ?? DUMMY_VERIFIER);
    const passwordOk = entry !== undefined && checked;
    const granted =
      entry !== undefined &&
      passwordOk &&
      entry.permissions.includes(needed) &&
      entry.membershipId !== context.membership.id;
    const recorded = await this.repository.record({
      tenantId,
      registerId: register.registerId,
      kind: body.kind,
      requestedBy: context.membership.id,
      approver: granted ? entry!.membershipId : null,
      granted,
      amountMinor,
    });
    if (!granted) throw new PosApprovalError("APPROVAL_REFUSED");
    return {
      approvalId: recorded.id,
      approverName: recorded.approverName,
      expiresAt: recorded.expiresAt,
    };
  }

  /** The stock location a till sells from; null for an unknown till. */
  async registerLocation(
    context: AuthorizationContext,
    registerId: string,
  ): Promise<string | null> {
    const register = await this.registers.getRegisterContext(context.tenant.id, registerId);
    return register?.inventoryLocationId ?? null;
  }

  /** SDK 0.79: the people who may approve on this till, without the cashier asking. */
  async approvers(
    context: AuthorizationContext,
    registerId: string,
  ): Promise<PosApproverListResponse> {
    const register = await this.registers.getRegisterContext(context.tenant.id, registerId);
    if (!register) throw new PosApprovalError("REGISTER_NOT_FOUND");
    await this.authorization.authorize(context, {
      permissionKey: PosPermission.createOrder,
      resources: [{ kind: "branch", id: register.branchId }],
    });
    const entries = await this.repository.approvers(context.tenant.id, register.registerId);
    return {
      items: entries
        .filter((entry) => entry.membershipId !== context.membership.id)
        .map((entry) => ({
          username: entry.username,
          displayName: entry.displayName,
          kinds: (["discount", "refund"] as const).filter((kind) =>
            entry.permissions.includes(APPROVER_PERMISSION[kind]),
          ),
          hasPin: entry.hasPin,
          hasPassword: entry.hasPassword,
        })),
    };
  }

  /**
   * Discount rule. `percentBp` is the discount's share of what was left to pay (basis points). Throws
   * APPROVAL_REQUIRED when the seller is over the limit and sent no approval.
   */
  async ensureDiscountAllowed(
    context: AuthorizationContext,
    percentBp: number,
    approvalId: string | undefined,
    key: string,
    amountMinor: number | null = null,
  ) {
    if (percentBp <= (await this.discountLimitPercent(context)) * 100) return;
    await this.use(context, "discount", approvalId, key, amountMinor);
  }

  /**
   * Refund rule: with `requireRefundApproval`, a return at a till needs approval unless the cashier manages.
   * `always` (SDK 0.79): someone without the returns permission always needs it, whatever the setting.
   */
  async ensureRefundAllowed(
    context: AuthorizationContext,
    branchId: string | null,
    approvalId: string | undefined,
    key: string,
    always = false,
  ) {
    if (always) return this.use(context, "refund", approvalId, key);
    const { requireRefundApproval } = await this.repository.settings(context.tenant.id);
    if (!requireRefundApproval) return;
    if (await this.holds(context, "settings.manage", branchId)) return;
    await this.use(context, "refund", approvalId, key);
  }

  private async use(
    context: AuthorizationContext,
    kind: PosApprovalKind,
    approvalId: string | undefined,
    key: string,
    amountMinor: number | null = null,
  ) {
    if (!approvalId) throw new PosApprovalError("APPROVAL_REQUIRED");
    await this.repository.use(context.tenant.id, approvalId, kind, key, amountMinor);
  }
}

// A throwaway verifier so an unknown username costs the same scrypt work as a known one.
const DUMMY_VERIFIER = {
  algorithm: "scrypt-hmac-sha256-v2" as const,
  saltBase64: "AAAAAAAAAAAAAAAAAAAAAA==",
  hashBase64: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
  n: 32768,
  r: 8,
  p: 1,
  keyLength: 32,
};

const RecordedSchema = z.object({
  id: z.uuid(),
  expiresAt: z.string(),
  approverName: z.string().nullable().optional(),
});
const ApproverRowSchema = z.object({
  membership_id: z.uuid(),
  username: z.string(),
  display_name: z.string(),
  permissions: z.array(z.string()),
  has_pin: z.boolean(),
  has_password: z.boolean(),
});
const SettingsRowSchema = z.object({
  cashier_discount_limit_percent: z.number().int(),
  require_refund_approval: z.boolean(),
});

export class SupabasePosApprovalRepository implements PosApprovalRepository {
  private readonly offline: SupabaseOfflinePosRepository;
  constructor(private readonly client: SupabaseClient) {
    this.offline = new SupabaseOfflinePosRepository(client);
  }

  roster(tenantId: string, registerId: string) {
    return this.offline.getOverrideRoster(tenantId, registerId);
  }

  async locked(tenantId: string, registerId: string) {
    const { data, error } = await this.client
      .schema("staff_private")
      .rpc("pos_approval_locked", { p_tenant: tenantId, p_register: registerId });
    if (error) throw new Error("Could not check the approval lock.");
    return data === true;
  }

  async record(input: Parameters<PosApprovalRepository["record"]>[0]) {
    const { data, error } = await this.client.schema("staff_private").rpc("record_pos_approval", {
      p_tenant: input.tenantId,
      p_register: input.registerId,
      p_kind: input.kind,
      p_requested_by: input.requestedBy,
      p_approver: input.approver,
      p_granted: input.granted,
      p_amount: input.amountMinor,
    });
    if (error) throw new Error("Could not record the approval.");
    const row = RecordedSchema.parse(data);
    return {
      id: row.id,
      expiresAt: new Date(row.expiresAt).toISOString(),
      approverName: row.approverName ?? null,
    };
  }

  async approvers(tenantId: string, registerId: string): Promise<PosApproverEntry[]> {
    const { data, error } = await this.client
      .schema("staff_private")
      .rpc("pos_approvers", { p_tenant: tenantId, p_register: registerId });
    if (error) throw new Error("Could not read who may approve.");
    return z
      .array(ApproverRowSchema)
      .parse(data ?? [])
      .map((row) => ({
        membershipId: row.membership_id,
        username: row.username,
        displayName: row.display_name,
        permissions: row.permissions,
        hasPin: row.has_pin,
        hasPassword: row.has_password,
      }));
  }

  async use(
    tenantId: string,
    approvalId: string,
    kind: PosApprovalKind,
    key: string,
    amountMinor: number | null,
  ) {
    const { data, error } = await this.client.schema("staff_private").rpc("use_pos_approval", {
      p_tenant: tenantId,
      p_id: approvalId,
      p_kind: kind,
      p_key: key,
      p_amount: amountMinor,
    });
    if (error) {
      if (error.code === "AP403" || error.code === "22P02")
        throw new PosApprovalError("APPROVAL_NOT_VALID");
      throw new Error("Could not use the approval.");
    }
    return String(data);
  }

  async settings(tenantId: string): Promise<ApprovalSettings> {
    const { data, error } = await this.client
      .from("tenants")
      .select("cashier_discount_limit_percent, require_refund_approval")
      .eq("id", tenantId)
      .single();
    if (error) throw new Error("Could not read the approval settings.");
    const row = SettingsRowSchema.parse(data);
    return {
      cashierDiscountLimitPercent: row.cashier_discount_limit_percent,
      requireRefundApproval: row.require_refund_approval,
    };
  }

  async isOwner(tenantId: string, membershipId: string) {
    const { data, error } = await this.client
      .from("membership_role_assignments")
      .select("role_id")
      .eq("tenant_id", tenantId)
      .eq("membership_id", membershipId)
      .is("unassigned_at", null);
    if (error) throw new Error("Could not read the seller's roles.");
    const roleIds = z.array(z.object({ role_id: z.uuid() })).parse(data);
    if (roleIds.length === 0) return false;
    const roles = await this.client
      .from("roles")
      .select("id")
      .eq("tenant_id", tenantId)
      .eq("is_protected", true)
      .eq("normalized_name", "owner")
      .in(
        "id",
        roleIds.map((row) => row.role_id),
      )
      .limit(1);
    if (roles.error) throw new Error("Could not read the seller's roles.");
    return (roles.data ?? []).length > 0;
  }
}

export function createPosApprovalRepository(configuration: {
  url: string;
  serviceRoleKey: string;
}) {
  return new SupabasePosApprovalRepository(
    createClient(configuration.url, configuration.serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    }),
  );
}
