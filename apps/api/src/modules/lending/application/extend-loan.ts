import { InvalidRescheduleError, rescheduleInstallments } from "@app/domain";
import { ConflictError, NotFoundError, ValidationError } from "../../../shared/application/errors";
import type { Clock, RequestContext, UnitOfWork } from "../../../shared/application/ports";
import type { Repositories } from "../../../shared/application/repositories";
import { applyLateFees, type Loan } from "../domain/loan";

export interface ExtendLoanInput {
  loanId: string;
  /** Cuota desde la que se corre el calendario. */
  fromInstallment: number;
  days: number;
  waiveLateFees: boolean;
  /** Por qué se da la prórroga: obligatorio, queda en la bitácora. */
  reason: string;
}

/**
 * Prórroga o reprogramación: corre las fechas de una cuota y de las siguientes, con motivo obligatorio y constancia
 * en la bitácora. No cambia lo que se debe. Es una concesión del prestamista, por eso la decide el dueño.
 */
export class ExtendLoan {
  constructor(private readonly deps: { unitOfWork: UnitOfWork<Repositories>; clock: Clock }) {}

  async execute(context: RequestContext, input: ExtendLoanInput): Promise<Loan> {
    const reason = input.reason.trim();
    if (reason.length < 5) {
      throw new ValidationError("La prórroga necesita un motivo de al menos 5 caracteres");
    }
    const today = this.deps.clock.today();

    return this.deps.unitOfWork.run(async (repositories) => {
      const loan = await repositories.loans.findById(context.organizationId, input.loanId);
      if (!loan) {
        throw new NotFoundError("Préstamo", input.loanId);
      }
      if (loan.status !== "ACTIVE") {
        throw new ConflictError(`El préstamo ${loan.code} no admite prórroga porque está ${loan.status}`);
      }

      let result;
      try {
        result = rescheduleInstallments(loan.balances, {
          fromInstallment: input.fromInstallment,
          days: input.days,
          waiveLateFees: input.waiveLateFees,
        });
      } catch (error) {
        if (error instanceof InvalidRescheduleError) {
          throw new ValidationError(error.message);
        }
        throw error;
      }

      const updated = applyLateFees(loan, result.balances);
      await repositories.loans.save(updated);
      await repositories.audit.record({
        organizationId: context.organizationId,
        actorId: context.actorId,
        action: "LOAN_EXTENDED",
        entity: "loan",
        entityId: loan.id,
        on: today,
        details: {
          code: loan.code,
          fromInstallment: input.fromInstallment,
          days: input.days,
          shifted: result.shifted,
          waivedLateFeeCents: result.waivedLateFees.toCents(),
          reason,
        },
      });
      return updated;
    });
  }
}
