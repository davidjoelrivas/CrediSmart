import { Money } from "@app/domain";
import { ConflictError, NotFoundError } from "../../../shared/application/errors";
import type { Clock, RequestContext, UnitOfWork } from "../../../shared/application/ports";
import type { Repositories } from "../../../shared/application/repositories";

/** Datos de la constancia que se entrega al cliente cuando termina de pagar un préstamo. */
export interface CancellationData {
  organizationName: string;
  lender: { rtn: string | null; permitNumber: string | null; address: string | null; phone: string | null };
  loanCode: string;
  borrower: { fullName: string; nationalId: string };
  principalCents: number;
  disbursedOn: string | null;
  closedOn: string;
  /** Todo lo que el cliente pagó por este préstamo (pagos menos reversos). */
  totalPaidCents: number;
  issuedOn: string;
}

/**
 * Constancia de cancelación: dice que el préstamo quedó pagado por completo. Solo existe cuando de verdad no se debe nada
 * (préstamo terminado de pagar); un préstamo con saldo, castigado o sin desembolsar no tiene constancia.
 */
export class CancellationQueries {
  constructor(private readonly deps: { unitOfWork: UnitOfWork<Repositories>; clock: Clock }) {}

  async forLoan(context: RequestContext, loanId: string): Promise<CancellationData> {
    const today = this.deps.clock.today();
    return this.deps.unitOfWork.run(async (repositories) => {
      const loan = await repositories.loans.findById(context.organizationId, loanId);
      if (!loan) {
        throw new NotFoundError("Préstamo", loanId);
      }
      if (loan.status !== "PAID_OFF" || !loan.closedOn) {
        throw new ConflictError(`El préstamo ${loan.code} todavía no está pagado por completo: no tiene constancia de cancelación`);
      }
      const [borrower, organization, payments] = await Promise.all([
        repositories.borrowers.findById(context.organizationId, loan.borrowerId),
        repositories.organizations.findById(context.organizationId),
        repositories.payments.listByLoan(context.organizationId, loan.id),
      ]);
      if (!borrower) {
        throw new NotFoundError("Cliente", loan.borrowerId);
      }
      await repositories.audit.record({
        organizationId: context.organizationId,
        actorId: context.actorId,
        action: "CANCELLATION_CERTIFICATE_GENERATED",
        entity: "loan",
        entityId: loan.id,
        on: today,
        details: { code: loan.code },
      });
      return {
        organizationName: organization?.name ?? "CrediSmart",
        lender: {
          rtn: organization?.rtn ?? null,
          permitNumber: organization?.permitNumber ?? null,
          address: organization?.address ?? null,
          phone: organization?.phone ?? null,
        },
        loanCode: loan.code,
        borrower: { fullName: borrower.fullName, nationalId: borrower.nationalId },
        principalCents: loan.terms.principal.toCents(),
        disbursedOn: loan.disbursedOn,
        closedOn: loan.closedOn,
        totalPaidCents: payments.reduce((sum, payment) => sum.add(payment.amount), Money.zero()).toCents(),
        issuedOn: today,
      };
    });
  }
}
