import type { Money, PaymentMethod } from "@app/domain";

export type PaymentReportStatus = "PENDING" | "APPROVED" | "REJECTED";

/** Aviso de un cliente: "ya pagué". No mueve dinero hasta que una persona lo aprueba. */
export interface PaymentReport {
  id: string;
  organizationId: string;
  loanId: string;
  reportedBy: string;
  amount: Money;
  method: PaymentMethod;
  reference: string | null;
  paidOn: string;
  note: string | null;
  status: PaymentReportStatus;
  decidedBy: string | null;
  decidedOn: string | null;
  decisionNote: string | null;
  /** El pago real que se registró al aprobar. */
  paymentId: string | null;
  createdOn: string;
}
