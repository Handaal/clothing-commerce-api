import { z } from "zod";
import type { AuthorizationContext, AuthorizationService } from "../authorization";
import {
  CloseCashShiftRequestSchema,
  OpenCashShiftRequestSchema,
  RecordCashMovementRequestSchema,
  type CloseCashShiftRequest,
  type OpenCashShiftRequest,
  type RecordCashMovementRequest,
} from "../contracts/pos-cash-shifts";
import { PosPermission } from "../pos/model";
import type { PosSaleRepository } from "../pos/repository";
import { ReportingPermission } from "../reporting/service";
import { CashShiftReportQuerySchema, type CashShiftReportQuery } from "../reporting/request";
import { CashShiftError } from "./errors";
import type { CashShiftRepository } from "./repository";

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new CashShiftError("INVALID_CASH_SHIFT");
  return result.data;
}

/**
 * Cashier cash drawer shifts. A shift belongs to the cashier who opened it; opening, ending or reading it
 * at a till needs the same rights as selling on that till. The cash drawer report needs the tenant-wide
 * reports.read grant, like every other report. The tenant always comes from the authorization proof.
 */
export class CashShiftService {
  constructor(
    private readonly authorization: AuthorizationService,
    private readonly registers: Pick<PosSaleRepository, "getRegisterContext">,
    private readonly repository: CashShiftRepository,
  ) {}

  private async authorizeTill(context: AuthorizationContext, registerId: string) {
    const register = await this.registers.getRegisterContext(context.tenant.id, registerId);
    if (!register) throw new CashShiftError("REGISTER_NOT_FOUND");
    // The same authority as selling on this till (see PosSaleService.authorizeResources): the drawer
    // holds that till's sale money, so a member who cannot sell there cannot count it either.
    const onBranch = (permissionKey: string) =>
      this.authorization.authorize(context, {
        permissionKey,
        resources: [{ kind: "branch", id: register.branchId }],
      });
    const [proof] = await Promise.all([
      onBranch(PosPermission.createOrder),
      onBranch(PosPermission.fulfillOrder),
      onBranch(PosPermission.readOrder),
      onBranch(PosPermission.capturePayment),
      this.authorization.authorize(context, {
        permissionKey: PosPermission.issueInventory,
        resources: [{ kind: "inventory_location", id: register.inventoryLocationId }],
      }),
    ]);
    return { register, proof };
  }

  async open(context: AuthorizationContext, shiftId: string, input: OpenCashShiftRequest) {
    const id = parse(z.uuid(), shiftId);
    const body = parse(OpenCashShiftRequestSchema, input);
    const { register, proof } = await this.authorizeTill(context, body.registerId);
    return this.repository.open(proof, {
      shiftId: id,
      branchId: register.branchId,
      registerId: register.registerId,
      currency: register.sellingCurrency,
      operatorMembershipId: body.operatorMembershipId ?? context.membership.id,
      openedAt: body.openedAt,
      openingCashMinor: body.openingCashMinor,
      note: body.note ?? null,
    });
  }

  async close(context: AuthorizationContext, shiftId: string, input: CloseCashShiftRequest) {
    const id = parse(z.uuid(), shiftId);
    const body = parse(CloseCashShiftRequestSchema, input);
    const { register, proof } = await this.authorizeTill(context, body.registerId);
    return this.repository.close(proof, {
      shiftId: id,
      registerId: register.registerId,
      operatorMembershipId: body.operatorMembershipId ?? context.membership.id,
      closedAt: body.closedAt,
      countedCashMinor: body.countedCashMinor,
      note: body.note ?? null,
    });
  }

  /** Cash put into or taken out of the drawer during a shift (exact replay by movement id). */
  async recordMovement(
    context: AuthorizationContext,
    shiftId: string,
    movementId: string,
    input: RecordCashMovementRequest,
  ) {
    const shift = parse(z.uuid(), shiftId);
    const id = parse(z.uuid(), movementId);
    const body = parse(RecordCashMovementRequestSchema, input);
    const { register, proof } = await this.authorizeTill(context, body.registerId);
    return this.repository.recordMovement(proof, {
      movementId: id,
      shiftId: shift,
      registerId: register.registerId,
      operatorMembershipId: body.operatorMembershipId ?? context.membership.id,
      kind: body.kind,
      amountMinor: body.amountMinor,
      reason: body.reason,
      occurredAt: body.occurredAt,
      advanceForMembershipId: body.advanceForMembershipId ?? null,
    });
  }

  /** SDK 0.86: who can get a staff advance from this till's drawer (the same authority as the drawer). */
  async advanceStaff(context: AuthorizationContext, registerId: string) {
    const id = parse(z.uuid(), registerId);
    const { proof } = await this.authorizeTill(context, id);
    return this.repository.advanceStaff(proof);
  }

  /**
   * The cashier's open shift (the caller's, or the staff member signed in on the till offline); without one,
   * the shift they already ended this business day.
   */
  async current(
    context: AuthorizationContext,
    registerId: string,
    cashierMembershipId?: string | null,
  ) {
    const id = parse(z.uuid(), registerId);
    const cashier = cashierMembershipId
      ? parse(z.uuid(), cashierMembershipId)
      : context.membership.id;
    const { proof } = await this.authorizeTill(context, id);
    const shift = await this.repository.current(proof, cashier);
    return { shift, endedToday: shift ? null : await this.repository.endedToday(proof, cashier) };
  }

  async report(context: AuthorizationContext, query: CashShiftReportQuery) {
    const parsed = parse(CashShiftReportQuerySchema, query);
    const proof = await this.authorization.authorize(context, {
      permissionKey: ReportingPermission.read,
    });
    return this.repository.report(proof, {
      startDate: parsed.startDate,
      endDate: parsed.endDate,
      registerId: parsed.registerId ?? null,
      cashierMembershipId: parsed.cashierMembershipId ?? null,
    });
  }
}
