import { z } from "zod";
import { paginated } from "../common/pagination";
import {
  CurrencySchema,
  IsoDateTimeSchema,
  NonNegativeIntegerSchema,
  PositiveIntegerSchema,
  SafeIntegerSchema,
} from "../common/serialization";
import { ProductDetailResponseSchema } from "./products";

/**
 * Day-to-day shop operations added in SDK 0.79 after the role audit of 2026-12-13: refused deliveries,
 * courier and tracking number, shop expenses, the activity report, receiving a whole delivery at once,
 * and reading many product details in one request.
 */
const CalendarDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/u);

// ── Refused delivery ─────────────────────────────────────────────────────────
/**
 * POST /orders/{orderId}/delivery-refused: the parcel came back unpaid. The order is closed, its
 * cash-on-delivery payment cancelled and, unless `restock` is false, the items return to the stock they
 * were shipped from. Refused once money was collected (record a return instead).
 */
export const RefuseDeliveryRequestSchema = z.strictObject({
  restock: z.boolean(),
  reason: z.string().trim().min(1).max(500).optional(),
});
export type RefuseDeliveryRequest = z.infer<typeof RefuseDeliveryRequestSchema>;

// ── Courier and tracking number ──────────────────────────────────────────────
/** PUT /orders/{orderId}/shipment. Both may be corrected later; null clears one. */
export const OrderShipmentSchema = z.object({
  courierName: z.string().nullable(),
  trackingNumber: z.string().nullable(),
});
export type OrderShipment = z.infer<typeof OrderShipmentSchema>;
export const SetOrderShipmentRequestSchema = z.strictObject({
  courierName: z.string().trim().max(80).nullable(),
  trackingNumber: z.string().trim().max(80).nullable(),
});
export type SetOrderShipmentRequest = z.infer<typeof SetOrderShipmentRequestSchema>;

// ── Shop expenses ────────────────────────────────────────────────────────────
export const ExpenseCategorySchema = z.enum([
  "rent",
  "utilities",
  "supplies",
  "marketing",
  "delivery",
  "maintenance",
  "other",
]);
export type ExpenseCategory = z.infer<typeof ExpenseCategorySchema>;
export const ExpenseSchema = z.object({
  id: z.uuid(),
  spentOn: CalendarDateSchema,
  category: ExpenseCategorySchema,
  amountMinor: PositiveIntegerSchema,
  currency: CurrencySchema,
  note: z.string().nullable(),
  byName: z.string().nullable(),
  createdAt: IsoDateTimeSchema,
});
export type Expense = z.infer<typeof ExpenseSchema>;
/** PUT /expenses/{expenseId}: the client picks the id, so a retry never records it twice. */
export const RecordExpenseRequestSchema = z.strictObject({
  spentOn: CalendarDateSchema,
  category: ExpenseCategorySchema,
  amountMinor: PositiveIntegerSchema,
  note: z.string().trim().max(300).nullable().optional(),
});
export type RecordExpenseRequest = z.infer<typeof RecordExpenseRequestSchema>;
export const ExpenseListResponseSchema = z.object({
  items: z.array(ExpenseSchema),
  totalMinor: NonNegativeIntegerSchema,
  currency: CurrencySchema,
});
export type ExpenseListResponse = z.infer<typeof ExpenseListResponseSchema>;
export const VoidExpenseResponseSchema = z.object({ removed: z.boolean() });

