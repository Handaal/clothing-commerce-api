import { z } from "zod";

import {
  CurrencySchema,
  IsoDateTimeSchema,
  NonNegativeIntegerSchema,
} from "../common/serialization";
import { paginated } from "../common/pagination";
import { OrderSummarySchema } from "./orders";

/**
 * Customers management DTOs. A customer is tenant-scoped commerce data (name/phone/email) accumulated by
 * POS captures and online checkout. The list and lookup carry lifetime aggregates (order count + spend)
 * so the storefront UI can rank and summarize without a second query; the per-customer order history is
 * served by the shared order summary shape.
 */

const UuidSchema = z.string().uuid();

export const CustomerSummarySchema = z.object({
  id: UuidSchema,
  name: z.string(),
  phone: z.string(),
  email: z.string().nullable(),
  createdAt: IsoDateTimeSchema,
  orderCount: NonNegativeIntegerSchema,
  totalSpentMinor: NonNegativeIntegerSchema,
  // Null when the customer has no placed orders yet (nothing to total/date).
  lastOrderAt: IsoDateTimeSchema.nullable(),
  currency: CurrencySchema.nullable(),
  // Outstanding installment balance in minor units (0 when nothing is owed).
  outstandingMinor: NonNegativeIntegerSchema,
});
export type CustomerSummary = z.infer<typeof CustomerSummarySchema>;

export const CustomerListResponseSchema = paginated(CustomerSummarySchema);
export type CustomerListResponse = z.infer<typeof CustomerListResponseSchema>;

// Detail is the summary plus the full contact; history is served separately (paginated orders).
export const CustomerDetailResponseSchema = CustomerSummarySchema;
export type CustomerDetailResponse = z.infer<typeof CustomerDetailResponseSchema>;

export const CustomerOrdersResponseSchema = paginated(OrderSummarySchema);
export type CustomerOrdersResponse = z.infer<typeof CustomerOrdersResponseSchema>;

// Phone lookup for the register: returns the matched customer (by normalized phone) or null.
export const CustomerLookupResponseSchema = z.object({
  customer: CustomerSummarySchema.nullable(),
});
export type CustomerLookupResponse = z.infer<typeof CustomerLookupResponseSchema>;

// ---- Installments / accounts receivable ----

// How a later installment payment was paid. Null on older rows and offline-till paydowns ("not recorded").
export const CustomerPaymentMethodSchema = z.enum(["cash", "card", "instapay", "wallet"]);
export type CustomerPaymentMethod = z.infer<typeof CustomerPaymentMethodSchema>;

// Record a customer payment against their outstanding installment balance.
export const RecordCustomerPaymentRequestSchema = z
  .object({
    amountMinor: z.number().int().positive(),
    // SDK 0.57. Optional for /api/v1 compatibility; every first-party client sends it.
    method: CustomerPaymentMethodSchema.optional(),
    paidAt: IsoDateTimeSchema.optional(),
    notes: z.string().trim().min(1).max(500).optional().nullable(),
    /** SDK 0.69: the till the payment was taken at, so cash counts toward that till's drawer. */
    registerId: z.uuid().optional(),
  })
  .strict();
export type RecordCustomerPaymentRequest = z.infer<typeof RecordCustomerPaymentRequestSchema>;

export const CustomerPaymentSchema = z.object({
  id: UuidSchema,
  customerId: UuidSchema,
  currency: CurrencySchema,
  amountMinor: NonNegativeIntegerSchema,
  // Sourced from a SECURITY DEFINER RPC via jsonb_build_object, which renders timestamptz with a numeric
  // offset (e.g. +00:00), so the offset form must be allowed (plain .datetime() accepts only a Z suffix).
  paidAt: z.string().datetime({ offset: true }),
  notes: z.string().nullable(),
  method: CustomerPaymentMethodSchema.nullable().default(null),
  actorMembershipId: UuidSchema,
  createdAt: z.string().datetime({ offset: true }),
});
export type CustomerPayment = z.infer<typeof CustomerPaymentSchema>;

// record_customer_payment returns the inserted payment plus the new outstanding balance.
export const RecordCustomerPaymentResponseSchema = CustomerPaymentSchema.extend({
  outstandingMinor: NonNegativeIntegerSchema,
});
export type RecordCustomerPaymentResponse = z.infer<typeof RecordCustomerPaymentResponseSchema>;

