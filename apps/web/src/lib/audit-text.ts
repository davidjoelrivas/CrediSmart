import { BILLING_MODEL_LABELS, BUSINESS_TYPE_LABELS, MODULE_INFO, formatUsdPrice, type BillingModel, type BusinessType, type PricedModule } from "@app/contracts";
import { FREQUENCY_LABELS, formatCents, formatDate } from "./format";

type Details = Readonly<Record<string, string | number | boolean | null>>;

const METHODS: Record<string, string> = { CASH: "en efectivo", TRANSFER: "por transferencia", DEPOSIT: "por depósito" };
const WHERE: Record<string, string> = { CASH: "la caja (efectivo)", TRANSFER: "el banco (transferencia)", DEPOSIT: "el banco (depósito)" };
const CHANNELS: Record<string, string> = { CALL: "llamada", WHATSAPP: "WhatsApp", VISIT: "visita", OTHER: "otro medio" };
const OUTCOMES: Record<string, string> = { NO_ANSWER: "no contestó", SPOKE: "se habló con el cliente", PROMISED: "prometió pagar", REFUSED: "se negó a pagar" };
const FILE_KINDS: Record<string, string> = {
  ID_FRONT: "DNI (frente)",
  ID_BACK: "DNI (reverso)",
  PROOF_OF_ADDRESS: "comprobante de domicilio",
  SIGNED_CONTRACT: "contrato firmado",
  PAYMENT_VOUCHER: "comprobante de pago",
  OTHER: "otro documento",
};
const SETTINGS_FIELDS: Record<string, string> = {
  name: "el nombre del negocio",
  rtn: "el RTN",
  permitNumber: "el permiso municipal",
  address: "la dirección",
  phone: "el teléfono",
  aprCapBp: "el tope legal de la tasa",
  loanDefaults: "los valores iniciales del préstamo",
  riskLimits: "los límites de alerta del tablero",
};
const ACCOUNT_TYPES: Record<string, string> = { SAVINGS: "ahorro", CHECKING: "corriente", WALLET: "billetera" };
const BORROWER_STATUS: Record<string, string> = { ACTIVE: "activo", INACTIVE: "inactivo", BLOCKED: "bloqueado" };
const OUTCOME_PRESCREENING: Record<string, string> = { APPLIES: "parece aplicar", REVIEW: "necesita revisión", NOT_APPLIES: "no parece aplicar" };
const DECISIONS: Record<string, string> = { CONTINUE: "continuar con la solicitud", DISCARD: "descartarla" };

const text = (value: string | number | boolean | null | undefined): string => (value === null || value === undefined ? "" : String(value));
const money = (cents: string | number | boolean | null | undefined): string => formatCents(Number(cents ?? 0));
const loanOf = (details: Details): string => text(details.loanCode ?? details.code) || "el préstamo";
const note = (value: string | number | boolean | null | undefined, label: string): string => (text(value).trim() ? ` ${label}: ${text(value).trim()}.` : "");
const sizeOf = (bytes: string | number | boolean | null | undefined): string => `${Math.max(1, Math.round(Number(bytes ?? 0) / 1024))} KB`;

const moduleName = (key: string): string => MODULE_INFO[key as PricedModule]?.label ?? key;
const moduleList = (value: string | number | boolean | null | undefined): string =>
  text(value)
    .split(",")
    .map((key) => key.trim())
    .filter(Boolean)
    .map((key) => `«${moduleName(key)}»`)
    .join(", ");
const businessTypeName = (value: string | number | boolean | null | undefined): string => BUSINESS_TYPE_LABELS[text(value) as BusinessType] ?? text(value);
const billingModelName = (value: string | number | boolean | null | undefined): string => BILLING_MODEL_LABELS[text(value) as BillingModel] ?? text(value);

/** Nombres claros para los datos que no tienen una frase propia. */
const KEY_LABELS: Record<string, string> = {
  amountCents: "Monto",
  principalCents: "Capital",
  date: "Fecha",
  method: "Forma",
  note: "Nota",
  reason: "Motivo",
  loanCode: "Préstamo",
  code: "Préstamo",
  fullName: "Nombre",
  status: "Estado",
  role: "Rol",
};

