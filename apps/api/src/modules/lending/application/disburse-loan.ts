import { disbursementEntry, summarize, type PaymentMethod } from "@app/domain";
import { ConflictError, NotFoundError } from "../../../shared/application/errors";
import type { Clock, RequestContext, UnitOfWork } from "../../../shared/application/ports";
import type { Repositories } from "../../../shared/application/repositories";
import { activateLoan, InvalidLoanTransitionError, type Loan } from "../domain/loan";

export interface DisburseLoanInput {
  loanId: string;
  /** De dónde sale el dinero: caja (efectivo) o bancos (transferencia). */
  method: PaymentMethod;
}

/**
 * Entrega el dinero de un préstamo aprobado: lo marca como activo, registra el
 * asiento contable y deja constancia en la bitácora, todo en una sola transacción.
 */
export class DisburseLoan {
  constructor(
    private readonly deps: {
      unitOfWork: UnitOfWork<Repositories>;
      clock: Clock;
      /** Rechaza el desembolso si caja y bancos no alcanzan. Por defecto, sí. */
      requireFunds?: boolean;
    },
  ) {}

  async execute(context: RequestContext, input: DisburseLoanInput): Promise<Loan> {
    const today = this.deps.clock.today();

    return this.deps.unitOfWork.run(async (repositories) => {
      const existing = await repositories.loans.findById(context.organizationId, input.loanId);
      if (!existing) {
        throw new NotFoundError("Préstamo", input.loanId);
      }

      // Una venta a plazos no se desembolsa: se entrega el artículo (DeliverSale), sin sacar dinero de caja.
      if (await repositories.installmentSales.findByLoan(context.organizationId, existing.id)) {
        throw new ConflictError(`${existing.code} es una venta a plazos: no se entrega dinero, se entrega el artículo (botón «Entregar el artículo»).`);
      }

      let loan: Loan;
      try {
        loan = activateLoan(existing, today);
      } catch (error) {
        if (error instanceof InvalidLoanTransitionError) {
          throw new ConflictError(error.message);
        }
        throw error;
      }

      if (this.deps.requireFunds ?? true) {
        const available = summarize(await repositories.ledger.entriesOf(context.organizationId)).cash;
        if (available.compareTo(loan.terms.principal) < 0) {
          throw new ConflictError(
            `No hay dinero suficiente para desembolsar ${loan.code}: tienes ${available.format()} en caja y bancos y el préstamo es de ${loan.terms.principal.format()}. Registra primero un aporte de capital en Contabilidad.`,
          );
        }
      }

      await repositories.loans.save(loan);
      await repositories.ledger.append(
        context.organizationId,
        disbursementEntry({
          date: today,
          loanId: loan.id,
          principal: loan.terms.principal,
          method: input.method,
        }),
      );
      await repositories.audit.record({
        organizationId: context.organizationId,
        actorId: context.actorId,
        action: "LOAN_DISBURSED",
        entity: "loan",
        entityId: loan.id,
        on: today,
        details: {
          code: loan.code,
          principalCents: loan.terms.principal.toCents(),
          method: input.method,
        },
      });
      return loan;
    });
  }
}
