import { z } from "zod";
import { PageInfoSchema } from "../common/pagination";
import { CurrencySchema, IsoDateTimeSchema, SafeIntegerSchema } from "../common/serialization";

/**
 * Phase 2Q-A reporting DTOs. Operational reporting only — NOT accounting, BI, OLAP, or forecasting. The
 * one profitability view is the simple per-item price-vs-unit-cost table (no cost-of-goods ledger). Frozen V1 definitions (see docs/reporting/reporting-core.md and ADR-038):
 *
 *  - Every report echoes its resolved `period` (tenant timezone + half-open UTC [fromInclusive,
 *    toExclusive)). Inputs are inclusive tenant-local calendar dates resolved via tenants.default_timezone.
 *  - Every monetary result is grouped by currency; currencies are NEVER summed together.
 *  - Sales KPIs are computed over Orders currently status='placed'. Gross = Σ gross_subtotal, discount =
 *    Σ discount_total, net = Σ total, AOV = round(net / orderCount) (null when orderCount = 0). A later
 *    cancel/return never rewrites historical sales, and net-after-returns is not a primary KPI.
 *  - Returns/refunds are separate event-period metrics; pending refunds are the current obligation.
 *
 * Several list views share one endpoint via a `view`/`level` selector, so the per-item shapes carry
 * view-specific optional fields; the fields present for a given `view` are documented per report.
 */

/** Money in minor units (server sums fit the JS safe-integer range). */
const MinorSchema = SafeIntegerSchema;
const QuantitySchema = SafeIntegerSchema;

export const ReportPeriodSchema = z.object({
  timezone: z.string(),
  fromInclusive: IsoDateTimeSchema,
  toExclusive: IsoDateTimeSchema,
});
export type ReportPeriod = z.infer<typeof ReportPeriodSchema>;

// ---- Summary ----
export const SalesCurrencyKpiSchema = z.object({
  currency: CurrencySchema,
  grossSalesMinor: MinorSchema,
  discountsMinor: MinorSchema,
  netSalesMinor: MinorSchema,
  orderCount: SafeIntegerSchema,
  averageOrderValueMinor: MinorSchema.nullable(),
});
export const ReturnsCurrencyKpiSchema = z.object({
  currency: CurrencySchema,
  acceptedReturnedValueMinor: MinorSchema,
  returnCount: SafeIntegerSchema,
});
export const RefundsCurrencyKpiSchema = z.object({
  currency: CurrencySchema,
  succeededRefundMinor: MinorSchema,
  pendingRefundMinor: MinorSchema,
});
export const ReportSummaryResponseSchema = z.object({
  period: ReportPeriodSchema,
  salesByCurrency: z.array(SalesCurrencyKpiSchema),
  returns: z.object({
    byCurrency: z.array(ReturnsCurrencyKpiSchema),
    refundsByCurrency: z.array(RefundsCurrencyKpiSchema),
  }),
  stock: z.object({
    totalOnHandQuantity: QuantitySchema,
    variantCount: SafeIntegerSchema,
    locationCount: SafeIntegerSchema,
  }),
  inventoryAsOf: IsoDateTimeSchema,
});
export type ReportSummaryResponse = z.infer<typeof ReportSummaryResponseSchema>;

// ---- Sales ----
export const SalesViewSchema = z.enum([
  "trend",
  "channel",
  "brand",
  "pos_branch",
  "pos_register",
  "pos_operator",
]);
export const SalesBucketSchema = z.enum(["day", "week", "month"]);
/**
 * One sales row. `currency` and the four metrics are always present; the dimension fields depend on
 * `view`: trend→bucketStart; channel→channel; brand→brandId/brandName/itemsSold; pos_branch→branchId/branchName;
 * pos_register→registerId/registerName/branchId; pos_operator→membershipId/operatorName.
 * The brand view attributes each order LINE to its own product brand (orders may mix brands): gross is
 * the brand's line totals, the order discount is shared pro rata, orderCount counts orders containing
 * the brand, and itemsSold is the brand's unit count.
 */
