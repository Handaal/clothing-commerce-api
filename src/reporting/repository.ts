import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import {
  InventoryReportResponseSchema,
  ReportInsightsResponseSchema,
  DailySalesReportResponseSchema,
  ProductsReportResponseSchema,
  ProductLifecycleListResponseSchema,
  ProductLifecycleResponseSchema,
  ProfitabilityReportResponseSchema,
  PromotionsReportResponseSchema,
  ReportSummaryResponseSchema,
  ReturnsReportResponseSchema,
  SalesReportResponseSchema,
  SuppliersReportResponseSchema,
} from "../contracts/management/reporting";
import { assertAuthorizedOperationProof, type AuthorizedOperationContext } from "../authorization";
import { InvalidCursorError } from "../management/cursor";
import { reportingDatabaseError } from "./errors";
import { EXPORT_DATASETS } from "./export";
import type { ReportExportDataset } from "../contracts/management/reporting-export";
import type {
  DailySalesQuery,
  InsightsQuery,
  InventoryQuery,
  ProductLifecycleListQuery,
  ProductLifecycleQuery,
  ProductsQuery,
  ProfitabilityQuery,
  PromotionsQuery,
  ReturnsQuery,
  SalesQuery,
  SuppliersQuery,
  SummaryQuery,
} from "./request";

/**
 * The reporting read boundary. Every method derives the tenant from the verified authorization proof and
 * calls one sanctioned reporting_private RPC; no report SQL, aggregation, or currency math lives in TS.
 * The database returns an offset-based `pageInfo`; the repository re-encodes it as the platform's opaque
 * forward cursor so clients never construct offsets or URLs.
 */

export function encodeReportingCursor(offset: number): string {
  return Buffer.from(JSON.stringify({ v: 1, o: offset })).toString("base64url");
}

export function decodeReportingCursor(cursor: string | undefined): number {
  if (cursor === undefined) return 0;
  try {
    const value = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as unknown;
    if (
      typeof value === "object" &&
      value !== null &&
      (value as { v?: unknown }).v === 1 &&
      Number.isSafeInteger((value as { o?: unknown }).o) &&
      (value as { o: number }).o >= 0
    ) {
      return (value as { o: number }).o;
    }
  } catch {
    // fall through
  }
  throw new InvalidCursorError();
}

/** Rewrites the DB `{ hasMore, nextOffset }` page info to the external `{ hasMore, nextCursor }`. */
function withCursor(raw: unknown): unknown {
  if (
    typeof raw === "object" &&
    raw !== null &&
    typeof (raw as { pageInfo?: unknown }).pageInfo === "object" &&
    (raw as { pageInfo: { nextOffset?: unknown } }).pageInfo !== null
  ) {
    const record = raw as { pageInfo: { hasMore: boolean; nextOffset: number | null } };
    const nextOffset = record.pageInfo.nextOffset;
    return {
      ...record,
      pageInfo: {
        hasMore: record.pageInfo.hasMore,
        nextCursor: nextOffset === null ? null : encodeReportingCursor(nextOffset),
      },
    };
  }
  return raw;
}

export class ReportingRepository {
  constructor(private readonly client: SupabaseClient) {}

  private tenant(proof: AuthorizedOperationContext) {
    assertAuthorizedOperationProof(proof);
    return proof.authorization.tenant.id;
  }

  private async call(fn: string, args: Record<string, unknown>) {
    const { data, error } = await this.client.schema("reporting_private").rpc(fn, args);
    if (error) throw reportingDatabaseError(error);
    return data;
  }

  async summary(proof: AuthorizedOperationContext, query: SummaryQuery) {
    return ReportSummaryResponseSchema.parse(
      await this.call("report_summary", {
        p_tenant: this.tenant(proof),
        p_from: query.startDate,
        p_to: query.endDate,
      }),
    );
  }

  async sales(proof: AuthorizedOperationContext, query: SalesQuery) {
    return SalesReportResponseSchema.parse(
      await this.call("report_sales", {
        p_tenant: this.tenant(proof),
        p_from: query.startDate,
        p_to: query.endDate,
        p_view: query.view,
        p_bucket: query.bucket,
      }),
    );
  }

  async products(proof: AuthorizedOperationContext, query: ProductsQuery) {
    return ProductsReportResponseSchema.parse(
      withCursor(
        await this.call("report_products", {
          p_tenant: this.tenant(proof),
          p_from: query.startDate,
          p_to: query.endDate,
          p_level: query.level,
          p_view: query.view,
          p_limit: query.limit,
          p_offset: decodeReportingCursor(query.cursor),
        }),
      ),
    );
  }

  async inventory(
    proof: AuthorizedOperationContext,
    query: Omit<InventoryQuery, "startDate" | "endDate"> & {
      startDate: string | null;
      endDate: string | null;
    },
  ) {
    return InventoryReportResponseSchema.parse(
      withCursor(
        await this.call("report_inventory", {
          p_tenant: this.tenant(proof),
          p_from: query.startDate,
          p_to: query.endDate,
          p_view: query.view,
          p_limit: query.limit,
          p_offset: decodeReportingCursor(query.cursor),
        }),
      ),
    );
  }

