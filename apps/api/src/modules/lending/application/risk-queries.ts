import { assessRisk, RISK_LEVEL_LABELS, RISK_RULES, type RiskLoan } from "@app/domain";
import type { RiskAssessmentView } from "@app/contracts";
import { NotFoundError } from "../../../shared/application/errors";
import type { Clock, RequestContext } from "../../../shared/application/ports";
import type { Repositories } from "../../../shared/application/repositories";

/**
 * Arma la guía de riesgo de varios clientes con su propio historial de préstamos y pagos.
 * Solo se usa cómo ha pagado la persona en este negocio; la regla vive en el dominio (`assessRisk`).
 */
export async function assessBorrowers(
  repositories: Repositories,
  organizationId: string,
  borrowerIds: readonly string[],
  today: string,
): Promise<Map<string, RiskAssessmentView>> {
  const wanted = new Set(borrowerIds);
  const loans = (await repositories.loans.listByOrganization(organizationId)).filter((loan) => wanted.has(loan.borrowerId));
  const historyOf = new Map<string, RiskLoan[]>([...wanted].map((id) => [id, []]));
  for (const loan of loans) {
    const payments = await repositories.payments.listByLoan(organizationId, loan.id);
    historyOf.get(loan.borrowerId)!.push({
      status: loan.status,
      balances: loan.balances,
      payments: payments.map((payment) => ({
        receivedOn: payment.receivedOn,
        isReversal: payment.reversesPaymentId !== null,
        allocations: payment.allocations,
      })),
    });
  }
  const result = new Map<string, RiskAssessmentView>();
  for (const [borrowerId, history] of historyOf) {
    const assessment = assessRisk(history, today);
    result.set(borrowerId, {
      level: assessment.level,
      levelLabel: RISK_LEVEL_LABELS[assessment.level],
      factors: assessment.factors,
      stats: assessment.stats,
      rules: { ...RISK_RULES },
    });
  }
  return result;
}

export class RiskQueries {
  constructor(private readonly deps: { repositories: Repositories; clock: Clock }) {}

  /** Guía de riesgo de un cliente de la organización. Para un cliente ajeno, «no existe». */
  async forBorrower(context: RequestContext, borrowerId: string): Promise<RiskAssessmentView> {
    const borrower = await this.deps.repositories.borrowers.findById(context.organizationId, borrowerId);
    if (!borrower) {
      throw new NotFoundError("Cliente", borrowerId);
    }
    const map = await assessBorrowers(this.deps.repositories, context.organizationId, [borrowerId], this.deps.clock.today());
    return map.get(borrowerId)!;
  }
}