export const SalesReportItemSchema = z.object({
  currency: CurrencySchema,
  grossSalesMinor: MinorSchema,
  discountsMinor: MinorSchema,
  netSalesMinor: MinorSchema,
  orderCount: SafeIntegerSchema,
  bucketStart: z.string().optional(),
  channel: z.enum(["pos", "online"]).optional(),
  brandId: z.string().uuid().optional(),
  brandName: z.string().optional(),
  itemsSold: SafeIntegerSchema.optional(),
  branchId: z.string().uuid().nullable().optional(),
  branchName: z.string().optional(),
  registerId: z.string().uuid().optional(),
  registerName: z.string().optional(),
  membershipId: z.string().uuid().nullable().optional(),
  operatorName: z.string().nullable().optional(),
});
export type SalesView = z.infer<typeof SalesViewSchema>;
export type SalesBucket = z.infer<typeof SalesBucketSchema>;
export const SalesReportResponseSchema = z.object({
  period: ReportPeriodSchema,
  view: SalesViewSchema,
  bucket: SalesBucketSchema.nullable(),
  items: z.array(SalesReportItemSchema),
});
export type SalesReportItem = z.infer<typeof SalesReportItemSchema>;
export type SalesReportResponse = z.infer<typeof SalesReportResponseSchema>;

// ---- Products ----
export const ProductLevelSchema = z.enum(["product", "variant"]);
export const ProductViewSchema = z.enum(["sales", "no_sales_with_current_stock"]);
/**
 * One products row. For view=sales: currency + unitsSold/grossSalesMinor/allocatedDiscountsMinor/
 * netSalesMinor. For view=no_sales_with_current_stock: onHandQuantity (the precise V1 non-moving signal;
 * there is no "slow moving score" and no low-stock label without a persisted reorder threshold).
 * variantId/sku present at level=variant; productId/productName always present.
 */
export const ProductReportItemSchema = z.object({
  productId: z.string().uuid(),
  productName: z.string(),
  variantId: z.string().uuid().optional(),
  sku: z.string().optional(),
  currency: CurrencySchema.optional(),
  unitsSold: QuantitySchema.optional(),
  grossSalesMinor: MinorSchema.optional(),
  allocatedDiscountsMinor: MinorSchema.optional(),
  netSalesMinor: MinorSchema.optional(),
  onHandQuantity: QuantitySchema.optional(),
});
export type ProductLevel = z.infer<typeof ProductLevelSchema>;
export type ProductView = z.infer<typeof ProductViewSchema>;
export const ProductsReportResponseSchema = z.object({
  period: ReportPeriodSchema,
  level: ProductLevelSchema,
  view: ProductViewSchema,
  items: z.array(ProductReportItemSchema),
  pageInfo: PageInfoSchema,
});
export type ProductReportItem = z.infer<typeof ProductReportItemSchema>;
export type ProductsReportResponse = z.infer<typeof ProductsReportResponseSchema>;

// ---- Item profitability (current catalogue state, no period) ----
/**
 * One row per non-archived item (variant) and active selling-price currency. `profitMinor` = selling
 * price − unit cost; `marginBasisPoints` = profit / selling price × 10 000 (e.g. 2917 = 29.17 %). Cost
 * and both derived fields are null when no unit cost is recorded for the item.
 */
export const ProfitabilityReportItemSchema = z.object({
  productId: z.string().uuid(),
  productName: z.string(),
  variantId: z.string().uuid(),
  sku: z.string(),
  variantName: z.string().nullable(),
  currency: CurrencySchema,
  sellingPriceMinor: MinorSchema,
  unitCostMinor: MinorSchema.nullable(),
  profitMinor: SafeIntegerSchema.nullable(),
  marginBasisPoints: SafeIntegerSchema.nullable(),
});
export const ProfitabilityReportResponseSchema = z.object({
  items: z.array(ProfitabilityReportItemSchema),
  pageInfo: PageInfoSchema,
});
export type ProfitabilityReportItem = z.infer<typeof ProfitabilityReportItemSchema>;
export type ProfitabilityReportResponse = z.infer<typeof ProfitabilityReportResponseSchema>;

