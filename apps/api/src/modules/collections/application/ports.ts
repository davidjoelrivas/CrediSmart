import type { Money } from "@app/domain";
import type { CollectionContact } from "../domain/contact";
import type { PaymentReport } from "../domain/payment-report";
import type { Payment } from "../domain/payment";
import type { Receipt } from "../domain/receipt";

export interface PaymentRepository {
  save(payment: Payment): Promise<void>;
  findById(organizationId: string, id: string): Promise<Payment | null>;
  findByIdempotencyKey(organizationId: string, key: string): Promise<Payment | null>;
  /** El reverso de un pago, si ya fue revertido. */
  findReversalOf(organizationId: string, paymentId: string): Promise<Payment | null>;
  listByLoan(organizationId: string, loanId: string): Promise<Payment[]>;
  /** Los pagos más recientes de la organización (incluye reversos), del más nuevo al más viejo. */
  listRecent(organizationId: string, limit: number): Promise<Payment[]>;
  /** Neto recibido (pagos menos reversos) con fecha de cobro entre `from` y `to`, ambas inclusive. */
  netReceivedBetween(organizationId: string, from: string, to: string): Promise<Money>;
  /** Lo mismo, pero por préstamo (solo los que tuvieron movimiento en esas fechas). */
  netReceivedByLoanBetween(organizationId: string, from: string, to: string): Promise<Map<string, Money>>;
}

export interface ReceiptRepository {
  save(receipt: Receipt): Promise<void>;
  findByPaymentId(organizationId: string, paymentId: string): Promise<Receipt | null>;
  /** Búsqueda pública por el código del QR: no depende de la organización de quien consulta. */
  findByVerificationCode(code: string): Promise<Receipt | null>;
}

export interface PaymentReportRepository {
  save(report: PaymentReport): Promise<void>;
  findById(organizationId: string, id: string): Promise<PaymentReport | null>;
  list(
    organizationId: string,
    filter: { status?: PaymentReport["status"]; reportedBy?: string; loanId?: string },
  ): Promise<PaymentReport[]>;
  markApproved(
    organizationId: string,
    id: string,
    decision: { decidedBy: string; decidedOn: string; note: string | null; paymentId: string },
  ): Promise<void>;
  markRejected(
    organizationId: string,
    id: string,
    decision: { decidedBy: string; decidedOn: string; note: string },
  ): Promise<void>;
}

export interface ContactRepository {
  save(contact: CollectionContact): Promise<void>;
  /** Del más reciente al más antiguo. Sin `loanId`, los últimos de toda la organización. */
  list(organizationId: string, filter: { loanId?: string; limit?: number }): Promise<CollectionContact[]>;
}

/** Correlativo de recibos por organización. */
export interface ReceiptSequence {
  next(organizationId: string): Promise<number>;
}

/** Genera códigos de verificación difíciles de adivinar. */
export interface VerificationCodeGenerator {
  newCode(): string;
}
