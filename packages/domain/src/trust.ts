import { addDays, daysBetween } from "./dates";

/**
 * Red de confianza de la plataforma: cuándo se puede reportar un incumplimiento y cómo se calcula el Índice de Confianza de un
 * negocio. Son reglas puras, sin base de datos, para que se puedan probar y explicar.
 */

/** Días de atraso de la cuota impaga más antigua a partir de los cuales el dueño puede reportar el incumplimiento. */
export const ALERT_MIN_DAYS_OVERDUE = 90;
/** Una alerta que nunca se resolvió deja de contar a los dos años. */
export const ALERT_VALIDITY_DAYS = 730;

export type AlertLoanStatus = "PENDING_SIGNATURE" | "ACTIVE" | "PAID_OFF" | "WRITTEN_OFF" | "CANCELLED";

export interface AlertEligibilityInput {
  loanStatus: AlertLoanStatus;
  /** Vencimiento de la cuota impaga más antigua (AAAA-MM-DD); null si no debe nada vencido. */
  oldestUnpaidDueDate: string | null;
  /** Lo que todavía debe del préstamo, en centavos. */
  outstandingCents: number;
  /** El cliente aceptó el aviso de privacidad (que explica la alerta de la red). */
  privacyConsented: boolean;
  today: string;
}

export type AlertEligibility =
  | { eligible: true; daysOverdue: number; expiresOn: string }
  | { eligible: false; reason: string };

/**
 * ¿Se puede reportar este préstamo? Solo un préstamo castigado (incobrable) o con más de 90 días de atraso, que todavía debe algo
 * y cuyo cliente aceptó el aviso de privacidad. Así la alerta no se usa como amenaza por un atraso de pocos días.
 */