// ---- Inventory ----
export const InventoryViewSchema = z.enum([
  "balances",
  "movements",
  "receipts",
  "transfers",
  "adjustments",
]);
/**
 * One inventory row. balances (current state, not as-of): variantId/sku/productId/productName/
 * inventoryLocationId/locationName/branchId/onHandQuantity/version. movements: operationId/operationType/
 * occurredAt/variantId/sku/inventoryLocationId/locationName/quantityDelta. receipts|transfers|
 * adjustments: operationId/operationType/occurredAt/actorMembershipId/notes/supplierId/supplierName/
 * lineCount/unitsIn/unitsOut.
 */
export const InventoryReportItemSchema = z.object({
  variantId: z.string().uuid().optional(),
  sku: z.string().optional(),
  productId: z.string().uuid().optional(),
  productName: z.string().optional(),
  inventoryLocationId: z.string().uuid().optional(),
  locationName: z.string().optional(),
  branchId: z.string().uuid().nullable().optional(),
  onHandQuantity: QuantitySchema.optional(),
  version: SafeIntegerSchema.optional(),
  operationId: z.string().uuid().optional(),
  operationType: z.string().optional(),
  occurredAt: IsoDateTimeSchema.optional(),
  actorMembershipId: z.string().uuid().nullable().optional(),
  notes: z.string().nullable().optional(),
  supplierId: z.string().uuid().nullable().optional(),
  supplierName: z.string().nullable().optional(),
  lineCount: SafeIntegerSchema.optional(),
  unitsIn: QuantitySchema.optional(),
  unitsOut: QuantitySchema.optional(),
  quantityDelta: SafeIntegerSchema.optional(),
});
export type InventoryView = z.infer<typeof InventoryViewSchema>;
export const InventoryReportResponseSchema = z.object({
  period: ReportPeriodSchema.nullable(),
  view: InventoryViewSchema,
  items: z.array(InventoryReportItemSchema),
  asOf: IsoDateTimeSchema.nullable(),
  pageInfo: PageInfoSchema,
});
export type InventoryReportItem = z.infer<typeof InventoryReportItemSchema>;
export type InventoryReportResponse = z.infer<typeof InventoryReportResponseSchema>;

// ---- Returns ----
export const ReturnsViewSchema = z.enum(["summary", "products", "variants"]);
export const ReturnsSummaryByCurrencySchema = z.object({
  currency: CurrencySchema,
  acceptedReturnedValueMinor: MinorSchema,
  returnCount: SafeIntegerSchema,
  succeededRefundMinor: MinorSchema,
  pendingRefundMinor: MinorSchema,
});
export const ReturnsReportItemSchema = z.object({
  productId: z.string().uuid(),
  productName: z.string(),
  variantId: z.string().uuid().optional(),
  sku: z.string().optional(),
  currency: CurrencySchema,
  returnedQuantity: QuantitySchema,
  returnedValueMinor: MinorSchema,
});
export type ReturnsView = z.infer<typeof ReturnsViewSchema>;
export const ReturnsReportResponseSchema = z.object({
  period: ReportPeriodSchema,
  view: ReturnsViewSchema,
  summary: z
    .object({
      byCurrency: z.array(ReturnsSummaryByCurrencySchema),
      byDisposition: z.array(
        z.object({ disposition: z.string(), returnedQuantity: QuantitySchema }),
      ),
    })
    .optional(),
  items: z.array(ReturnsReportItemSchema).optional(),
  pageInfo: PageInfoSchema.optional(),
});
export type ReturnsReportItem = z.infer<typeof ReturnsReportItemSchema>;
export type ReturnsReportResponse = z.infer<typeof ReturnsReportResponseSchema>;

