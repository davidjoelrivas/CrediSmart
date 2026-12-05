import type { InvoiceFilter, InvoicePaymentMethod, LenderPlan } from "@app/contracts";
import type { SubscriptionInvoice } from "../domain/invoice";

/** Un prestamista verificado que se puede facturar, con los dueños que reciben el aviso. */
export interface BillableLender {
  organizationId: string;
  name: string;
  plan: LenderPlan | null;
  ownerUserIds: string[];
}

export interface InvoiceWithLender extends SubscriptionInvoice {
  organizationName: string;
}

export interface BillingRepository {
  prices(): Promise<Map<LenderPlan, number>>;
  /** null quita el precio (el plan vuelve a «por confirmar»). */
  setPrice(plan: LenderPlan, cents: number | null, updatedBy: string): Promise<void>;
  /** Prestamistas verificados (no suspendidos). */
  billableLenders(): Promise<BillableLender[]>;
  /** Guarda la factura si ese prestamista no tiene ya una de ese mes. Devuelve si la creó. */
  saveIfAbsent(invoice: SubscriptionInvoice): Promise<boolean>;
  findInvoice(id: string): Promise<InvoiceWithLender | null>;
  /** Más recientes primero. «OVERDUE» = pendientes con fecha vencida a `today`. */
  listInvoices(filter: { organizationId?: string; status?: InvoiceFilter }, today: string, limit: number, offset: number): Promise<{ invoices: InvoiceWithLender[]; total: number }>;
  /** Solo si sigue pendiente. Devuelve si cambió. */
  markPaid(id: string, payment: { paidOn: string; method: InvoicePaymentMethod; reference: string | null; recordedBy: string }): Promise<boolean>;
  /** Solo si sigue pendiente. Devuelve si cambió. */
  markVoid(id: string, reason: string, recordedBy: string): Promise<boolean>;
  /** Totales para el administrador. */
  summary(today: string): Promise<{ pendingCents: number; overdueCents: number; overdueCount: number; paidThisMonthCents: number }>;
}

/** Aviso dentro del sistema (la campana). Lo implementa el mercado, que ya guarda los avisos. */
export interface BillingNotifier {
  notify(items: Array<{ userId: string; kind: string; title: string; body?: string | null; link?: string | null }>, at: Date): Promise<void>;
}