function genericValue(key: string, value: string | number | boolean | null): string {
  if (typeof value === "boolean") {
    return value ? "sí" : "no";
  }
  if (typeof value === "number" && key.endsWith("Cents")) {
    return formatCents(value);
  }
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return formatDate(value);
  }
  if (typeof value === "string" && METHODS[value]) {
    return METHODS[value]!.replace(/^(en|por) /, "");
  }
  return String(value);
}

/**
 * Convierte el detalle técnico de un registro de la bitácora en una frase que cualquiera entiende.
 * Ejemplo: «Se aportaron L 100,000.00 al capital, en la caja (efectivo), con fecha 30 nov 2026.»
 * Lo que no tiene frase propia se muestra como lista de datos con nombres claros, nunca como código.
 */
export function describeAudit(action: string, details: Details): string {
  switch (action) {
    case "CAPITAL_CONTRIBUTED":
      return `Se aportaron ${money(details.amountCents)} al capital, a ${WHERE[text(details.method)] ?? "caja o bancos"}${details.date ? `, con fecha ${formatDate(text(details.date))}` : ""}.${note(details.note, "Nota")}`;
    case "CAPITAL_WITHDRAWN":
      return `Se retiraron ${money(details.amountCents)} del capital, de ${WHERE[text(details.method)] ?? "caja o bancos"}${details.date ? `, con fecha ${formatDate(text(details.date))}` : ""}.${note(details.note, "Nota")}`;
    case "LOAN_APPROVED":
      if (details.sale === true) {
        return `Se vendió a plazos ${text(details.item) || "un artículo"} (${loanOf(details)}) por ${money(details.priceCents)}, con ${Number(details.downPaymentCents ?? 0) > 0 ? `prima de ${money(details.downPaymentCents)}` : "sin prima"}; se financian ${money(details.principalCents)}.`;
      }
      return `Se aprobó el préstamo ${loanOf(details)} por ${money(details.principalCents)}.${details.aprCapOverrideReason ? ` Superaba el tope legal de la tasa; el motivo para continuar fue: ${text(details.aprCapOverrideReason)}.` : ""}`;
    case "SALE_DELIVERED":
      return `Se entregó ${text(details.item) || "el artículo"} de la venta ${loanOf(details)}${Number(details.downPaymentCents ?? 0) > 0 ? `, con la prima de ${money(details.downPaymentCents)} cobrada ${METHODS[text(details.downPaymentMethod)] ?? ""}` : ", sin prima"}. No salió dinero de caja.`.replace(" .", ".");
    case "PRODUCT_CREATED":
      return `Se agregó al catálogo «${text(details.name)}» a ${money(details.priceCents)}${details.sku ? ` (código ${text(details.sku)})` : ""}.`;
    case "STOCK_MOVED": {
      const units = Number(details.units ?? 0);
      return `${details.kind === "ADJUSTMENT" ? "Se ajustaron las existencias" : "Entró mercadería"} de «${text(details.name)}»: ${units > 0 ? `+${units}` : units} (quedan ${Number(details.left ?? 0)} en bodega).${details.note ? ` Motivo: ${text(details.note)}.` : ""}`;
    }
    case "PRODUCT_UPDATED":
      return `Se cambió el artículo «${text(details.name)}»${details.toPriceCents !== undefined ? `: el precio pasó de ${money(details.fromPriceCents)} a ${money(details.toPriceCents)} (las ventas ya hechas no cambian)` : ""}${details.fromCostCents !== undefined ? `. El costo pasó de ${details.fromCostCents === null ? "sin costo" : money(details.fromCostCents)} a ${details.toCostCents === null ? "sin costo" : money(details.toCostCents)}` : ""}${details.trackStock === true ? ". Ahora lleva existencias" : details.trackStock === false ? ". Dejó de llevar existencias" : ""}${details.active === false ? ". Quedó desactivado: ya no se puede vender" : details.active === true ? ". Se volvió a activar" : ""}.`;
    case "LOAN_DISBURSED":
      return `Se entregaron ${money(details.principalCents)} del préstamo ${loanOf(details)}, ${METHODS[text(details.method)] ?? ""}.`.replace(", .", ".");
    case "PAYMENT_REGISTERED":
      return `Se registró un pago de ${money(details.amountCents)} del préstamo ${loanOf(details)}, ${METHODS[text(details.method)] ?? ""}${details.receiptFolio ? `, con el recibo n.º ${text(details.receiptFolio)}` : ""}.${details.loanPaidOff === true ? " Con este pago el préstamo quedó pagado por completo." : ""}`.replace(", .", ".");
    case "PAYROLL_APPLIED":
      return `Se aplicó la planilla del ${formatDate(text(details.payDate))}: ${Number(details.applied ?? 0)} ${Number(details.applied ?? 0) === 1 ? "pago" : "pagos"} por ${money(details.appliedCents)}, cada uno con su recibo.${Number(details.alreadyApplied ?? 0) > 0 ? ` ${Number(details.alreadyApplied)} ya estaban aplicados y no se cobraron dos veces.` : ""}`;
    case "PAYMENT_REVERSED":
      return `Se revirtió un pago de ${money(details.amountCents)} del préstamo ${loanOf(details)}. El pago original no se borra: queda anulado y su recibo deja de ser válido.`;
    case "PAYMENT_REPORTED":
      return `El cliente avisó que pagó ${money(details.amountCents)} del préstamo ${loanOf(details)}, ${METHODS[text(details.method)] ?? ""}. Queda pendiente de revisión.`.replace(", .", ".");
    case "PAYMENT_REPORT_APPROVED":
      return `Se aprobó el pago que avisó el cliente: ${money(details.amountCents)} del préstamo ${loanOf(details)}. Se registró como pago con su recibo.${note(details.note, "Nota")}`;
    case "PAYMENT_REPORT_REJECTED":
      return `Se rechazó el pago que avisó el cliente: ${money(details.amountCents)} del préstamo ${loanOf(details)}.${note(details.note, "Motivo")}`;
    case "LOAN_SETTLED_EARLY":
      return `Se liquidó el préstamo ${loanOf(details)} antes de tiempo con un pago de ${money(details.paidCents)}${Number(details.waivedInterestCents ?? 0) > 0 ? ` (no se cobraron ${money(details.waivedInterestCents)} de interés futuro)` : ""}.`;
    case "LOAN_EXTENDED":
      return `Se corrió el vencimiento del préstamo ${loanOf(details)} por ${text(details.days)} ${Number(details.days) === 1 ? "día" : "días"}, desde la cuota ${text(details.fromInstallment)} (${text(details.shifted)} ${Number(details.shifted) === 1 ? "cuota movida" : "cuotas movidas"})${Number(details.waivedLateFeeCents ?? 0) > 0 ? ` y se perdonaron ${money(details.waivedLateFeeCents)} de mora` : ""}.`;
    case "LOAN_WRITTEN_OFF":
      return `Se castigó el préstamo ${loanOf(details)}: ${money(details.principalCents)} de capital pasaron a pérdida.${note(details.reason, "Motivo")}`;
    case "LATE_FEES_ACCRUED":
      return `Se calculó la mora del préstamo ${loanOf(details)} (${text(details.installments)} ${Number(details.installments) === 1 ? "cuota actualizada" : "cuotas actualizadas"}).`;
    case "LOAN_IMPORTED":
      return `Se importó un préstamo de ${money(details.principalCents)} con ${text(details.historicPayments)} ${Number(details.historicPayments) === 1 ? "pago histórico" : "pagos históricos"}; quedan ${money(details.outstandingPrincipalCents)} de capital por cobrar.`;
    case "PORTFOLIO_IMPORTED":
      return `Se importó la cartera existente: ${text(details.loans)} ${Number(details.loans) === 1 ? "préstamo" : "préstamos"}, ${text(details.newBorrowers)} ${Number(details.newBorrowers) === 1 ? "cliente nuevo" : "clientes nuevos"} y ${money(details.outstandingPrincipalCents)} de capital por cobrar.`;
    case "CONTRACT_GENERATED":
      return `Se generó el contrato y el pagaré del préstamo ${loanOf(details)}.`;
    case "CANCELLATION_CERTIFICATE_GENERATED":
      return `Se generó la constancia de cancelación del préstamo ${loanOf(details)}.`;
    case "BORROWER_CREATED":
      return `Se registró al cliente ${text(details.fullName)}.`;
    case "BORROWER_UPDATED":
      return `Se actualizaron los datos del cliente${details.status ? `; su estado es ${BORROWER_STATUS[text(details.status)] ?? text(details.status)}` : ""}${details.employeeCode !== undefined ? (details.employeeCode ? `; su código de empleado es ${text(details.employeeCode)}` : "; ya no tiene código de empleado") : ""}.`;
    case "BORROWER_REFERENCE_ADDED":
      return `Se agregó una referencia personal: ${text(details.referenceName)}.`;
    case "BORROWER_REFERENCE_REMOVED":
      return `Se quitó la referencia personal ${text(details.referenceName)}.`;
    case "GUARANTOR_ADDED":
    case "GUARANTOR_REPLACED":
      return `${action === "GUARANTOR_ADDED" ? "Se agregó" : "Se cambió"} el fiador del préstamo ${loanOf(details)}${details.guarantorName ? `: ${text(details.guarantorName)}` : ""}.`;
    case "GUARANTOR_REMOVED":
      return `Se quitó el fiador del préstamo ${loanOf(details)}${details.guarantorName ? ` (${text(details.guarantorName)})` : ""}.`;
    case "COLLECTION_CONTACT_LOGGED":
      return `Se anotó un contacto de cobranza por ${CHANNELS[text(details.channel)] ?? "otro medio"} sobre el préstamo ${loanOf(details)}: ${OUTCOMES[text(details.outcome)] ?? text(details.outcome)}.${details.promisedOn ? ` Prometió pagar${details.promisedAmountCents ? ` ${money(details.promisedAmountCents)}` : ""} el ${formatDate(text(details.promisedOn))}.` : ""}`;
    case "PAYMENT_ACCOUNT_ADDED":
      return `Se agregó una cuenta para recibir pagos: ${text(details.bankName)}${details.accountType ? ` (${ACCOUNT_TYPES[text(details.accountType)] ?? text(details.accountType)})` : ""}.`;
    case "PAYMENT_ACCOUNT_DEACTIVATED":
      return `Se dejó de pedir pagos a la cuenta de ${text(details.bankName)}.`;
    case "FILE_UPLOADED":
      return `Se subió un archivo: ${FILE_KINDS[text(details.kind)] ?? text(details.kind)} (${sizeOf(details.sizeBytes)}).`;
    case "FILE_REMOVED":
      return `Se quitó un archivo: ${FILE_KINDS[text(details.kind)] ?? text(details.kind)} (${sizeOf(details.sizeBytes)}).`;
    case "USER_PASSWORD_RESET":
      return "Se creó una contraseña provisional para una persona del equipo y se cerraron sus sesiones abiertas.";
    case "PORTAL_ACCESS_CREATED":
      return `Se dio acceso al portal a un cliente (entra con su ${details.via === "email" ? "correo" : "teléfono"}).`;
    case "SETTINGS_UPDATED": {
      const changed = text(details.changed)
        .split(",")
        .map((key) => key.trim())
        .filter((key) => key && key !== "nada")
        .map((key) => SETTINGS_FIELDS[key] ?? key);
      return changed.length === 0
        ? "Se guardó la configuración del negocio sin cambios."
        : `Se cambió ${changed.join(", ")} en la configuración del negocio.${details.aprCapBp !== undefined && details.aprCapBp !== null ? ` El tope legal de la tasa quedó en ${(Number(details.aprCapBp) / 100).toString()} %.` : ""}`;
    }
    case "INTERVIEW_CHECKLIST_UPDATED":
      return `Se actualizó la entrevista: ${text(details.checked)} de ${text(details.total)} puntos marcados.`;
    case "LOAN_REQUESTED":
      return `El cliente pidió un préstamo de ${money(details.amountCents)} en ${text(details.installments)} cuotas (${(FREQUENCY_LABELS[text(details.paymentFrequency)] ?? text(details.paymentFrequency)).toLowerCase()}).`;
    case "LOAN_REQUEST_DECIDED":
      return `${details.decision === "APPROVED" ? "Se aprobó" : "Se rechazó"} el pedido de préstamo de ${money(details.amountCents)}.`;
    case "LOAN_REQUEST_CANCELLED":
      return "El cliente retiró su pedido de préstamo.";
    case "PRESCREENING_RECEIVED":
      return `Llegó una solicitud por el enlace público. Resultado orientativo: ${OUTCOME_PRESCREENING[text(details.outcome)] ?? text(details.outcome)}${details.score !== undefined && details.score !== null ? ` (puntaje ${text(details.score)})` : ""}.`;
    case "PRESCREENING_DECIDED":
      return `Una persona decidió ${DECISIONS[text(details.decision)] ?? text(details.decision)}${details.contradictsOutcome === true ? ", aunque el resultado orientativo decía otra cosa" : ""}.${note(details.note, "Nota")}`;
    case "PRESCREENING_FORM_UPDATED":
      return `Se actualizaron las preguntas de la precalificación (versión ${text(details.version)}: ${text(details.questions)} preguntas y ${text(details.rules)} reglas).`;
    case "DEFAULT_ALERT_ACKNOWLEDGED":
      return `Se registró a una persona que tenía ${text(details.activeAlerts)} ${Number(details.activeAlerts) === 1 ? "alerta" : "alertas"} de incumplimiento en la red.${note(details.reason, "Motivo para seguir")}`;
    case "DEFAULT_ALERT_REPORTED":
      return `Se reportó a la red una alerta de incumplimiento por ${money(details.amountDueCents)} (${text(details.daysOverdue)} días de atraso). Vence el ${formatDate(text(details.expiresOn))} o antes si la persona paga.`;
    case "DEFAULT_ALERT_WITHDRAWN":
      return `Se quitó la alerta de incumplimiento.${note(details.note, "Motivo")}`;
    case "DEFAULT_ALERT_REMOVED":
      return `La plataforma revisó una disputa y quitó la alerta de incumplimiento.${note(details.note, "Nota")}`;
    case "DEFAULT_ALERT_KEPT":
      return `La plataforma revisó una disputa y mantuvo la alerta de incumplimiento.${note(details.note, "Nota")}`;
    case "IDENTITY_VERIFIED":
      return "La plataforma verificó la identidad de una persona que pide crédito.";
    case "IDENTITY_REJECTED":
      return `La plataforma no aceptó la identidad enviada por una persona que pide crédito.${note(details.note, "Motivo")}`;
    case "BUSINESS_NAME_CHANGED":
      return details.displayName ? `Se cambió el nombre que ven los clientes a «${text(details.displayName)}».` : "Se quitó el nombre comercial: los clientes ven el nombre registrado del negocio.";
    case "MODULE_REQUESTED":
      return `El negocio pidió activar el módulo «${moduleName(text(details.module))}».`;
    case "LENDER_MODULES_CHANGED": {
      const verb = (value: typeof details.on, one: string, many: string) => (text(value).includes(",") ? many : one);
      const parts = [details.on ? `se ${verb(details.on, "activó", "activaron")} ${moduleList(details.on)}` : "", details.off ? `se ${verb(details.off, "apagó", "apagaron")} ${moduleList(details.off)}` : ""].filter(Boolean);
      return `La plataforma cambió los módulos del negocio: ${parts.join(" y ") || "sin cambios"}.`;
    }
    case "LENDER_BUSINESS_TYPE_CHANGED":
      return `La plataforma cambió el tipo de negocio de «${businessTypeName(details.from)}» a «${businessTypeName(details.to)}».`;
    case "LENDER_BILLING_MODEL_CHANGED":
      return `La plataforma cambió el cobro de la suscripción de «${billingModelName(details.from)}» a «${billingModelName(details.to)}».`;
    case "MODULE_PRICE_CHANGED":
      return details.priceCents === null || details.priceCents === undefined
        ? `El precio del módulo «${moduleName(text(details.module))}» quedó «a confirmar».`
        : `El precio del módulo «${moduleName(text(details.module))}» quedó en ${formatUsdPrice(Number(details.priceCents))} al mes.`;
    default: {
      const pairs = Object.entries(details)
        .filter(([, value]) => value !== null && value !== "")
        .map(([key, value]) => `${KEY_LABELS[key] ?? key}: ${genericValue(key, value)}`);
      return pairs.length === 0 ? "Sin más detalle." : pairs.join(" · ");
    }
  }
}
