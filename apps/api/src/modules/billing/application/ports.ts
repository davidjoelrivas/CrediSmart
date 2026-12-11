import type { BillingModel, InvoiceFilter, InvoicePaymentMethod, LenderPlan, ModuleKey, NoticeStatus } from "@app/contracts";
import type { SubscriptionInvoice } from "../domain/invoice";
import type { NoticeVoucher, PaymentNotice, PaymentNoticeDetail } from "../domain/notice";

/** Un prestamista verificado que se puede facturar, con los dueños que reciben el aviso. */
export interface BillableLender {
  organizationId: string;
  name: string;
  plan: LenderPlan | null;
  billingModel: BillingModel;
  /** Los módulos que tiene encendidos (lo que se cobra si paga por módulos). */
  enabledModules: ModuleKey[];
  ownerUserIds: string[];
}

export interface InvoiceWithLender extends SubscriptionInvoice {
  organizationName: string;
}

export interface BillingRepository {
  prices(): Promise<Map<LenderPlan, number>>;
  /** null quita el precio (el plan vuelve a «por confirmar»). */
  setPrice(plan: LenderPlan, cents: number | null, updatedBy: string): Promise<void>;
  /** Precio mensual del núcleo (`CORE`) y de cada módulo, en centavos de dólar. Lo que no tiene precio no aparece. */
  modulePrices(): Promise<Record<string, number>>;
  /** Prestamistas verificados (no suspendidos). */
  billableLenders(): Promise<BillableLender[]>;
  /** Cómo se le cobra a un negocio y qué tiene encendido (null si no es un prestamista). */
  billingOf(organizationId: string): Promise<{ billingModel: BillingModel; enabledModules: ModuleKey[] } | null>;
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

/** Avisos de pago de la suscripción (el prestamista dice «ya pagué»; la plataforma confirma o rechaza). */
export interface PaymentNoticeRepository {
  /** Guarda el aviso. Falso si esa factura ya tiene uno pendiente. */
  save(notice: PaymentNotice, voucher: NoticeVoucher | null): Promise<boolean>;
  find(id: string): Promise<PaymentNoticeDetail | null>;
  /** Más recientes primero. */
  list(filter: { organizationId?: string; status?: NoticeStatus }, limit: number, offset: number): Promise<{ notices: PaymentNoticeDetail[]; total: number }>;
  /** Solo si sigue pendiente. Devuelve si cambió. */
  decide(id: string, decision: { status: Exclude<NoticeStatus, "PENDING">; decidedBy: string; decidedOn: string; note: string | null }): Promise<boolean>;
  voucher(id: string): Promise<NoticeVoucher | null>;
  /** A quién avisar: los administradores de plataforma activos y los dueños activos de un prestamista. */
  adminUserIds(): Promise<string[]>;
  ownerUserIds(organizationId: string): Promise<string[]>;
}