// ---- Promotions ----
export const PromotionsReportItemSchema = z.object({
  promotionId: z.string().uuid(),
  promotionName: z.string().nullable(),
  codeSnapshot: z.string().nullable(),
  currency: CurrencySchema,
  redemptionCount: SafeIntegerSchema,
  discountAmountMinor: MinorSchema,
  orderCount: SafeIntegerSchema,
  grossSalesMinor: MinorSchema,
  netSalesMinor: MinorSchema,
  cancelledOrderCount: SafeIntegerSchema,
});
export const PromotionsReportResponseSchema = z.object({
  period: ReportPeriodSchema,
  items: z.array(PromotionsReportItemSchema),
});
export type PromotionsReportItem = z.infer<typeof PromotionsReportItemSchema>;
export type PromotionsReportResponse = z.infer<typeof PromotionsReportResponseSchema>;

// ---- Suppliers ----
export const SuppliersReportItemSchema = z.object({
  supplierId: z.string().uuid(),
  supplierName: z.string().nullable(),
  supplierNameSnapshot: z.string().nullable(),
  receiptCount: SafeIntegerSchema,
  unitsReceived: QuantitySchema,
  lastReceiptAt: IsoDateTimeSchema.nullable(),
});
export const SuppliersReportResponseSchema = z.object({
  period: ReportPeriodSchema,
  items: z.array(SuppliersReportItemSchema),
  pageInfo: PageInfoSchema,
});
export type SuppliersReportItem = z.infer<typeof SuppliersReportItemSchema>;
export type SuppliersReportResponse = z.infer<typeof SuppliersReportResponseSchema>;

// ---- Business insights (period-bound, one read for the owner's everyday questions) ----
/**
 * Sales detail per currency. `estimatedGrossProfitMinor` = net sales of lines whose item has a unit cost
 * − units × the item's CURRENT unit cost (no historical cost ledger). Lines without a cost are left out
 * of the estimate and reported as `unitsWithoutCost` / `netSalesWithoutCostMinor`.
 */
