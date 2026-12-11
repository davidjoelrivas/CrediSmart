import { NO_PLAN_LIMITS, type PlanGate } from "../../../shared/application/plans";
import { assertOpenLoansWithinPlan } from "./plan-limits";
import {
  buildSchedule,
  InvalidLateFeeInputError,
  NO_LATE_FEE,
  type LateFeeConfig,
  calculateScheduleApr,
  checkAprCap,
  requireAprCapCompliance,
  type AprCapOverride,
  type LoanTerms,
} from "@app/domain";
import { ConflictError, NotFoundError } from "../../../shared/application/errors";
import type { RequestContext, Clock, IdGenerator, UnitOfWork } from "../../../shared/application/ports";
import type { Repositories } from "../../../shared/application/repositories";
import { approveLoan, type Loan } from "../domain/loan";
import { assertCanLend, lendingCapacity } from "./lending-capacity";
import type { LegalCapProvider } from "./ports";

export interface ApproveLoanInput {
  borrowerId: string;
  terms: LoanTerms;
  /** Obligatorio, con motivo, solo si la tasa efectiva anual supera el tope legal configurado. */
  aprCapOverride?: AprCapOverride;
  /** Política de mora pactada; por defecto no se cobra mora. */
  lateFee?: LateFeeConfig;
  /** Días de gracia antes de empezar a cobrar mora. */
  graceDays?: number;
}

export interface PreparedApproval {
  graceDays: number;
  aprBp: number;
  aprCapOverrideReason: string | null;
}

/**
 * Aprueba un préstamo: calcula su plan de cuotas y su tasa efectiva anual, verifica el
 * tope legal configurado y lo deja pendiente de firma. No mueve dinero todavía.
 */
export class ApproveLoan {
  constructor(
    private readonly deps: {
      unitOfWork: UnitOfWork<Repositories>;
      clock: Clock;
      ids: IdGenerator;
      legalCap: LegalCapProvider;
      /** Rechaza préstamos que no caben en el capital disponible. Por defecto, sí. */
      requireFunds?: boolean;
      /** El plan del prestamista limita cuántos préstamos abiertos puede tener. Sin esto, no hay límite. */
      plans?: PlanGate;
    },
  ) {}

  async execute(context: RequestContext, input: ApproveLoanInput): Promise<Loan> {
    const prepared = await this.prepare(context, input);
    return this.deps.unitOfWork.run((repositories) =>
      this.approveWithin(repositories, context, input, prepared, { checkCapacity: this.deps.requireFunds ?? true }),
    );
  }

  /** Lo que se calcula antes de abrir la transacción: plan de cuotas, TEA y tope legal. */
  async prepare(context: RequestContext, input: ApproveLoanInput): Promise<PreparedApproval> {
    const graceDays = input.graceDays ?? 0;
    if (!Number.isInteger(graceDays) || graceDays < 0 || graceDays > 60) {
      throw new InvalidLateFeeInputError("Los días de gracia deben ser un entero entre 0 y 60");
    }
    const schedule = buildSchedule(input.terms);
    const aprBp = calculateScheduleApr(input.terms.principal, input.terms.startDate, schedule);
    const aprCapBp = await this.deps.legalCap.aprCapBp(context.organizationId);
    const decision = requireAprCapCompliance(checkAprCap(aprBp, aprCapBp), input.aprCapOverride);
    return { graceDays, aprBp, aprCapOverrideReason: decision.reason };
  }

  /**
   * Aprueba dentro de una transacción ya abierta. La venta a plazos lo usa con `checkCapacity: false`: entregar un artículo no saca
   * dinero de caja, así que no depende del capital disponible para prestar. Todo lo demás (cliente activo, límite del plan, tope legal y
   * bitácora) es igual.
   */
  async approveWithin(
    repositories: Repositories,
    context: RequestContext,
    input: ApproveLoanInput,
    prepared: PreparedApproval,
    options: { checkCapacity: boolean; auditDetails?: Record<string, unknown> },
  ): Promise<Loan> {
    const approvedOn = this.deps.clock.today();
    // El cliente debe existir EN ESTA organización (un id de otra organización "no existe") y estar activo.
    const borrowerStatus = await repositories.borrowers.statusOf(context.organizationId, input.borrowerId);
    if (borrowerStatus === null) {
      throw new NotFoundError("Cliente", input.borrowerId);
    }
    if (borrowerStatus !== "ACTIVE") {
      throw new ConflictError("El cliente no está activo y no puede recibir préstamos");
    }
    await assertOpenLoansWithinPlan(repositories, this.deps.plans ?? NO_PLAN_LIMITS, context.organizationId, 1);
    // El préstamo debe caber en el capital disponible (caja y bancos menos lo ya comprometido). Sin capital, no hay préstamos.
    if (options.checkCapacity) {
      assertCanLend(await lendingCapacity(repositories, context.organizationId), input.terms.principal, "STAFF");
    }
    const loan = approveLoan({
      id: this.deps.ids.newId(),
      organizationId: context.organizationId,
      borrowerId: input.borrowerId,
      code: await repositories.loanCodes.next(context.organizationId),
      terms: input.terms,
      aprBp: prepared.aprBp,
      aprCapOverrideReason: prepared.aprCapOverrideReason,
      lateFee: input.lateFee ?? NO_LATE_FEE,
      graceDays: prepared.graceDays,
      approvedOn,
    });

    await repositories.loans.save(loan);
    await repositories.audit.record({
      organizationId: context.organizationId,
      actorId: context.actorId,
      action: "LOAN_APPROVED",
      entity: "loan",
      entityId: loan.id,
      on: approvedOn,
      details: {
        code: loan.code,
        principalCents: input.terms.principal.toCents(),
        aprBp: prepared.aprBp,
        aprCapOverrideReason: prepared.aprCapOverrideReason,
        lateFeeType: (input.lateFee ?? NO_LATE_FEE).type,
        graceDays: prepared.graceDays,
        ...options.auditDetails,
      },
    });
    return loan;
  }
}
