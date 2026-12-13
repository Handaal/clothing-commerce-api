import { z } from "zod";
import type { AuthorizationContext, AuthorizationService } from "../authorization";
import {
  RecordExpenseRequestSchema,
  RefuseDeliveryRequestSchema,
  SetOrderShipmentRequestSchema,
  type RecordExpenseRequest,
  type RefuseDeliveryRequest,
  type SetOrderShipmentRequest,
} from "../contracts/management/shop-operations";
import type { OrdersReadService } from "../orders/orders-read-service";
import { decodeReportingCursor } from "../reporting/repository";
import { ReportingPermission } from "../reporting/service";
import { ShopOperationError } from "./errors";
import type { ShopOperationsRepository } from "./repository";
import { ActivityQuerySchema, ExpenseQuerySchema, type ActivityQuery } from "./request";

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new ShopOperationError("INVALID_REQUEST");
  return result.data;
}

/**
 * Refused deliveries, courier details, shop expenses, the activity report and sizes without stock
 * (SDK 0.79). Every method authorizes before it reads or writes; the database owns the atomic work.
 */
export class ShopOperationsService {
  constructor(
    private readonly authorization: AuthorizationService,
    private readonly repository: ShopOperationsRepository,
    private readonly orders: Pick<OrdersReadService, "getOrder">,
  ) {}

  /** Whoever may ship an order may record what happened to its delivery. */
  private async authorizeDelivery(context: AuthorizationContext, orderId: string) {
    const order = await this.repository.orderBrand(context.tenant.id, orderId);
    if (!order) throw new ShopOperationError("ORDER_NOT_FOUND");
    if (order.channel !== "online") throw new ShopOperationError("ORDER_NOT_ONLINE");
    return this.authorization.authorize(context, {
      permissionKey: "orders.fulfill",
      resources: [{ kind: "brand", id: order.brandId }],
    });
  }

  async refuseDelivery(
    context: AuthorizationContext,
    orderId: string,
    input: RefuseDeliveryRequest,
  ) {
    const body = parse(RefuseDeliveryRequestSchema, input);
    const proof = await this.authorizeDelivery(context, orderId);
    await this.repository.refuseDelivery(proof, {
      orderId,
      reason: body.reason ?? null,
      restock: body.restock,
    });
    return this.orders.getOrder(context, orderId);
  }

  async setShipment(
    context: AuthorizationContext,
    orderId: string,
    input: SetOrderShipmentRequest,
  ) {
    const body = parse(SetOrderShipmentRequestSchema, input);
    const proof = await this.authorizeDelivery(context, orderId);
    await this.repository.setShipment(proof, {
      orderId,
      courierName: body.courierName || null,
      trackingNumber: body.trackingNumber || null,
    });
    return this.orders.getOrder(context, orderId);
  }

  /** Expenses are money the owner answers for: recording needs settings.manage, reading reports.read. */
  async recordExpense(
    context: AuthorizationContext,
    expenseId: string,
    input: RecordExpenseRequest,
  ) {
    const id = parse(z.uuid(), expenseId);
    const body = parse(RecordExpenseRequestSchema, input);
    const proof = await this.authorization.authorize(context, { permissionKey: "settings.manage" });
    return this.repository.recordExpense(proof, id, body);
  }

  async voidExpense(context: AuthorizationContext, expenseId: string) {
    const id = parse(z.uuid(), expenseId);
    const proof = await this.authorization.authorize(context, { permissionKey: "settings.manage" });
    if (!(await this.repository.voidExpense(proof, id)))
      throw new ShopOperationError("EXPENSE_NOT_FOUND");
    return { removed: true };
  }

  async listExpenses(context: AuthorizationContext, query: { startDate: string; endDate: string }) {
    const body = parse(ExpenseQuerySchema, query);
    const proof = await this.authorization.authorize(context, {
      permissionKey: ReportingPermission.read,
    });
    return this.repository.listExpenses(proof, body.startDate, body.endDate);
  }

  async activity(context: AuthorizationContext, query: ActivityQuery) {
    const body = parse(ActivityQuerySchema, query);
    const offset = decodeReportingCursor(body.cursor);
    const proof = await this.authorization.authorize(context, {
      permissionKey: ReportingPermission.read,
    });
    return this.repository.activity(proof, body, offset);
  }

  async unstocked(
    context: AuthorizationContext,
    query: { inventoryLocationId: string; search?: string },
  ) {
    const locationId = parse(z.uuid(), query.inventoryLocationId);
    const proof = await this.authorization.authorize(context, {
      permissionKey: "inventory.read",
      resources: [{ kind: "inventory_location", id: locationId }],
    });
    return {
      items: await this.repository.unstocked(proof, locationId, query.search?.trim() || null),
    };
  }
}
