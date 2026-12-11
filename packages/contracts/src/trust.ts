import { z } from "zod";

/**
 * Red de confianza: alerta de incumplimiento, identidad de quien pide crédito, Índice de Confianza (ranking) y calificaciones.
 * Mismas reglas en el navegador y en el servidor.
 */

const trimmed = (max: number) => z.string().trim().max(max, `Máximo ${max} caracteres`);

// ---------- Alerta de incumplimiento ----------

export type DefaultAlertStatus = "ACTIVE" | "DISPUTED" | "RESOLVED" | "REMOVED" | "EXPIRED";

export const DEFAULT_ALERT_STATUS_LABELS: Record<DefaultAlertStatus, string> = {
  ACTIVE: "Activa",
  DISPUTED: "En disputa",
  RESOLVED: "Resuelta (pagó)",
  REMOVED: "Quitada por la plataforma",
  EXPIRED: "Vencida",
};

/** Lo que el negocio ve antes de registrar a una persona: si su DNI tiene alertas, sin decir quién la reportó ni el detalle. */
export interface AlertCheckView {
  /** Alertas abiertas (activas o en disputa) en toda la red. */
  openAlerts: number;
  /** Cuántas de esas están en disputa (la persona dice que no corresponde y la plataforma la está revisando). */
  disputed: number;
  /** Fecha del reporte más reciente (AAAA-MM-DD). */
  lastReportedOn: string | null;
}

export const alertCheckRequest = z.object({ nationalId: trimmed(20).min(1, "Escribe el DNI") });
export type AlertCheckRequest = z.infer<typeof alertCheckRequest>;

/** El dueño reporta un préstamo a la red. */
export const reportDefaultRequest = z.object({
  /** Confirma que entiende que el reporte lo verán los demás negocios de la red y que la persona puede disputarlo. */
  confirm: z.literal(true, "Confirma que entiendes cómo funciona la alerta"),
});

/** Para registrar a alguien con una alerta abierta, el negocio explica por qué sigue (queda en la bitácora de la red). */
export const alertAcknowledgement = trimmed(300).min(5, "Escribe por qué sigues adelante (al menos 5 letras)");

export interface DefaultAlertView {
  id: string;
  loanId: string;
  borrowerId: string;
  borrowerName: string;
  amountDueCents: number;
  daysOverdue: number;
  status: DefaultAlertStatus;
  reportedOn: string;
  expiresOn: string;
  disputeReason: string | null;
  reviewNote: string | null;
}

/** Lo que el dueño ve en la ficha del préstamo: si ya lo reportó o si se puede reportar. */
export interface LoanAlertStateView {
  alert: DefaultAlertView | null;
  eligible: boolean;
  /** Por qué todavía no se puede reportar. */
  reason: string | null;
}

/** Lo que la persona reportada ve de sus propias alertas (sí sabe qué negocio la reportó: tiene derecho a saberlo). */
export interface MyAlertView {
  id: string;
  organizationName: string;
  amountDueCents: number;
  status: DefaultAlertStatus;
  reportedOn: string;
  expiresOn: string;
  disputeReason: string | null;
  reviewNote: string | null;
}

export const disputeAlertRequest = z.object({ reason: trimmed(500).min(10, "Explica por qué no corresponde (al menos 10 letras)") });
export type DisputeAlertRequest = z.infer<typeof disputeAlertRequest>;

/** La plataforma decide una disputa: la alerta se mantiene o se quita. */
export const reviewDisputeRequest = z.object({
  decision: z.enum(["KEEP", "REMOVE"]),
  note: trimmed(500).min(5, "Escribe el motivo de la decisión"),
});
export type ReviewDisputeRequest = z.infer<typeof reviewDisputeRequest>;

export interface DisputedAlertView extends MyAlertView {
  borrowerName: string;
  disputedOn: string | null;
}

// ---------- Identidad de quien pide crédito ----------

export type IdentityStatus = "PENDING" | "VERIFIED" | "REJECTED";

export const IDENTITY_STATUS_LABELS: Record<IdentityStatus, string> = {
  PENDING: "En revisión",
  VERIFIED: "Identidad verificada",
  REJECTED: "Rechazada: vuelve a enviarla",
};

/** Foto en base64 (ya reducida en el navegador). Máximo 2 MB decodificada. */
const photoBase64 = z.string().min(8, "Falta la foto").max(2_900_000, "La foto pesa más de 2 MB");

export const submitIdentityRequest = z.object({
  nationalId: trimmed(20).min(1, "Escribe tu DNI"),
  documentPhotoBase64: photoBase64,
  selfiePhotoBase64: photoBase64,
  /** Acepta que la plataforma revise sus fotos y que su DNI se use para la alerta de la red. */
  consent: z.literal(true, "Debes aceptar para continuar"),
});
export type SubmitIdentityRequest = z.infer<typeof submitIdentityRequest>;

export interface MyIdentityView {
  status: IdentityStatus | null;
  /** DNI enmascarado (solo los últimos 4). */
  nationalIdMasked: string | null;
  submittedOn: string | null;
  reviewNote: string | null;
  /** Alertas de incumplimiento sobre su DNI. */
  alerts: MyAlertView[];
  /** Tiene una alerta activa: no puede publicar solicitudes hasta resolverla. */
  blocked: boolean;
}

export interface PendingIdentityView {
  userId: string;
  fullName: string;
  phone: string | null;
  nationalIdMasked: string;
  submittedOn: string;
  /** Alertas abiertas sobre ese DNI (para que la plataforma lo sepa al revisar). */
  openAlerts: number;
}

export const reviewIdentityRequest = z.object({
  decision: z.enum(["VERIFIED", "REJECTED"]),
  note: trimmed(300).optional(),
});
export type ReviewIdentityRequest = z.infer<typeof reviewIdentityRequest>;

// ---------- Índice de Confianza y ranking ----------

export type BusinessKindName = "LENDER" | "COMMERCE" | "EMPLOYER";

export interface RankingEntryView {
  position: number;
  organizationId: string;
  name: string;
  slug: string | null;
  kind: BusinessKindName;
  department: string | null;
  municipality: string | null;
  verifiedSince: string | null;
  score: number;
  parts: { history: number; fairCost: number; speed: number; fulfillment: number; rating: number };
  completedLoans: number;
  clientsRange: string;
  averageOfferAprBp: number | null;
  averageResponseHours: number | null;
  averageRating: number | null;
  ratingsCount: number;
  /** Sellos que se ganan con números («Más de 100 clientes atendidos», «Responde en menos de 2 horas»). */
  badges: string[];
}

export interface RankingView {
  generatedAt: string;
  marketMedianAprBp: number | null;
  minimumCompleted: number;
  weights: { history: number; fairCost: number; speed: number; fulfillment: number; rating: number };
  entries: RankingEntryView[];
}

export const rankingQuery = z.object({
  department: trimmed(60).optional(),
  kind: z.enum(["LENDER", "COMMERCE", "EMPLOYER"]).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const rateLenderRequest = z.object({ stars: z.number().int().min(1, "De 1 a 5 estrellas").max(5, "De 1 a 5 estrellas") });
export type RateLenderRequest = z.infer<typeof rateLenderRequest>;

/** Números públicos de la plataforma para la portada (solo agregados reales). */
export interface PublicStatsView {
  verifiedBusinesses: number;
  requestsAnswered: number;
  receiptsIssued: number;
  completedLoans: number;
}

/** Muestra «•••• 1234» a partir de un DNI. */
export function maskNationalId(nationalId: string): string {
  const digits = nationalId.replace(/\D/g, "");
  return `•••• ${digits.slice(-4)}`;
}