export const CustomerPaymentsResponseSchema = z.object({
  items: z.array(CustomerPaymentSchema),
});
export type CustomerPaymentsResponse = z.infer<typeof CustomerPaymentsResponseSchema>;

export const CustomerDueSchema = z.object({
  customerId: UuidSchema,
  customerName: z.string(),
  phone: z.string(),
  currency: CurrencySchema.nullable(),
  purchasedMinor: NonNegativeIntegerSchema,
  paidMinor: NonNegativeIntegerSchema,
  outstandingMinor: NonNegativeIntegerSchema,
  // SDK 0.57: most recent paydown, earliest pending promised-payment date, and whether that date has
  // passed while money is still owed (tenant-local day).
  lastPaymentAt: z.string().datetime({ offset: true }).nullable().default(null),
  nextDueDate: z.iso.date().nullable().default(null),
  isOverdue: z.boolean().default(false),
});
export type CustomerDue = z.infer<typeof CustomerDueSchema>;

export const CustomerDuesResponseSchema = z.object({
  items: z.array(CustomerDueSchema),
});
export type CustomerDuesResponse = z.infer<typeof CustomerDuesResponseSchema>;

// ---- Payment reminders ("promised to pay by") ----

export const CustomerReminderStatusSchema = z.enum(["pending", "done"]);
export type CustomerReminderStatus = z.infer<typeof CustomerReminderStatusSchema>;

export const CreateCustomerReminderRequestSchema = z
  .object({
    customerId: UuidSchema,
    dueDate: z.iso.date(),
    amountMinor: z.number().int().positive().max(9007199254740991).nullable().optional(),
    note: z.string().trim().min(1).max(500).nullable().optional(),
    leadDays: z.number().int().min(0).max(365).default(0),
  })
  .strict();
export type CreateCustomerReminderRequest = z.input<typeof CreateCustomerReminderRequestSchema>;

export const UpdateCustomerReminderRequestSchema = z
  .object({
    dueDate: z.iso.date().optional(),
    amountMinor: z.number().int().positive().max(9007199254740991).nullable().optional(),
    note: z.string().trim().min(1).max(500).nullable().optional(),
    leadDays: z.number().int().min(0).max(365).optional(),
    status: CustomerReminderStatusSchema.optional(),
    // Set when staff contacted the customer about the balance (e.g. sent a WhatsApp reminder).
    lastRemindedAt: IsoDateTimeSchema.nullable().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, "At least one field is required.");
export type UpdateCustomerReminderRequest = z.input<typeof UpdateCustomerReminderRequestSchema>;

export const CustomerReminderSchema = z.object({
  id: UuidSchema,
  customerId: UuidSchema,
  customerName: z.string(),
  phone: z.string(),
  dueDate: z.iso.date(),
  amountMinor: NonNegativeIntegerSchema.nullable(),
  currency: CurrencySchema,
  note: z.string().nullable(),
  leadDays: z.number().int().min(0).max(365),
  status: CustomerReminderStatusSchema,
  isDue: z.boolean(),
  isOverdue: z.boolean(),
  // The customer's current outstanding balance (0 once paid off).
  outstandingMinor: NonNegativeIntegerSchema,
  lastRemindedAt: z.string().datetime({ offset: true }).nullable(),
  actorMembershipId: UuidSchema,
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
});
export type CustomerReminder = z.infer<typeof CustomerReminderSchema>;

export const CustomerRemindersResponseSchema = z.object({ items: z.array(CustomerReminderSchema) });
export type CustomerRemindersResponse = z.infer<typeof CustomerRemindersResponseSchema>;

export const DeleteCustomerReminderResponseSchema = z.object({ id: UuidSchema });
export type DeleteCustomerReminderResponse = z.infer<typeof DeleteCustomerReminderResponseSchema>;

export const CustomerReminderListQuerySchema = z
  .object({
    customerId: UuidSchema.optional(),
    status: CustomerReminderStatusSchema.optional(),
    dueOnly: z
      .enum(["true", "false"])
      .optional()
      .transform((value) => (value === undefined ? undefined : value === "true")),
  })
  .strict();
export type CustomerReminderListQuery = z.infer<typeof CustomerReminderListQuerySchema>;
