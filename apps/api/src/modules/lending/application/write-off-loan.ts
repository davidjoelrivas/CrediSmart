import { Money, outstandingOf, writeOffEntry } from "@app/domain";
import { ConflictError, NotFoundError, ValidationError } from "../../../shared/application/errors";
import type { Clock, RequestContext, UnitOfWork } from "../../../shared/application/ports";
import type { Repositories } from "../../../shared/application/repositories";
import { InvalidLoanTransitionError, writeOffLoan, type Loan } from "../domain/loan";

export interface WriteOffLoanInput {
  loanId: string;
  /** Por qué se da por perdido: obligatorio, queda en la bitácora. */
  reason: string;
}

/**
 * Castigo de un préstamo incobrable: el capital que quedó sin cobrar sale de la cartera y se registra como pérdida
 * (Dr Pérdida por incobrables / Cr Cartera). Es una decisión del dueño con motivo; no borra nada: el préstamo y sus pagos siguen
 * en el historial. El interés y la mora pendientes no se registran porque el interés se reconoce al cobrarlo.
 */
export class WriteOffLoan {
  constructor(private readonly deps: { unitOfWork: UnitOfWork<Repositories>; clock: Clock }) {}

  async execute(context: RequestContext, input: WriteOffLoanInput): Promise<Loan> {
    const reason = input.reason.trim();
    if (reason.length < 5) {
      throw new ValidationError("Escribe el motivo del castigo (al menos 5 letras): queda en la bitácora");
    }
    const today = this.deps.clock.today();

    return this.deps.unitOfWork.run(async (repositories) => {
      const existing = await repositories.loans.findById(context.organizationId, input.loanId);
      if (!existing) {
        throw new NotFoundError("Préstamo", input.loanId);
      }
      const principal = existing.balances.reduce((sum, balance) => sum.add(outstandingOf(balance).principal), Money.zero());
      if (existing.status === "ACTIVE" && principal.isZero()) {
        throw new ConflictError(`El préstamo ${existing.code} ya no debe capital: no hay nada que castigar`);
      }

      let loan: Loan;
      try {
        loan = writeOffLoan(existing, today);
      } catch (error) {
        if (error instanceof InvalidLoanTransitionError) {
          throw new ConflictError(error.message);
        }
        throw error;
      }

      await repositories.loans.save(loan);
      await repositories.ledger.append(context.organizationId, writeOffEntry({ date: today, loanId: loan.id, principal }));
      await repositories.audit.record({
        organizationId: context.organizationId,
        actorId: context.actorId,
        action: "LOAN_WRITTEN_OFF",
        entity: "loan",
        entityId: loan.id,
        on: today,
        details: { code: loan.code, principalCents: principal.toCents(), reason },
      });
      return loan;
    });
  }
}
