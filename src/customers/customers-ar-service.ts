import { z } from "zod";
import { type AuthorizationContext, type AuthorizationService } from "../authorization";
import {
  CreateCustomerReminderRequestSchema,
  CustomerReminderListQuerySchema,
  RecordCustomerPaymentRequestSchema,
  UpdateCustomerReminderRequestSchema,
  type CreateCustomerReminderRequest,
  type RecordCustomerPaymentRequest,
  type UpdateCustomerReminderRequest,
} from "../contracts/management/customers";
import { CustomerArError } from "./customers-ar-errors";
import type { CustomersArRepository } from "./customers-ar-repository";

/**
 * Customer accounts-receivable (installments) write service. Recording a paydown captures money from the
 * customer, so it is gated on `payments.capture` (the same grant a register uses to take payment); reading
 * dues and payment history reuses the commerce read grant (`orders.read`). Both gates are tenant-wide:
 * installments are a tenant-global ledger with no branch/brand scope, mirroring suppliers' payables.
 */
export const CustomerArPermission = {
  recordPayment: "payments.capture",
  // Reminders follow up on money owed, so writing them uses the same grant as taking the payment.
  writeReminder: "payments.capture",
  read: "orders.read",
} as const;

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new CustomerArError("INVALID_CUSTOMER_PAYMENT");
  return result.data;
}

export class CustomersArService {
  constructor(
    private readonly authorization: AuthorizationService,
    private readonly repository: CustomersArRepository,
  ) {}

  private authorize(context: AuthorizationContext, permissionKey: string) {
    // No resource target: the shared authorizer requires a permission-coupled tenant-wide grant.
    return this.authorization.authorize(context, { permissionKey });
  }

  async recordPayment(
    context: AuthorizationContext,
    customerId: string,
    key: string,
    input: RecordCustomerPaymentRequest,
  ) {
    return this.repository.recordPayment(
      await this.authorize(context, CustomerArPermission.recordPayment),
      parse(z.string().uuid(), customerId),
      key,
      parse(RecordCustomerPaymentRequestSchema, input),
    );
  }

  async payments(context: AuthorizationContext, customerId: string) {
    return this.repository.listPayments(
      await this.authorize(context, CustomerArPermission.read),
      parse(z.string().uuid(), customerId),
    );
  }

  async dues(context: AuthorizationContext) {
    return this.repository.dues(await this.authorize(context, CustomerArPermission.read));
  }

  async reminders(context: AuthorizationContext, query: unknown) {
    return this.repository.reminders(
      await this.authorize(context, CustomerArPermission.read),
      parse(CustomerReminderListQuerySchema, query),
    );
  }

  async createReminder(
    context: AuthorizationContext,
    key: string,
    input: CreateCustomerReminderRequest,
  ) {
    return this.repository.writeReminder(
      await this.authorize(context, CustomerArPermission.writeReminder),
      null,
      key,
      parse(CreateCustomerReminderRequestSchema, input),
    );
  }

  async updateReminder(
    context: AuthorizationContext,
    reminderId: string,
    key: string,
    input: UpdateCustomerReminderRequest,
  ) {
    return this.repository.writeReminder(
      await this.authorize(context, CustomerArPermission.writeReminder),
      parse(z.string().uuid(), reminderId),
      key,
      parse(UpdateCustomerReminderRequestSchema, input),
    );
  }

  async deleteReminder(context: AuthorizationContext, reminderId: string, key: string) {
    return this.repository.deleteReminder(
      await this.authorize(context, CustomerArPermission.writeReminder),
      parse(z.string().uuid(), reminderId),
      key,
    );
  }
}
