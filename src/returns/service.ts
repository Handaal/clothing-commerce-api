import {
  type AuthorizationContext,
  type AuthorizedOperationContext,
  type AuthorizationResource,
  type AuthorizationService,
} from "../authorization";
import { AuthorizationError } from "../authorization/errors";
import {
  CreateReturnRequestSchema,
  type CreateReturnRequest,
  type SettleRefundRequest,
} from "../contracts/management/returns";
import { PosPermission } from "../pos/model";
import { ReturnError } from "./errors";
import type { ReturnsRepository } from "./repository";
import type { PosApprovalService } from "../pos/approvals";

/** Authorization precedes all business reads/writes, including idempotent replay. The database owns
 * serialized quantity/money eligibility and the atomic return/receipt/refund transaction. */
export class ReturnsService {
  constructor(
    private readonly authorization: AuthorizationService,
    private readonly repository: ReturnsRepository,
    private readonly approvals: PosApprovalService | null = null,
  ) {}
  private async authorize(context: AuthorizationContext, orderId: string, permissionKey: string) {
    const routing = await this.repository.orderRouting(context.tenant.id, orderId);
    const resource: AuthorizationResource =
      routing.channel === "online"
        ? { kind: "brand", id: routing.brand_id }
        : { kind: "branch", id: routing.branch_id! };
    return this.authorization.authorize(context, { permissionKey, resources: [resource] });
  }
  /**
   * SDK 0.79: someone who may only sell can still start an in-store return at their till; a manager then
   * approves it. They may see returns of their own branch's sales, and hand back the money of a return
   * they made. Everyone else needs the returns permissions, as before. `limited` marks such a person.
   */
  private async authorizeAtTill(
    context: AuthorizationContext,
    orderId: string,
    permissionKey: string,
  ): Promise<{ proof: AuthorizedOperationContext; limited: boolean }> {
    try {
      return { proof: await this.authorize(context, orderId, permissionKey), limited: false };
    } catch (error) {
      if (!(error instanceof AuthorizationError) || error.code !== "PERMISSION_DENIED") throw error;
      const routing = await this.repository.orderRouting(context.tenant.id, orderId);
      if (routing.channel !== "pos" || routing.branch_id === null) throw error;
      try {
        const proof = await this.authorization.authorize(context, {
          permissionKey: PosPermission.createOrder,
          resources: [{ kind: "branch", id: routing.branch_id }],
        });
        return { proof, limited: true };
      } catch (fallback) {
        if (fallback instanceof AuthorizationError) throw error;
        throw fallback;
      }
    }
  }
  async eligibility(context: AuthorizationContext, orderId: string) {
    const { proof } = await this.authorizeAtTill(context, orderId, "returns.read");
    const eligibility = await this.repository.eligibility(proof, orderId);
    return { ...eligibility, approvalRequired: await this.needsApproval(context, orderId) };
  }
  /** Whether this person may only return with a manager's approval at the till. */
  private async needsApproval(context: AuthorizationContext, orderId: string) {
    try {
      const create = await this.authorizeAtTill(context, orderId, "returns.create");
      const refund = await this.authorizeAtTill(context, orderId, "payments.refund");
      return create.limited || refund.limited;
    } catch (error) {
      if (error instanceof AuthorizationError) return false;
      throw error;
    }
  }
  async history(context: AuthorizationContext, orderId: string, limit = 25, cursor?: string) {
    return this.repository.history(
      (await this.authorizeAtTill(context, orderId, "returns.read")).proof,
      orderId,
      limit,
      cursor,
    );
  }
  async detail(context: AuthorizationContext, returnId: string) {
    const orderId = await this.repository.returnOrderId(context.tenant.id, returnId);
    const { proof } = await this.authorizeAtTill(context, orderId, "returns.read");
    return this.repository.detail(proof, returnId);
  }
  async create(
    context: AuthorizationContext,
    orderId: string,
    key: string,
    input: CreateReturnRequest,
    source: "admin-mobile" | "pos" | "management",
  ) {
    const parsed = CreateReturnRequestSchema.safeParse(input);
    if (!parsed.success) throw new ReturnError("INVALID_RETURN");
    const command = parsed.data;
    if (new Set(command.lines.map((l) => l.orderLineId)).size !== command.lines.length)
      throw new ReturnError("INVALID_RETURN");
    const restock = command.lines.some((l) => l.disposition === "restock");
    if (
      restock !== (command.inventoryLocationId !== null) ||
      (command.refundMode === "manual_confirmed") !== (command.settlementReference !== null)
    )
      throw new ReturnError("INVALID_RETURN");
    const { proof, limited } = await this.authorizeReturn(context, orderId, command.registerId);
    // At their own till, a person whose return a manager approves may put the items back on its shelf.
    const atOwnTill =
      limited &&
      command.inventoryLocationId !== null &&
      (await this.approvals?.registerLocation(context, command.registerId!)) ===
        command.inventoryLocationId;
    if (command.inventoryLocationId && !atOwnTill)
      await this.authorization.authorize(context, {
        permissionKey: "inventory.receive",
        resources: [{ kind: "inventory_location", id: command.inventoryLocationId }],
      });
    // SDK 0.71: a return made at a till may need a manager's approval (business setting).
    if (this.approvals && command.registerId) {
      const routing = await this.repository.orderRouting(context.tenant.id, orderId);
      await this.approvals.ensureRefundAllowed(
        context,
        routing.branch_id ?? null,
        command.approvalId,
        key,
        limited,
      );
    }
    // The approval is not part of the return intent (replays match without it).
    const { approvalId: _approvalId, ...intent } = command;
    void _approvalId;
    return this.repository.create(proof, orderId, key, source, intent);
  }
  private async authorizeReturn(
    context: AuthorizationContext,
    orderId: string,
    registerId: string | undefined,
  ) {
    if (!this.approvals || !registerId) {
      const proof = await this.authorize(context, orderId, "returns.create");
      await this.authorize(context, orderId, "payments.refund");
      return { proof, limited: false };
    }
    const create = await this.authorizeAtTill(context, orderId, "returns.create");
    const refund = await this.authorizeAtTill(context, orderId, "payments.refund");
    return { proof: create.proof, limited: create.limited || refund.limited };
  }
  async settle(
    context: AuthorizationContext,
    returnId: string,
    key: string,
    input: SettleRefundRequest,
  ) {
    const orderId = await this.repository.returnOrderId(context.tenant.id, returnId);
    const { proof, limited } = await this.authorizeAtTill(context, orderId, "payments.refund");
    // Without the refund permission, only the return this person made themselves (it was approved then).
    if (
      limited &&
      (await this.repository.detail(proof, returnId)).actorMembershipId !== context.membership.id
    )
      throw new AuthorizationError("PERMISSION_DENIED");
    return this.repository.settle(proof, returnId, key, input.settlementReference);
  }
  async summaryIfAuthorized(context: AuthorizationContext, orderId: string) {
    try {
      return await this.repository.summary(
        await this.authorize(context, orderId, "returns.read"),
        orderId,
      );
    } catch (error) {
      if (error instanceof AuthorizationError) return undefined;
      throw error;
    }
  }
}