export const InsightsSalesSchema = z.object({
  currency: CurrencySchema,
  orderCount: SafeIntegerSchema,
  netSalesMinor: MinorSchema,
  deliveryFeesMinor: MinorSchema,
  unitsSold: QuantitySchema,
  costOfGoodsMinor: MinorSchema,
  estimatedGrossProfitMinor: SafeIntegerSchema,
  netSalesWithCostMinor: MinorSchema,
  unitsWithoutCost: QuantitySchema,
  netSalesWithoutCostMinor: MinorSchema,
  /**
   * SDK 0.79: goods returned in this period (whenever they were sold) at what was paid for them, and the
   * estimated profit that went with them. Subtract both for sales and profit after returns.
   */
  returnedValueMinor: MinorSchema.optional(),
  returnedProfitMinor: SafeIntegerSchema.optional(),
});
export const InsightsPaymentMethodSchema = z.object({
  currency: CurrencySchema,
  method: z.string(),
  amountMinor: MinorSchema,
  paymentCount: SafeIntegerSchema,
});
/** Tenant-local hour of day (0–23). */
export const InsightsHourSchema = z.object({
  hour: z.number().int().min(0).max(23),
  currency: CurrencySchema,
  orderCount: SafeIntegerSchema,
  netSalesMinor: MinorSchema,
});
/** ISO weekday in the tenant timezone: 1 = Monday … 7 = Sunday. */
export const InsightsWeekdaySchema = z.object({
  weekday: z.number().int().min(1).max(7),
  currency: CurrencySchema,
  orderCount: SafeIntegerSchema,
  netSalesMinor: MinorSchema,
});
/** A product in several categories counts in each; `categoryId` null = products without a category. */
export const InsightsCategorySchema = z.object({
  categoryId: z.string().uuid().nullable(),
  categoryName: z.string().nullable(),
  currency: CurrencySchema,
  unitsSold: QuantitySchema,
  netSalesMinor: SafeIntegerSchema,
  orderCount: SafeIntegerSchema,
});
export const InsightsTopCustomerSchema = z.object({
  customerId: z.string().uuid(),
  customerName: z.string().nullable(),
  customerPhone: z.string().nullable(),
  currency: CurrencySchema,
  orderCount: SafeIntegerSchema,
  netSalesMinor: MinorSchema,
});
export const InsightsCancellationSchema = z.object({
  currency: CurrencySchema,
  channel: z.enum(["pos", "online"]),
  cancelledOrderCount: SafeIntegerSchema,
  cancelledValueMinor: MinorSchema,
});
export const InsightsStockValueSchema = z.object({
  currency: CurrencySchema,
  retailValueMinor: MinorSchema,
  costValueMinor: MinorSchema,
  unitsWithoutCost: QuantitySchema,
});
export const ReportInsightsResponseSchema = z.object({
  period: ReportPeriodSchema,
  sales: z.array(InsightsSalesSchema),
  paymentMethods: z.array(InsightsPaymentMethodSchema),
  byHour: z.array(InsightsHourSchema),
  byWeekday: z.array(InsightsWeekdaySchema),
  categories: z.array(InsightsCategorySchema),
  /** Identified customers who ordered in the period; new = first-ever order in the period. */
  customers: z.object({
    identifiedCustomers: SafeIntegerSchema,
    newCustomers: SafeIntegerSchema,
    returningCustomers: SafeIntegerSchema,
    identifiedOrders: SafeIntegerSchema,
    walkInOrders: SafeIntegerSchema,
  }),
  /** Top 10 customers per currency by net sales in the period. */
  topCustomers: z.array(InsightsTopCustomerSchema),
  /** Website orders placed in the period and where they stand now. */
  online: z.object({
    ordersPlaced: SafeIntegerSchema,
    awaitingShipment: SafeIntegerSchema,
    shipped: SafeIntegerSchema,
    cashCollected: SafeIntegerSchema,
    cancelled: SafeIntegerSchema,
  }),
  /** Cash still to collect on delivery across all open website orders (current, not period-bound). */
  onlineMoney: z.array(
    z.object({
      currency: CurrencySchema,
      codAwaitingCollectionMinor: MinorSchema,
      orderCount: SafeIntegerSchema,
    }),
  ),
  /** Orders cancelled during the period (by cancellation time). */
  cancellations: z.array(InsightsCancellationSchema),
  /** Current stock health; running low = 1…lowStockThreshold units in total. */
  stock: z.object({
    itemsInStock: SafeIntegerSchema,
    outOfStockItems: SafeIntegerSchema,
    runningLowItems: SafeIntegerSchema,
    lowStockThreshold: SafeIntegerSchema,
    unitsOnHand: QuantitySchema,
  }),
  /** Current value of the stock on hand at selling price and at unit cost. */
  stockValue: z.array(InsightsStockValueSchema),
  /**
   * Balances in the business currency. customersOwe/suppliersOwed are CURRENT outstanding amounts;
   * supplierPurchases/supplierPayments/customerPayments are within the period.
   */
  balances: z.object({
    currency: CurrencySchema,
    customersOweMinor: MinorSchema,
    customersWithBalance: SafeIntegerSchema,
    suppliersOwedMinor: MinorSchema,
    suppliersWithBalance: SafeIntegerSchema,
    supplierPurchasesMinor: MinorSchema,
    supplierPurchaseCount: SafeIntegerSchema,
    supplierPaymentsMinor: MinorSchema,
    customerPaymentsMinor: MinorSchema,
  }),
  /**
   * SDK 0.57: installment balance payments received in the period, by how they were paid. Kept apart
   * from paymentMethods (which are sale payments) so the till cash can be reconciled. method
   * "not_recorded" covers older payments and paydowns synced from an offline till.
   */
  customerPaymentMethods: z
    .array(
      z.object({
        currency: CurrencySchema,
        method: z.enum(["cash", "card", "instapay", "wallet", "not_recorded"]),
        amountMinor: MinorSchema,
        paymentCount: SafeIntegerSchema,
      }),
    )
    .default([]),
  inventoryAsOf: IsoDateTimeSchema,
});
export type ReportInsightsResponse = z.infer<typeof ReportInsightsResponseSchema>;

