import type { AppliedDeduction, PayrollDeductionRecord, PayrollRunSummary } from "../domain/payroll";

/** Las deducciones de planilla aplicadas. Siempre filtrado por negocio. */
export interface PayrollRepository {
  record(deduction: PayrollDeductionRecord): Promise<void>;
  /** ¿Ese crédito ya se cobró en la planilla de esa fecha? */
  isApplied(organizationId: string, payDate: string, loanId: string): Promise<boolean>;
  /** Lo aplicado en la planilla de esa fecha, por crédito. */
  appliedOn(organizationId: string, payDate: string): Promise<Map<string, AppliedDeduction>>;
  /** Las planillas aplicadas, de la más reciente a la más antigua. */
  runs(organizationId: string, limit: number): Promise<PayrollRunSummary[]>;
}
