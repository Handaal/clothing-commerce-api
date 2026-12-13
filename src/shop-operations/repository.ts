import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { assertAuthorizedOperationProof, type AuthorizedOperationContext } from "../authorization";
import {
  ActivityReportResponseSchema,
  ExpenseListResponseSchema,
  ExpenseSchema,
  UnstockedVariantSchema,
  type RecordExpenseRequest,
} from "../contracts/management/shop-operations";
import { normalizeTimestampUtc } from "../management/db-serialization";
import { encodeReportingCursor } from "../reporting/repository";
import { shopOperationDatabaseError } from "./errors";

const RawExpense = ExpenseSchema.extend({ createdAt: z.string() });
const toExpense = (row: z.infer<typeof RawExpense>) =>
  ExpenseSchema.parse({ ...row, createdAt: normalizeTimestampUtc(row.createdAt) });

/** Calls the sanctioned database functions; tenant and actor always come from the proof. */
export class ShopOperationsRepository {
  constructor(private readonly client: SupabaseClient) {}

  private async call(
    proof: AuthorizedOperationContext,
    schema: string,
    name: string,
    args: Record<string, unknown>,
  ): Promise<unknown> {
    assertAuthorizedOperationProof(proof);
    const { data, error } = await this.client
      .schema(schema)
      .rpc(name, { p_tenant: proof.authorization.tenant.id, ...args });
    if (error) throw shopOperationDatabaseError(error);
    return data;
  }

  async orderBrand(
    tenantId: string,
    orderId: string,
  ): Promise<{ channel: "pos" | "online"; brandId: string } | null> {
    const { data, error } = await this.client
      .from("orders")
      .select("channel,brand_id")
      .eq("tenant_id", tenantId)
      .eq("id", orderId)
      .maybeSingle();
    if (error) throw shopOperationDatabaseError(error);
    if (!data) return null;
    const row = z.object({ channel: z.enum(["pos", "online"]), brand_id: z.uuid() }).parse(data);
    return { channel: row.channel, brandId: row.brand_id };
  }

  async refuseDelivery(
    proof: AuthorizedOperationContext,
    input: { orderId: string; reason: string | null; restock: boolean },
  ) {
    await this.call(proof, "online_private", "record_refused_delivery", {
      p_order: input.orderId,
      p_actor: proof.authorization.membership.id,
      p_reason: input.reason,
      p_restock: input.restock,
    });
  }

  async setShipment(
    proof: AuthorizedOperationContext,
    input: { orderId: string; courierName: string | null; trackingNumber: string | null },
  ) {
    await this.call(proof, "online_private", "set_order_shipment", {
      p_order: input.orderId,
      p_actor: proof.authorization.membership.id,
      p_courier: input.courierName,
      p_tracking: input.trackingNumber,
    });
  }

  async recordExpense(
    proof: AuthorizedOperationContext,
    expenseId: string,
    input: RecordExpenseRequest,
  ) {
    return toExpense(
      RawExpense.parse(
        await this.call(proof, "settings_private", "record_expense", {
          p_id: expenseId,
          p_actor: proof.authorization.membership.id,
          p_spent_on: input.spentOn,
          p_category: input.category,
          p_amount: input.amountMinor,
          p_note: input.note ?? null,
        }),
      ),
    );
  }

  async voidExpense(proof: AuthorizedOperationContext, expenseId: string): Promise<boolean> {
    return z.boolean().parse(
      await this.call(proof, "settings_private", "void_expense", {
        p_id: expenseId,
        p_actor: proof.authorization.membership.id,
      }),
    );
  }

  async listExpenses(proof: AuthorizedOperationContext, from: string, to: string) {
    const raw = ExpenseListResponseSchema.extend({ items: z.array(RawExpense) }).parse(
      await this.call(proof, "settings_private", "list_expenses", { p_from: from, p_to: to }),
    );
    return { ...raw, items: raw.items.map(toExpense) };
  }

  async activity(
    proof: AuthorizedOperationContext,
    query: { startDate: string; endDate: string; attention: boolean; limit: number },
    offset: number,
  ) {
    const raw = z
      .object({
        pageInfo: z.object({ hasMore: z.boolean(), nextOffset: z.number().int().nullable() }),
      })
      .loose()
      .parse(
        await this.call(proof, "reporting_private", "report_activity", {
          p_from: query.startDate,
          p_to: query.endDate,
          p_attention: query.attention,
          p_limit: query.limit,
          p_offset: offset,
        }),
      );
    return ActivityReportResponseSchema.parse({
      ...raw,
      pageInfo: {
        hasMore: raw.pageInfo.hasMore,
        nextCursor:
          raw.pageInfo.nextOffset === null ? null : encodeReportingCursor(raw.pageInfo.nextOffset),
      },
    });
  }

  async unstocked(proof: AuthorizedOperationContext, locationId: string, search: string | null) {
    return z.array(UnstockedVariantSchema).parse(
      await this.call(proof, "reporting_private", "unstocked_variants", {
        p_location: locationId,
        p_search: search,
        p_limit: 1000,
      }),
    );
  }
}

export function createShopOperationsRepository(configuration: {
  readonly url: string;
  readonly serviceRoleKey: string;
}) {
  return new ShopOperationsRepository(
    createClient(configuration.url, configuration.serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    }),
  );
}