// ---- Daily sales (SDK 0.59): one row per tenant-local day, every day of the period present ----
export const DailySalesTopItemSchema = z.object({
  productId: z.string().uuid(),
  productName: z.string(),
  unitsSold: SafeIntegerSchema,
  netSalesMinor: MinorSchema,
});
export const DailySalesDaySchema = z.object({
  /** Tenant-local calendar date, YYYY-MM-DD. */
  date: z.string(),
  currency: CurrencySchema,
  orderCount: SafeIntegerSchema,
  posOrderCount: SafeIntegerSchema,
  onlineOrderCount: SafeIntegerSchema,
  /** Distinct identified customers (walk-ins are not counted). */
  customerCount: SafeIntegerSchema,
  unitsSold: SafeIntegerSchema,
  grossSalesMinor: MinorSchema,
  /** Promotions, vouchers and cashier discounts. */
  discountsMinor: MinorSchema,
  netSalesMinor: MinorSchema,
  deliveryFeesMinor: MinorSchema,
  averageOrderMinor: MinorSchema,
  /** Net of lines with a unit cost minus their CURRENT unit cost (an estimate). */
  estimatedGrossProfitMinor: SafeIntegerSchema,
  unitsWithoutCost: SafeIntegerSchema,
  returnCount: SafeIntegerSchema,
  returnedUnits: SafeIntegerSchema,
  refundsMinor: MinorSchema,
  /** Tenant-local hour (0-23) with the most orders; null on a day without sales. */
  peakHour: z.number().int().min(0).max(23).nullable(),
  /** Tenant-local HH:MM of the first / last sale. */
  firstSaleAt: z.string().nullable(),
  lastSaleAt: z.string().nullable(),
  paymentMethods: z.array(z.object({ method: z.string(), amountMinor: MinorSchema })),
  topItems: z.array(DailySalesTopItemSchema),
});
export const DailySalesReportResponseSchema = z.object({
  period: ReportPeriodSchema,
  days: z.array(DailySalesDaySchema),
});
export type DailySalesReportResponse = z.infer<typeof DailySalesReportResponseSchema>;
export type DailySalesDay = z.infer<typeof DailySalesDaySchema>;
export type DailySalesTopItem = z.infer<typeof DailySalesTopItemSchema>;
export type InsightsSales = z.infer<typeof InsightsSalesSchema>;
export type InsightsPaymentMethod = z.infer<typeof InsightsPaymentMethodSchema>;
export type InsightsCategory = z.infer<typeof InsightsCategorySchema>;
export type InsightsTopCustomer = z.infer<typeof InsightsTopCustomerSchema>;

// ---- Product lifecycle (SDK 0.67) ----
/** One product in the lifecycle list: current stock, units sold ever, and when it last changed. */
export const ProductLifecycleListItemSchema = z.object({
  productId: z.string().uuid(),
  name: z.string(),
  styleCode: z.string().nullable(),
  brandName: z.string().nullable(),
  archived: z.boolean(),
  createdAt: IsoDateTimeSchema,
  variantCount: QuantitySchema,
  onHandQuantity: QuantitySchema,
  unitsSold: QuantitySchema,
  lastSoldAt: IsoDateTimeSchema.nullable(),
  lastActivityAt: IsoDateTimeSchema,
});
export const ProductLifecycleListResponseSchema = z.object({
  items: z.array(ProductLifecycleListItemSchema),
  pageInfo: PageInfoSchema,
});

export const ProductLifecycleEventKindSchema = z.enum([
  "product_created",
  "variant_added",
  "price_set",
  "opening_stock",
  "stock_received",
  "stock_adjusted",
  "stock_corrected",
  "stock_transferred",
  "stock_issued",
  "sold",
  "sale_cancelled",
  "order_shipped",
  "returned",
  "added_to_sale",
  "published_online",
  "archived",
  "variant_archived",
]);
/**
 * One thing that happened to the product. `kind` decides which fields are filled; all others are absent.
 * quantity: units (stock events are signed: + in, - out; transfers give the units moved).
 * amountMinor: line net after discounts (sold), refund (returned), the price (price_set) or a fixed sale
 * discount (added_to_sale). actorName is who did it (null for website orders and system records).
 */