// ── Activity report ──────────────────────────────────────────────────────────
export const ActivityKindSchema = z.enum([
  "cash_in",
  "cash_out",
  "shift_closed",
  "approval_granted",
  "approval_refused",
  "discount",
  "return",
  "refund_paid",
  "order_cancelled",
  "delivery_refused",
  "customer_payment",
  "price_changed",
  "stock_adjusted",
  "expense",
  "payroll_paid",
  "setting_changed",
  "staff_changed",
]);
export type ActivityKind = z.infer<typeof ActivityKindSchema>;
/** The facts of one event; only the fields that belong to its kind are present. */
export const ActivityDetailsSchema = z
  .object({
    reason: z.string().nullable(),
    orderId: z.uuid(),
    orderNumber: z.string(),
    productId: z.uuid(),
    productName: z.string().nullable(),
    sku: z.string(),
    customerName: z.string(),
    method: z.string().nullable(),
    percent: z.number().nullable(),
    units: SafeIntegerSchema,
    previousMinor: NonNegativeIntegerSchema,
    expectedMinor: SafeIntegerSchema.nullable(),
    countedMinor: NonNegativeIntegerSchema.nullable(),
    shiftNumber: PositiveIntegerSchema,
    approvalFor: z.string(),
    requestedBy: z.string().nullable(),
    category: z.string(),
    setting: z.string().nullable(),
    fields: z.array(z.string()),
    action: z.string().nullable(),
    staffName: z.string().nullable(),
  })
  .partial();
export type ActivityDetails = z.infer<typeof ActivityDetailsSchema>;
export const ActivityItemSchema = z.object({
  id: z.string(),
  at: IsoDateTimeSchema,
  kind: ActivityKindSchema,
  /** Worth an owner's look: money out, a mismatch, an approval, a price, staff or settings change. */
  attention: z.boolean(),
  actorName: z.string().nullable(),
  amountMinor: SafeIntegerSchema.nullable(),
  currency: CurrencySchema,
  details: ActivityDetailsSchema,
});
export type ActivityItem = z.infer<typeof ActivityItemSchema>;
export const ActivityReportResponseSchema = paginated(ActivityItemSchema).extend({
  period: z.object({
    timezone: z.string(),
    fromInclusive: IsoDateTimeSchema,
    toExclusive: IsoDateTimeSchema,
  }),
  totalCount: NonNegativeIntegerSchema,
  attentionCount: NonNegativeIntegerSchema,
});
export type ActivityReportResponse = z.infer<typeof ActivityReportResponseSchema>;

// ── Receiving a whole delivery ───────────────────────────────────────────────
/** POST /inventory/receipts/bulk: every size of a delivery in one operation. All or nothing. */
export const ReceiveManyRequestSchema = z.strictObject({
  inventoryLocationId: z.uuid(),
  lines: z
    .array(z.strictObject({ variantId: z.uuid(), quantity: PositiveIntegerSchema }))
    .min(1)
    .max(200),
  supplierId: z.uuid().optional(),
  supplierReference: z.string().trim().min(1).max(200).optional(),
  note: z.string().trim().min(1).max(500).optional(),
});
export type ReceiveManyRequest = z.infer<typeof ReceiveManyRequestSchema>;
export const ReceiveManyResponseSchema = z.object({
  operationId: z.uuid(),
  totalQuantity: PositiveIntegerSchema,
});
export type ReceiveManyResponse = z.infer<typeof ReceiveManyResponseSchema>;

// ── Variants without stock here ──────────────────────────────────────────────
/** GET /inventory/unstocked: active sizes that have never had stock at the location. */
export const UnstockedVariantSchema = z.object({
  variantId: z.uuid(),
  productId: z.uuid(),
  brandId: z.uuid(),
  productName: z.string(),
  sku: z.string(),
  barcode: z.string().nullable(),
  optionSummary: z.string().nullable(),
  unitCostMinor: NonNegativeIntegerSchema.nullable(),
  sellingPriceMinor: NonNegativeIntegerSchema.nullable(),
});
export type UnstockedVariant = z.infer<typeof UnstockedVariantSchema>;
export const UnstockedVariantsResponseSchema = z.object({ items: z.array(UnstockedVariantSchema) });
export type UnstockedVariantsResponse = z.infer<typeof UnstockedVariantsResponseSchema>;

// ── Many product details at once ─────────────────────────────────────────────
/** GET /products/details: the product list with each product's full detail, for tills and stock screens. */
export const ProductDetailListResponseSchema = paginated(ProductDetailResponseSchema);
export type ProductDetailListResponse = z.infer<typeof ProductDetailListResponseSchema>;