  async returns(proof: AuthorizedOperationContext, query: ReturnsQuery) {
    return ReturnsReportResponseSchema.parse(
      withCursor(
        await this.call("report_returns", {
          p_tenant: this.tenant(proof),
          p_from: query.startDate,
          p_to: query.endDate,
          p_view: query.view,
          p_limit: query.limit,
          p_offset: decodeReportingCursor(query.cursor),
        }),
      ),
    );
  }

  async promotions(proof: AuthorizedOperationContext, query: PromotionsQuery) {
    return PromotionsReportResponseSchema.parse(
      await this.call("report_promotions", {
        p_tenant: this.tenant(proof),
        p_from: query.startDate,
        p_to: query.endDate,
      }),
    );
  }

  async suppliers(proof: AuthorizedOperationContext, query: SuppliersQuery) {
    return SuppliersReportResponseSchema.parse(
      withCursor(
        await this.call("report_suppliers", {
          p_tenant: this.tenant(proof),
          p_from: query.startDate,
          p_to: query.endDate,
          p_limit: query.limit,
          p_offset: decodeReportingCursor(query.cursor),
        }),
      ),
    );
  }

  /** The business's saved running-low threshold (tenants.low_stock_threshold); used when ?lowStockThreshold is absent. */
  private async lowStockThreshold(tenant: string): Promise<number> {
    const { data, error } = await this.client
      .from("tenants")
      .select("low_stock_threshold")
      .eq("id", tenant)
      .single();
    if (error) throw new Error("Reporting tenant threshold lookup failed.");
    return z.object({ low_stock_threshold: z.number().int() }).parse(data).low_stock_threshold;
  }

  async insights(proof: AuthorizedOperationContext, query: InsightsQuery) {
    const tenant = this.tenant(proof);
    const [insights, customerPaymentMethods] = await Promise.all([
      this.call("report_insights", {
        p_tenant: tenant,
        p_from: query.startDate,
        p_to: query.endDate,
        p_low_stock: query.lowStockThreshold ?? (await this.lowStockThreshold(tenant)),
      }),
      this.call("report_customer_payment_methods", {
        p_tenant: tenant,
        p_from: query.startDate,
        p_to: query.endDate,
      }),
    ]);
    return ReportInsightsResponseSchema.parse({
      ...(insights as Record<string, unknown>),
      customerPaymentMethods,
    });
  }

  async dailySales(proof: AuthorizedOperationContext, query: DailySalesQuery) {
    return DailySalesReportResponseSchema.parse(
      await this.call("report_daily_sales", {
        p_tenant: this.tenant(proof),
        p_from: query.startDate,
        p_to: query.endDate,
      }),
    );
  }

  async productLifecycleList(proof: AuthorizedOperationContext, query: ProductLifecycleListQuery) {
    return ProductLifecycleListResponseSchema.parse(
      withCursor(
        await this.call("report_product_lifecycle_list", {
          p_tenant: this.tenant(proof),
          p_search: query.search ?? null,
          p_status: query.status,
          p_limit: query.limit,
          p_offset: decodeReportingCursor(query.cursor),
        }),
      ),
    );
  }

  /** Null when the product is not this business's. */
  async productLifecycle(proof: AuthorizedOperationContext, query: ProductLifecycleQuery) {
    const raw = await this.call("report_product_lifecycle", {
      p_tenant: this.tenant(proof),
      p_product: query.productId,
      p_limit: query.limit,
    });
    return raw === null ? null : ProductLifecycleResponseSchema.parse(raw);
  }

  async profitability(proof: AuthorizedOperationContext, query: ProfitabilityQuery) {
    return ProfitabilityReportResponseSchema.parse(
      withCursor(
        await this.call("report_profitability", {
          p_tenant: this.tenant(proof),
          p_limit: query.limit,
          p_offset: decodeReportingCursor(query.cursor),
        }),
      ),
    );
  }

  /**
   * Fetches one bounded export dataset. Delegates to the dataset's sanctioned reporting_private RPC, which
   * derives its own currency/period math, enforces the row bound (RP413 on overflow — never truncates),
   * and returns `{ period, rows }`. The rows are validated against the dataset's row contract here.
   */
  async export(
    proof: AuthorizedOperationContext,
    query: {
      dataset: ReportExportDataset;
      startDate: string;
      endDate: string;
      level: string;
      maxRows: number;
    },
  ) {
    const config = EXPORT_DATASETS[query.dataset];
    const args: Record<string, unknown> = {
      p_tenant: this.tenant(proof),
      p_from: query.startDate,
      p_to: query.endDate,
      p_max_rows: query.maxRows,
    };
    if (config.usesLevel) {
      args.p_level = query.level;
    }
    return config.parse(await this.call(config.rpc, args));
  }
}

export function createReportingRepository(configuration: { url: string; serviceRoleKey: string }) {
  return new ReportingRepository(
    createClient(configuration.url, configuration.serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    }),
  );
}
