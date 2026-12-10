import { z } from "zod";
import {
  InventoryViewSchema,
  ProductLevelSchema,
  ProductViewSchema,
  ReturnsViewSchema,
  SalesBucketSchema,
  SalesViewSchema,
} from "../contracts/management/reporting";
import { ReportExportDatasetSchema } from "../contracts/management/reporting-export";

/**
 * Reporting query schemas. Dates are inclusive tenant-local calendar dates (YYYY-MM-DD); the server
 * resolves them to a half-open UTC range via tenants.default_timezone. `limit`/`cursor` drive opaque
 * forward pagination on list-style reports; the cursor carries only an offset and never authorization.
 */

const CalendarDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/u, "Expected an ISO calendar date (YYYY-MM-DD).")
  .refine((value) => {
    // Reject impossible calendar dates (e.g. 2026-13-01): Date normalizes them, so a round-trip differs.
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }, "Expected a valid calendar date.");

const LimitSchema = z.coerce.number().int().min(1).max(200).default(50);
const CursorSchema = z.string().min(1).max(200).optional();

const dateRange = { startDate: CalendarDateSchema, endDate: CalendarDateSchema };

export const SummaryQuerySchema = z.object({ ...dateRange }).strict();
export const SalesQuerySchema = z
  .object({
    ...dateRange,
    view: SalesViewSchema.default("trend"),
    bucket: SalesBucketSchema.default("day"),
  })
  .strict();
export const ProductsQuerySchema = z
  .object({
    ...dateRange,
    level: ProductLevelSchema.default("variant"),
    view: ProductViewSchema.default("sales"),
    limit: LimitSchema,
    cursor: CursorSchema,
  })
  .strict();
export const InventoryQuerySchema = z
  .object({
    view: InventoryViewSchema.default("balances"),
    // Required for every view except `balances` (current state); enforced in the service.
    startDate: CalendarDateSchema.optional(),
    endDate: CalendarDateSchema.optional(),
    limit: LimitSchema,
    cursor: CursorSchema,
  })
  .strict();
export const ReturnsQuerySchema = z
  .object({
    ...dateRange,
    view: ReturnsViewSchema.default("summary"),
    limit: LimitSchema,
    cursor: CursorSchema,
  })
  .strict();
export const PromotionsQuerySchema = z.object({ ...dateRange }).strict();
export const SuppliersQuerySchema = z
  .object({ ...dateRange, limit: LimitSchema, cursor: CursorSchema })
  .strict();

/** Insights: running-low threshold = units on hand in total (default: the business's saved threshold). */
export const InsightsQuerySchema = z
  .object({ ...dateRange, lowStockThreshold: z.coerce.number().int().min(1).max(1000).optional() })
  .strict();

/** Cash drawer shifts that started in the period (at most 366 days), optionally for one till. */
export const CashShiftReportQuerySchema = z
  .object({
    ...dateRange,
    registerId: z.uuid().optional(),
    cashierMembershipId: z.uuid().optional(),
  })
  .strict()
  .refine(
    (q) => {
      const span =
        (Date.parse(`${q.endDate}T00:00:00Z`) - Date.parse(`${q.startDate}T00:00:00Z`)) /
        86_400_000;
      return span >= 0 && span <= 365;
    },
    { message: "Choose a period of at most 366 days." },
  );

/** Daily sales: at most 366 days (one row per day). */
export const DailySalesQuerySchema = z
  .object(dateRange)
  .strict()
  .refine(
    (q) => {
      const span =
        (Date.parse(`${q.endDate}T00:00:00Z`) - Date.parse(`${q.startDate}T00:00:00Z`)) /
        86_400_000;
      return span >= 0 && span <= 365;
    },
    { message: "Choose a period of at most 366 days." },
  );

export const ProfitabilityQuerySchema = z
  .object({ limit: LimitSchema, cursor: CursorSchema })
  .strict();

/** Product lifecycle list (SDK 0.67): search by name, style code or SKU; archived products on request. */
export const ProductLifecycleListQuerySchema = z
  .object({
    search: z.string().trim().max(100).optional(),
    status: z.enum(["active", "archived", "all"]).default("active"),
    limit: LimitSchema,
    cursor: CursorSchema,
  })
  .strict();

/** One product's history: the newest `limit` events (1-1000, default 300). */
export const ProductLifecycleQuerySchema = z
  .object({
    productId: z.string().uuid(),
    limit: z.coerce.number().int().min(1).max(1000).default(300),
  })
  .strict();

/**
 * CSV export query. The bounded `dataset` selector chooses the canonical dataset; `startDate`/`endDate`
 * carry the SAME inclusive tenant-local calendar-date semantics as the JSON reports. `level` is only
 * meaningful for the sales-products dataset (product vs variant grain) and is ignored by the others.
 */
export const ExportQuerySchema = z
  .object({
    dataset: ReportExportDatasetSchema,
    ...dateRange,
    level: ProductLevelSchema.default("variant"),
  })
  .strict();

export type SummaryQuery = z.infer<typeof SummaryQuerySchema>;
export type SalesQuery = z.infer<typeof SalesQuerySchema>;
export type ProductsQuery = z.infer<typeof ProductsQuerySchema>;
export type InventoryQuery = z.infer<typeof InventoryQuerySchema>;
export type ReturnsQuery = z.infer<typeof ReturnsQuerySchema>;
export type PromotionsQuery = z.infer<typeof PromotionsQuerySchema>;
export type SuppliersQuery = z.infer<typeof SuppliersQuerySchema>;
export type InsightsQuery = z.infer<typeof InsightsQuerySchema>;
export type DailySalesQuery = z.infer<typeof DailySalesQuerySchema>;
export type CashShiftReportQuery = z.infer<typeof CashShiftReportQuerySchema>;
export type ProfitabilityQuery = z.infer<typeof ProfitabilityQuerySchema>;
export type ProductLifecycleListQuery = z.infer<typeof ProductLifecycleListQuerySchema>;
export type ProductLifecycleQuery = z.infer<typeof ProductLifecycleQuerySchema>;
export type ExportQuery = z.infer<typeof ExportQuerySchema>;
