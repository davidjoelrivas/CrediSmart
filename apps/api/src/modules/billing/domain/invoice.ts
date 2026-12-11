import type { BillingModel, InvoicePaymentMethod, LenderPlan } from "@app/contracts";
import type { SubscriptionLine } from "@app/domain";

/** Días que tiene un prestamista para pagar desde que se emite la factura. */
export const DUE_DAYS = 10;

export type InvoiceStatus = "PENDING" | "PAID" | "VOID";

/** Una factura mensual de la suscripción de un prestamista. No se borra: se paga o se anula con motivo. */
export interface SubscriptionInvoice {
  id: string;
  organizationId: string;
  period: string;
  plan: LenderPlan;
  /** PLAN = el precio de su plan; MODULES = núcleo más módulos, con el detalle en `lines` (precios de ese mes). */
  billingModel: BillingModel;
  lines: SubscriptionLine[] | null;
  amountCents: number;
  status: InvoiceStatus;
  issuedOn: string;
  dueOn: string;
  paidOn: string | null;
  paymentMethod: InvoicePaymentMethod | null;
  paymentReference: string | null;
  voidReason: string | null;
}

/** Pendiente y ya pasó la fecha de vencimiento (se calcula, no se guarda). */
export function isOverdue(invoice: Pick<SubscriptionInvoice, "status" | "dueOn">, today: string): boolean {
  return invoice.status === "PENDING" && invoice.dueOn < today;
}

/** El mes (AAAA-MM) de una fecha AAAA-MM-DD. */
export const periodOf = (date: string): string => date.slice(0, 7);

/** Suma días a una fecha AAAA-MM-DD (en UTC, sin horas). */
export function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}
