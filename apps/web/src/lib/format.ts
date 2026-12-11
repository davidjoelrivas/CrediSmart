import { formatCents, formatUsd, formatUsdPrice } from "@app/contracts";

// Lempiras para los préstamos de cada negocio; dólares (US$) para la suscripción de CrediSmart.
export { formatCents, formatUsd, formatUsdPrice };

const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/** 2026-12-01 → "1 dic 2026". */
export function formatDate(iso: string | null | undefined): string {
  if (!iso) {
    return "—";
  }
  const [year, month, day] = iso.split("-").map(Number);
  return `${day} ${MONTHS[(month ?? 1) - 1]} ${year}`;
}

/** Puntos base → porcentaje legible: 1250 → "12.5 %". */
export function formatBp(basisPoints: number): string {
  const percent = basisPoints / 100;
  const text = Number.isInteger(percent) ? percent.toString() : percent.toFixed(2).replace(/0$/, "");
  return `${text} %`;
}

export const FREQUENCY_LABELS: Record<string, string> = {
  WEEKLY: "Semanal",
  BIWEEKLY: "Quincenal",
  MONTHLY: "Mensual",
};

/** Para frases como "tasa mensual" o "pagos quincenales". */
export const FREQUENCY_ADJECTIVES: Record<string, string> = {
  WEEKLY: "semanal",
  BIWEEKLY: "quincenal",
  MONTHLY: "mensual",
};

export const INTEREST_METHOD_LABELS: Record<string, string> = {
  FLAT: "Interés fijo (sobre el capital original)",
  DECLINING: "Sobre saldo (cuota nivelada)",
  INTEREST_ONLY: "Solo interés (capital al final)",
};

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  CASH: "Efectivo",
  TRANSFER: "Transferencia",
  DEPOSIT: "Depósito",
};

export const LOAN_STATUS_LABELS: Record<string, string> = {
  PENDING_SIGNATURE: "Pendiente de firma",
  ACTIVE: "Activo",
  PAID_OFF: "Pagado",
  WRITTEN_OFF: "Castigado",
  CANCELLED: "Cancelado",
};

export const INSTALLMENT_STATUS_LABELS: Record<string, string> = {
  PENDING: "Pendiente",
  PARTIAL: "Parcial",
  PAID: "Pagada",
};

export const ROLE_LABELS: Record<string, string> = {
  OWNER: "Dueño",
  COLLECTOR: "Cobrador",
  ACCOUNTANT: "Contador",
  CLIENT: "Cliente",
  PLATFORM_ADMIN: "Administrador de plataforma",
  APPLICANT: "Solicitante",
};

export const BORROWER_STATUS_LABELS: Record<string, string> = {
  ACTIVE: "Activo",
  INACTIVE: "Inactivo",
  BLOCKED: "Bloqueado",
};

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  LOAN_APPROVED: "Préstamo aprobado",
  LOAN_DISBURSED: "Préstamo desembolsado",
  SALE_DELIVERED: "Artículo entregado",
  PRODUCT_CREATED: "Artículo agregado al catálogo",
  PRODUCT_UPDATED: "Artículo modificado",
  PAYMENT_REGISTERED: "Pago registrado",
  PAYROLL_APPLIED: "Planilla aplicada",
  PAYMENT_REVERSED: "Pago revertido",
  LOAN_EXTENDED: "Prórroga de cuotas",
  PAYMENT_REPORTED: "Pago reportado por el cliente",
  PAYMENT_REPORT_APPROVED: "Pago reportado aprobado",
  PAYMENT_REPORT_REJECTED: "Pago reportado rechazado",
  LOAN_SETTLED_EARLY: "Préstamo liquidado antes de tiempo",
  LATE_FEES_ACCRUED: "Mora calculada",
  BORROWER_CREATED: "Cliente registrado",
  BORROWER_UPDATED: "Cliente actualizado",
  CAPITAL_CONTRIBUTED: "Aporte de capital",
  CAPITAL_WITHDRAWN: "Retiro de capital",
  LOAN_IMPORTED: "Préstamo importado",
  PORTFOLIO_IMPORTED: "Cartera importada",
  CONTRACT_GENERATED: "Contrato generado",
  PRESCREENING_RECEIVED: "Solicitud recibida",
  PRESCREENING_DECIDED: "Solicitud decidida",
  PRESCREENING_FORM_UPDATED: "Preguntas actualizadas",
  COLLECTION_CONTACT_LOGGED: "Contacto de cobranza registrado",
  PAYMENT_ACCOUNT_ADDED: "Cuenta de pago agregada",
  BORROWER_REFERENCE_ADDED: "Referencia agregada",
  BORROWER_REFERENCE_REMOVED: "Referencia quitada",
  GUARANTOR_ADDED: "Fiador agregado",
  USER_PASSWORD_RESET: "Contraseña restablecida",
  CANCELLATION_CERTIFICATE_GENERATED: "Constancia de cancelación generada",
  LOAN_WRITTEN_OFF: "Préstamo castigado",
  SETTINGS_UPDATED: "Configuración del negocio actualizada",
  LOAN_REQUESTED: "Pedido de préstamo del cliente",
  LOAN_REQUEST_DECIDED: "Pedido de préstamo decidido",
  LOAN_REQUEST_CANCELLED: "Pedido de préstamo retirado",
  FILE_UPLOADED: "Archivo subido",
  FILE_REMOVED: "Archivo quitado",
  INTERVIEW_CHECKLIST_UPDATED: "Entrevista actualizada",
  GUARANTOR_REPLACED: "Fiador cambiado",
  GUARANTOR_REMOVED: "Fiador quitado",
  PAYMENT_ACCOUNT_DEACTIVATED: "Cuenta de pago desactivada",
  PORTAL_ACCESS_CREATED: "Acceso al portal creado",
};

export function labelOf(labels: Record<string, string>, key: string): string {
  return labels[key] ?? key;
}

/** "1 día", "5 días". */
export function formatDays(days: number): string {
  return `${days} ${days === 1 ? "día" : "días"}`;
}

/** Mensaje de WhatsApp con el recibo y su enlace de verificación (abre la lista de contactos para elegir a quién). */
export function receiptWhatsappLink(input: { folio: string; amountCents: number; date: string; code: string; loanCode: string }): string {
  const message =
    `Recibo ${input.folio}: recibimos ${formatCents(input.amountCents)} de tu préstamo ${input.loanCode} el ${formatDate(input.date)}. ` +
    `Verifica que es auténtico aquí: ${window.location.origin}/verificar/${input.code}`;
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

/** Enlace de WhatsApp con el mensaje ya escrito, para recordar un pago sin copiar y pegar. */
export function whatsappLink(phone: string | null, message: string): string | null {
  if (!phone) {
    return null;
  }
  const digits = phone.replace(/\D/g, "");
  const number = digits.length === 8 ? `504${digits}` : digits;
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}
