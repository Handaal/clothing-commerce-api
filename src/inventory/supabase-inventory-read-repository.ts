import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import { toSafeInteger } from "../management/db-serialization";
import type {
  InventoryListQuery,
  InventoryListRow,
  InventoryReadRepository,
} from "./inventory-read-repository";

const IdRowSchema = z.object({ id: z.string().uuid() });
const BarcodeRowSchema = z.object({ variant_id: z.string().uuid(), value: z.string() });
const OptionRowSchema = z.object({
  variant_id: z.string().uuid(),
  product_option_values: z.object({
    display_value: z.string(),
    product_options: z.object({ position: z.number().int() }),
  }),
});
const ThresholdRowSchema = z.object({ low_stock_threshold: z.number().int() });

// One joined statement: the on-hand balance plus the variant SKU/cost, the product identity (id, brand,
// name) and the active selling price. The nested shape is PostgREST embedding across the composite FKs;
// variant_prices is a LEFT embed filtered to the active row, so a variant with no price yields an empty
// array (null selling price) rather than dropping the stock row.
const BalanceListRowSchema = z.object({
  inventory_location_id: z.string().uuid(),
  variant_id: z.string().uuid(),
  on_hand_quantity: z.union([z.number(), z.string()]),
  version: z.union([z.number(), z.string()]),
  product_variants: z.object({
    sku: z.string(),
    display_name: z.string().nullable(),
    unit_cost_minor: z.union([z.number(), z.string()]).nullable(),
    products: z.object({ id: z.string().uuid(), brand_id: z.string().uuid(), name: z.string() }),
    variant_prices: z.array(z.object({ amount_minor: z.union([z.number(), z.string()]) })),
  }),
});

function parseRows<T>(schema: z.ZodType<T>, value: unknown): T[] {
  const parsed = z.array(schema).safeParse(value);
  if (!parsed.success) {
    throw new Error("Inventory read row failed validation.");
  }
  return parsed.data;
}

function requireNoQueryError(error: unknown): void {
  if (error) {
    throw new Error("An unexpected inventory read query error occurred.");
  }
}

export class SupabaseInventoryReadRepository implements InventoryReadRepository {
  constructor(private readonly client: SupabaseClient) {}

  async inventoryLocationExistsInTenant(
    tenantId: string,
    inventoryLocationId: string,
  ): Promise<boolean> {
    const { data, error } = await this.client
      .from("inventory_locations")
      .select("id")
      .eq("tenant_id", tenantId)
      .eq("id", inventoryLocationId)
      .limit(1);
    requireNoQueryError(error);
    return parseRows(IdRowSchema, data).length === 1;
  }

  async lowStockThreshold(tenantId: string): Promise<number> {
    const { data, error } = await this.client
      .from("tenants")
      .select("low_stock_threshold")
      .eq("id", tenantId)
      .limit(1);
    requireNoQueryError(error);
    const rows = parseRows(ThresholdRowSchema, data);
    if (rows.length !== 1) {
      throw new Error("Inventory read tenant threshold was not found.");
    }
    return rows[0]!.low_stock_threshold;
  }

  /** "M · Navy" per variant, in the product's own option order. */
  private async optionSummaries(
    tenantId: string,
    variantIds: readonly string[],
  ): Promise<Map<string, string>> {
    const result = new Map<string, string>();
    if (variantIds.length === 0) return result;
    const { data, error } = await this.client
      .from("variant_option_values")
      .select(
        "variant_id,product_option_values!inner(display_value,product_options!inner(position))",
      )
      .eq("tenant_id", tenantId)
      .in("variant_id", [...variantIds]);
    requireNoQueryError(error);
    const rows = parseRows(OptionRowSchema, data).sort(
      (a, b) =>
        a.product_option_values.product_options.position -
        b.product_option_values.product_options.position,
    );
    for (const row of rows) {
      const value = row.product_option_values.display_value;
      const current = result.get(row.variant_id);
      result.set(row.variant_id, current ? `${current} · ${value}` : value);
    }
    return result;
  }

  async listBalances(query: InventoryListQuery): Promise<InventoryListRow[]> {
    let request = this.client
      .from("inventory_balances")
      .select(
        "inventory_location_id,variant_id,on_hand_quantity,version,product_variants!inner(sku,display_name,unit_cost_minor,products!inner(id,brand_id,name),variant_prices(amount_minor))",
      )
      .eq("tenant_id", query.tenantId)
      // Only the active price row contributes the selling price; archived history is excluded.
      .eq("product_variants.variant_prices.status", "active");

    // Visibility predicate FIRST (before order/cursor/limit).
    if (!query.visibility.tenantWide) {
      request = request.in("inventory_location_id", [...query.visibility.locationIds]);
    }
    if (query.filters.inventoryLocationId !== undefined) {
      request = request.eq("inventory_location_id", query.filters.inventoryLocationId);
    }
    if (query.filters.variantId !== undefined) {
      request = request.eq("variant_id", query.filters.variantId);
    }
    if (query.cursor !== null) {
      const { inventoryLocationId, variantId } = query.cursor;
      request = request.or(
        `inventory_location_id.gt.${inventoryLocationId},and(inventory_location_id.eq.${inventoryLocationId},variant_id.gt.${variantId})`,
      );
    }

    const { data, error } = await request
      .order("inventory_location_id", { ascending: true })
      .order("variant_id", { ascending: true })
      .limit(query.fetchLimit);
    requireNoQueryError(error);

    const balances = parseRows(BalanceListRowSchema, data);
    const variantIds = balances.map((row) => row.variant_id);
    const barcodeResult =
      variantIds.length > 0
        ? await this.client
            .from("variant_barcodes")
            .select("variant_id,value")
            .eq("tenant_id", query.tenantId)
            .in("variant_id", variantIds)
            .eq("is_primary", true)
            .eq("status", "active")
        : { data: [], error: null };
    requireNoQueryError(barcodeResult.error);
    const barcodes = new Map(
      parseRows(BarcodeRowSchema, barcodeResult.data).map((row) => [row.variant_id, row.value]),
    );

    const options = await this.optionSummaries(query.tenantId, variantIds);

    return balances.map((row) => ({
      balance: {
        inventoryLocationId: row.inventory_location_id,
        variantId: row.variant_id,
        productId: row.product_variants.products.id,
        brandId: row.product_variants.products.brand_id,
        productName: row.product_variants.products.name,
        sku: row.product_variants.sku,
        optionSummary: options.get(row.variant_id) ?? row.product_variants.display_name,
        barcode: barcodes.get(row.variant_id) ?? null,
        onHand: toSafeInteger(row.on_hand_quantity),
        unitCostMinor:
          row.product_variants.unit_cost_minor === null
            ? null
            : toSafeInteger(row.product_variants.unit_cost_minor),
        sellingPriceMinor:
          row.product_variants.variant_prices.length === 0
            ? null
            : toSafeInteger(row.product_variants.variant_prices[0].amount_minor),
        version: toSafeInteger(row.version),
      },
      cursor: {
        inventoryLocationId: row.inventory_location_id,
        variantId: row.variant_id,
      },
    }));
  }
}

export interface SupabaseInventoryReadRepositoryConfiguration {
  readonly url: string;
  readonly serviceRoleKey: string;
}

export function createSupabaseInventoryReadRepository(
  configuration: SupabaseInventoryReadRepositoryConfiguration,
): SupabaseInventoryReadRepository {
  const client = createClient(configuration.url, configuration.serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      detectSessionInUrl: false,
      persistSession: false,
    },
  });
  return new SupabaseInventoryReadRepository(client);
}