export function alertEligibility(input: AlertEligibilityInput): AlertEligibility {
  if (!input.privacyConsented) {
    return { eligible: false, reason: "El cliente no ha aceptado el aviso de privacidad, que es el que explica la alerta de incumplimiento" };
  }
  if (input.outstandingCents <= 0) {
    return { eligible: false, reason: "El préstamo no tiene saldo pendiente" };
  }
  if (input.loanStatus !== "ACTIVE" && input.loanStatus !== "WRITTEN_OFF") {
    return { eligible: false, reason: "Solo se puede reportar un préstamo activo con atraso o uno castigado" };
  }
  const daysOverdue = input.oldestUnpaidDueDate ? Math.max(0, daysBetween(input.oldestUnpaidDueDate, input.today)) : 0;
  if (input.loanStatus === "ACTIVE" && daysOverdue <= ALERT_MIN_DAYS_OVERDUE) {
    return {
      eligible: false,
      reason: `Se puede reportar cuando la cuota más antigua pase de ${ALERT_MIN_DAYS_OVERDUE} días de atraso (hoy lleva ${daysOverdue}) o si el préstamo se castiga`,
    };
  }
  return { eligible: true, daysOverdue, expiresOn: addDays(input.today, ALERT_VALIDITY_DAYS) };
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Índice de Confianza
// ---------------------------------------------------------------------------------------------------------------------------------

/** Préstamos pagados completos que necesita un negocio para aparecer en el ranking (con menos, el índice no dice nada). */
export const RANKING_MIN_COMPLETED = 5;

/** Los pesos del índice: son públicos y suman 100. */
export const TRUST_WEIGHTS = { history: 30, fairCost: 25, speed: 20, fulfillment: 15, rating: 10 } as const;

export interface TrustInputs {
  /** Préstamos o ventas pagados completos dentro de CrediSmart (con pagos en varias fechas). */
  completedLoans: number;
  /** TEA promedio de las ofertas del negocio en el mercado (puntos base); null si no ha ofertado. */
  averageOfferAprBp: number | null;
  /** Mediana de la TEA de todas las ofertas del mercado; null si todavía no hay ofertas. */
  marketMedianAprBp: number | null;
  /** Horas promedio entre que se publica una solicitud y el negocio envía su oferta; null si no ha ofertado. */
  averageResponseHours: number | null;
  /** Ofertas suyas que alguien eligió. */
  acceptedOffers: number;
  /** De esas, cuántas terminaron en un pedido aprobado. */
  fulfilledOffers: number;
  /** Promedio de estrellas (1 a 5) de clientes con un préstamo real; null si nadie ha calificado. */
  averageRating: number | null;
}

export interface TrustIndex {
  /** De 0 a 100. */
  score: number;
  /** Lo que aportó cada parte, en puntos (ya multiplicado por su peso). */
  parts: { history: number; fairCost: number; speed: number; fulfillment: number; rating: number };
}

/** Sin datos de una parte se toma la mitad: ni premia ni castiga a quien recién empieza. */
const NEUTRAL = 0.5;
const FULL_HISTORY = 100;
const FAST_HOURS = 2;
const SLOW_HOURS = 72;

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/** Más préstamos completos, más puntos, pero con rendimiento decreciente: 100 préstamos ya dan el puntaje completo. */
function historyRatio(completed: number): number {
  return clamp01(Math.log10(1 + Math.max(0, completed)) / Math.log10(1 + FULL_HISTORY));
}

/** Cobrar como la mediana da la mitad; la mitad de la mediana o menos, todo; 1.5 veces la mediana o más, nada. */
function fairCostRatio(averageAprBp: number | null, medianAprBp: number | null): number {
  if (averageAprBp === null || medianAprBp === null || medianAprBp <= 0) {
    return NEUTRAL;
  }
  return clamp01(1.5 - averageAprBp / medianAprBp);
}

/** Responder en 2 horas o menos da todo; en 72 horas o más, nada. */
function speedRatio(hours: number | null): number {
  if (hours === null) {
    return NEUTRAL;
  }
  return clamp01((SLOW_HOURS - hours) / (SLOW_HOURS - FAST_HOURS));
}

function fulfillmentRatio(accepted: number, fulfilled: number): number {
  if (accepted <= 0) {
    return NEUTRAL;
  }
  return clamp01(fulfilled / accepted);
}

function ratingRatio(average: number | null): number {
  if (average === null) {
    return NEUTRAL;
  }
  return clamp01((average - 1) / 4);
}

const round1 = (value: number) => Math.round(value * 10) / 10;

/**
 * El Índice de Confianza CrediSmart: premia lo que le importa a quien pide crédito (que el negocio cumpla, cobre justo y responda
 * rápido), no lo que más gana el negocio. La fórmula es pública.
 */
export function trustIndex(inputs: TrustInputs): TrustIndex {
  const parts = {
    history: round1(historyRatio(inputs.completedLoans) * TRUST_WEIGHTS.history),
    fairCost: round1(fairCostRatio(inputs.averageOfferAprBp, inputs.marketMedianAprBp) * TRUST_WEIGHTS.fairCost),
    speed: round1(speedRatio(inputs.averageResponseHours) * TRUST_WEIGHTS.speed),
    fulfillment: round1(fulfillmentRatio(inputs.acceptedOffers, inputs.fulfilledOffers) * TRUST_WEIGHTS.fulfillment),
    rating: round1(ratingRatio(inputs.averageRating) * TRUST_WEIGHTS.rating),
  };
  const total = parts.history + parts.fairCost + parts.speed + parts.fulfillment + parts.rating;
  return { score: Math.min(100, Math.max(0, Math.round(total))), parts };
}

/** La mediana de una lista de números (null si está vacía). */
export function median(values: readonly number[]): number | null {
  if (values.length === 0) {
    return null;
  }
  const sorted = [...values].sort((first, second) => first - second);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : Math.round((sorted[middle - 1]! + sorted[middle]!) / 2);
}

/** El volumen se muestra en rangos, nunca exacto: el número de clientes de un negocio es dato suyo. */
export function clientsRange(count: number): string {
  if (count < 10) return "Menos de 10 clientes";
  if (count < 50) return "De 10 a 49 clientes";
  if (count < 100) return "De 50 a 99 clientes";
  if (count < 500) return "De 100 a 499 clientes";
  return "500 clientes o más";
}