export const ProductLifecycleEventSchema = z.object({
  kind: ProductLifecycleEventKindSchema,
  at: IsoDateTimeSchema,
  variantId: z.string().uuid().optional(),
  variantLabel: z.string().nullable().optional(),
  quantity: SafeIntegerSchema.nullable().optional(),
  unitPriceMinor: MinorSchema.nullable().optional(),
  unitCostMinor: MinorSchema.nullable().optional(),
  amountMinor: SafeIntegerSchema.nullable().optional(),
  currency: CurrencySchema.nullable().optional(),
  percentBp: SafeIntegerSchema.nullable().optional(),
  orderNumber: z.string().nullable().optional(),
  channel: z.string().nullable().optional(),
  actorName: z.string().nullable().optional(),
  customerName: z.string().nullable().optional(),
  fromLocation: z.string().nullable().optional(),
  toLocation: z.string().nullable().optional(),
  supplierName: z.string().nullable().optional(),
  reference: z.string().nullable().optional(),
  note: z.string().nullable().optional(),
  reason: z.string().nullable().optional(),
  restocked: z.boolean().nullable().optional(),
  cancelledLater: z.boolean().nullable().optional(),
  saleName: z.string().nullable().optional(),
  startsAt: IsoDateTimeSchema.nullable().optional(),
  endsAt: IsoDateTimeSchema.nullable().optional(),
});
export const ProductLifecycleVariantSchema = z.object({
  variantId: z.string().uuid(),
  label: z.string().nullable(),
  sku: z.string(),
  archived: z.boolean(),
  priceMinor: MinorSchema.nullable(),
  currency: CurrencySchema.nullable(),
  unitCostMinor: MinorSchema.nullable(),
  onHandQuantity: QuantitySchema,
  unitsSold: QuantitySchema,
  createdAt: IsoDateTimeSchema,
});
export const ProductLifecycleSalesSchema = z.object({
  currency: CurrencySchema,
  orderCount: QuantitySchema,
  unitsSold: QuantitySchema,
  netSalesMinor: SafeIntegerSchema,
  estimatedProfitMinor: SafeIntegerSchema.nullable(),
  unitsWithoutCost: QuantitySchema,
});
export const ProductLifecycleResponseSchema = z.object({
  product: z.object({
    productId: z.string().uuid(),
    name: z.string(),
    styleCode: z.string().nullable(),
    brandName: z.string().nullable(),
    categoryNames: z.array(z.string()),
    archived: z.boolean(),
    archivedAt: IsoDateTimeSchema.nullable(),
    archiveReason: z.string().nullable(),
    onWebsite: z.boolean(),
    publishedAt: IsoDateTimeSchema.nullable(),
    createdAt: IsoDateTimeSchema,
  }),
  variants: z.array(ProductLifecycleVariantSchema),
  summary: z.object({
    onHandQuantity: QuantitySchema,
    unitsReceived: QuantitySchema,
    unitsSold: QuantitySchema,
    unitsReturned: QuantitySchema,
    firstSoldAt: IsoDateTimeSchema.nullable(),
    lastSoldAt: IsoDateTimeSchema.nullable(),
    lastReceivedAt: IsoDateTimeSchema.nullable(),
    salesByCurrency: z.array(ProductLifecycleSalesSchema),
  }),
  /** Newest first. At most `limit` events; `truncated` says older ones were left out. */
  events: z.array(ProductLifecycleEventSchema),
  eventCount: QuantitySchema,
  truncated: z.boolean(),
});
export type ProductLifecycleListItem = z.infer<typeof ProductLifecycleListItemSchema>;
export type ProductLifecycleListResponse = z.infer<typeof ProductLifecycleListResponseSchema>;
export type ProductLifecycleEventKind = z.infer<typeof ProductLifecycleEventKindSchema>;
export type ProductLifecycleEvent = z.infer<typeof ProductLifecycleEventSchema>;
export type ProductLifecycleVariant = z.infer<typeof ProductLifecycleVariantSchema>;
export type ProductLifecycleResponse = z.infer<typeof ProductLifecycleResponseSchema>;
