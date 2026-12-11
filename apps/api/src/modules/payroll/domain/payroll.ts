/**
 * Una deducción de planilla ya aplicada: lo que se le descontó a un colaborador por un crédito en una fecha de pago. Apunta al pago
 * que se registró (con su recibo, su asiento y su bitácora). No se modifica ni se borra.
 */
export interface PayrollDeductionRecord {
  organizationId: string;
  payDate: string;
  loanId: string;
  paymentId: string;
  installmentNumbers: number[];
  principalCents: number;
  interestCents: number;
  lateFeeCents: number;
  amountCents: number;
  appliedBy: string;
}

/** La deducción aplicada, con el folio del recibo de su pago (para mostrarla en la planilla). */
export interface AppliedDeduction extends PayrollDeductionRecord {
  receiptFolio: number | null;
}

/** Una planilla aplicada, resumida por fecha de pago. */
export interface PayrollRunSummary {
  payDate: string;
  count: number;
  totalCents: number;
  lastAppliedAt: string;
}
