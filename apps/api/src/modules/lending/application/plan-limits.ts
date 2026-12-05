import { limitsOf, OPEN_LOAN_STATUSES, PlanLimitError, type PlanGate } from "../../../shared/application/plans";
import type { Repositories } from "../../../shared/application/repositories";

/** Préstamos abiertos (por firmar o activos) de un prestamista. */
export async function countOpenLoans(repositories: Repositories, organizationId: string): Promise<number> {
  const loans = await repositories.loans.listByOrganization(organizationId);
  return loans.filter((loan) => (OPEN_LOAN_STATUSES as readonly string[]).includes(loan.status)).length;
}

/** Comprueba que `adding` préstamos nuevos caben en el plan del prestamista; si no, explica el límite. */
export async function assertOpenLoansWithinPlan(repositories: Repositories, plans: PlanGate, organizationId: string, adding: number): Promise<void> {
  const plan = await plans.planOf(organizationId);
  const { maxOpenLoans } = limitsOf(plan);
  if (maxOpenLoans === null) {
    return;
  }
  if ((await countOpenLoans(repositories, organizationId)) + adding > maxOpenLoans) {
    throw new PlanLimitError(plan, "préstamos abiertos (por firmar o activos)", maxOpenLoans);
  }
}
