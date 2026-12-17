import { createDatabaseClient, type DatabaseClient, type DatabaseConfiguration } from "../database";
import { assertAuthorizedOperationProof, type AuthorizedOperationContext } from "../authorization";
import {
  AdvanceStaffListResponseSchema,
  CashShiftReportResponseSchema,
  CashShiftSchema,
  type AdvanceStaffListResponse,
  type CashShift,
  type CashShiftReportResponse,
} from "../contracts/pos-cash-shifts";
import { cashShiftDatabaseError } from "./errors";

export interface OpenCashShiftCommand {
  readonly shiftId: string;
  readonly branchId: string;
  readonly registerId: string;
  readonly currency: string;
  readonly operatorMembershipId: string;
  readonly openedAt: string;
  readonly openingCashMinor: number;
  readonly note: string | null;
}

export interface CloseCashShiftCommand {
  readonly shiftId: string;
  readonly registerId: string;
  readonly operatorMembershipId: string;
  readonly closedAt: string;
  readonly countedCashMinor: number;
  readonly note: string | null;
}

export interface RecordCashMovementCommand {
  readonly movementId: string;
  readonly shiftId: string;
  readonly registerId: string;
  readonly operatorMembershipId: string;
  readonly kind: "in" | "out";
  readonly amountMinor: number;
  readonly reason: string;
  readonly occurredAt: string;
  /** SDK 0.86: a staff advance (سلفة) for this member; null for every other move. */
  readonly advanceForMembershipId: string | null;
}

export interface CashShiftReportCommand {
  readonly startDate: string;
  readonly endDate: string;
  readonly registerId: string | null;
  readonly cashierMembershipId: string | null;
}

export interface CashShiftRepository {
  open(proof: AuthorizedOperationContext, command: OpenCashShiftCommand): Promise<CashShift>;
  close(proof: AuthorizedOperationContext, command: CloseCashShiftCommand): Promise<CashShift>;
  recordMovement(
    proof: AuthorizedOperationContext,
    command: RecordCashMovementCommand,
  ): Promise<CashShift>;
  current(
    proof: AuthorizedOperationContext,
    cashierMembershipId: string,
  ): Promise<CashShift | null>;
  /** The cashier's latest shift when it was started in the current business day and is ended. */
  endedToday(
    proof: AuthorizedOperationContext,
    cashierMembershipId: string,
  ): Promise<CashShift | null>;
  report(
    proof: AuthorizedOperationContext,
    query: CashShiftReportCommand,
  ): Promise<CashShiftReportResponse>;
  /** Active staff who can get an advance from the drawer (names only). */
  advanceStaff(proof: AuthorizedOperationContext): Promise<AdvanceStaffListResponse>;
}

/** Calls the cash_drawer_private functions; the tenant and caller always come from the proof. */
export class PostgresCashShiftRepository implements CashShiftRepository {
  constructor(private readonly client: DatabaseClient) {}

  private async call(fn: string, args: Record<string, unknown>) {
    const { data, error } = await this.client.schema("cash_drawer_private").rpc(fn, args);
    if (error) throw cashShiftDatabaseError(error);
    return data as unknown;
  }

  private tenant(proof: AuthorizedOperationContext) {
    assertAuthorizedOperationProof(proof);
    return proof.authorization.tenant.id;
  }

  async open(proof: AuthorizedOperationContext, command: OpenCashShiftCommand) {
    return CashShiftSchema.parse(
      await this.call("open_shift", {
        p_tenant: this.tenant(proof),
        p_id: command.shiftId,
        p_branch: command.branchId,
        p_register: command.registerId,
        p_currency: command.currency,
        p_actor: proof.authorization.membership.id,
        p_operator: command.operatorMembershipId,
        p_opened_at: command.openedAt,
        p_opening: command.openingCashMinor,
        p_note: command.note,
      }),
    );
  }

  async close(proof: AuthorizedOperationContext, command: CloseCashShiftCommand) {
    return CashShiftSchema.parse(
      await this.call("close_shift", {
        p_tenant: this.tenant(proof),
        p_id: command.shiftId,
        p_register: command.registerId,
        p_actor: proof.authorization.membership.id,
        p_operator: command.operatorMembershipId,
        p_closed_at: command.closedAt,
        p_counted: command.countedCashMinor,
        p_note: command.note,
      }),
    );
  }

  async recordMovement(proof: AuthorizedOperationContext, command: RecordCashMovementCommand) {
    return CashShiftSchema.parse(
      await this.call("record_movement", {
        p_tenant: this.tenant(proof),
        p_id: command.movementId,
        p_shift: command.shiftId,
        p_register: command.registerId,
        p_actor: proof.authorization.membership.id,
        p_operator: command.operatorMembershipId,
        p_kind: command.kind,
        p_amount: command.amountMinor,
        p_reason: command.reason,
        p_at: command.occurredAt,
        p_advance_for: command.advanceForMembershipId,
      }),
    );
  }

  async advanceStaff(proof: AuthorizedOperationContext) {
    return AdvanceStaffListResponseSchema.parse({
      items: await this.call("advance_staff", { p_tenant: this.tenant(proof) }),
    });
  }

  async current(proof: AuthorizedOperationContext, cashierMembershipId: string) {
    const data = await this.call("current_shift", {
      p_tenant: this.tenant(proof),
      p_cashier: cashierMembershipId,
    });
    return data === null ? null : CashShiftSchema.parse(data);
  }

  async endedToday(proof: AuthorizedOperationContext, cashierMembershipId: string) {
    const data = await this.call("ended_today", {
      p_tenant: this.tenant(proof),
      p_cashier: cashierMembershipId,
    });
    return data === null ? null : CashShiftSchema.parse(data);
  }

  async report(proof: AuthorizedOperationContext, query: CashShiftReportCommand) {
    return CashShiftReportResponseSchema.parse(
      await this.call("report_cash_shifts", {
        p_tenant: this.tenant(proof),
        p_from: query.startDate,
        p_to: query.endDate,
        p_register: query.registerId,
        p_cashier: query.cashierMembershipId,
      }),
    );
  }
}

export function createCashShiftRepository(configuration: DatabaseConfiguration) {
  return new PostgresCashShiftRepository(createDatabaseClient(configuration));
}
