import { PLAN_LIMITS, planName, type LenderPlan } from "@app/contracts";
import { ConflictError } from "./errors";

/** Dice qué plan tiene un prestamista (null = piloto, sin límites). Lo implementa la plataforma. */
export interface PlanGate {
  planOf(organizationId: string): Promise<LenderPlan | null>;
}

/** Sin plataforma (pruebas de un solo módulo, herramientas): ningún límite. */
export const NO_PLAN_LIMITS: PlanGate = { planOf: async () => null };

export function limitsOf(plan: LenderPlan | null): { maxOpenLoans: number | null; maxStaffUsers: number | null } {
  return plan ? PLAN_LIMITS[plan] : { maxOpenLoans: null, maxStaffUsers: null };
}

/** Se lanza cuando una acción pasaría el límite del plan. El mensaje dice qué hacer. */
export class PlanLimitError extends ConflictError {
  constructor(plan: LenderPlan | null, what: string, limit: number) {
    super(`Tu plan ${planName(plan)} permite hasta ${limit} ${what}. Para crecer, pide a CrediSmart un plan mayor.`);
    this.name = "PlanLimitError";
  }
}

/** Préstamos que ocupan lugar en el plan: los que esperan firma y los activos. */
export const OPEN_LOAN_STATUSES = ["PENDING_SIGNATURE", "ACTIVE"] as const;
