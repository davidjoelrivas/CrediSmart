import { daysBetween } from "./dates";
import { daysOverdue } from "./late-fee-accrual";
import type { InstallmentBalance } from "./installment-balance";
import type { PaymentAllocation } from "./payment-allocation";

/**
 * Evaluación de riesgo EXPLICABLE de un cliente.
 *
 * Principios (plan maestro, principio 7: «Explicable antes que inteligente»):
 *  - Usa SOLO cómo ha pagado esta persona en este negocio. Nunca edad, sexo, lugar, familia ni nada parecido.
 *  - Son reglas visibles, no un número misterioso: cada resultado trae la lista de motivos que lo produjeron.
 *  - Es una guía para quien decide. NUNCA aprueba ni rechaza nada por sí sola.
 */

export type RiskLevel = "NO_HISTORY" | "LOW" | "MEDIUM" | "HIGH";
export type RiskEffect = "GOOD" | "NEUTRAL" | "BAD";

/** Umbrales de las reglas. Están a la vista (se muestran en pantalla) para que nadie tenga que adivinar cómo se decide. */
export const RISK_RULES = {
  /** Cuotas vencidas necesarias para opinar. Con menos, el resultado es «Sin historial». */
  minHistoryInstallments: 3,
  /** Días de tolerancia: pagar hasta este día después del vencimiento cuenta como «a tiempo». */
  onTimeGraceDays: 3,
  /** Atraso actual que ya es preocupante / grave. */
  mediumOverdueDays: 4,
  highOverdueDays: 30,
  /** Porcentaje de cuotas pagadas tarde o sin pagar a partir del cual sube el riesgo. */
  mediumLatePercent: 20,
  highLatePercent: 40,
  /** Préstamos activos a la vez que se consideran mucha deuda con este mismo negocio. */
  manyActiveLoans: 3,
} as const;

export interface RiskPayment {
  receivedOn: string;
  /** Un reverso deshace un pago anterior: en vez de sumar, resta. */
  isReversal: boolean;
  allocations: readonly PaymentAllocation[];
}

export interface RiskLoan {
  status: "PENDING_SIGNATURE" | "ACTIVE" | "PAID_OFF" | "WRITTEN_OFF" | "CANCELLED";
  balances: readonly InstallmentBalance[];
  payments: readonly RiskPayment[];
}

export interface RiskFactor {
  code: string;
  effect: RiskEffect;
  /** Frase corta para la lista. */
  label: string;
  /** Una oración con las cifras concretas. */
  detail: string;
}

export interface RiskStats {
  /** Cuotas ya vencidas de préstamos entregados (activos, pagados o castigados). */
  dueInstallments: number;
  paidOnTime: number;
  paidLate: number;
  /** Vencidas que todavía no se pagan completas. */
  unpaidOverdue: number;
  /** Atraso de hoy: el mayor entre sus préstamos activos. */
  currentDaysOverdue: number;
  /** El mayor atraso que tuvo alguna cuota alguna vez (incluidas las que ya pagó). */
  worstDaysLate: number;
  activeLoans: number;
  paidOffLoans: number;
  writtenOffLoans: number;
}

export interface RiskAssessment {
  level: RiskLevel;
  stats: RiskStats;
  factors: RiskFactor[];
}

export const RISK_LEVEL_LABELS: Record<RiskLevel, string> = {
  NO_HISTORY: "Sin historial suficiente",
  LOW: "Riesgo bajo",
  MEDIUM: "Riesgo medio",
  HIGH: "Riesgo alto",
};

function cents(allocation: PaymentAllocation): number {
  return allocation.principal.toCents() + allocation.interest.toCents();
}

/**
 * Fecha en que cada cuota quedó pagada (capital + interés), reconstruida con los pagos en orden de fecha.
 * Los reversos restan: si un pago se deshizo, la cuota vuelve a estar pendiente. Devuelve `null` si hoy sigue sin pagarse.
 */
function settlementDates(loan: RiskLoan): Map<number, string | null> {
  const owed = new Map(loan.balances.map((balance) => [balance.number, balance.principalDue.toCents() + balance.interestDue.toCents()]));
  const paid = new Map<number, number>();
  const settled = new Map<number, string | null>(loan.balances.map((balance) => [balance.number, null]));
  const ordered = loan.payments.map((payment, index) => ({ payment, index })).sort((a, b) => a.payment.receivedOn.localeCompare(b.payment.receivedOn) || a.index - b.index);
  for (const { payment } of ordered) {
    for (const allocation of payment.allocations) {
      const next = (paid.get(allocation.installmentNumber) ?? 0) + (payment.isReversal ? -1 : 1) * cents(allocation);
      paid.set(allocation.installmentNumber, next);
      const due = owed.get(allocation.installmentNumber);
      if (due === undefined) {
        continue;
      }
      if (next >= due && settled.get(allocation.installmentNumber) === null) {
        settled.set(allocation.installmentNumber, payment.receivedOn);
      } else if (next < due) {
        settled.set(allocation.installmentNumber, null);
      }
    }
  }
  return settled;
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** Evalúa el historial de un cliente a la fecha `today`. Es una función pura: mismos datos, mismo resultado. */
export function assessRisk(loans: readonly RiskLoan[], today: string): RiskAssessment {
  const delivered = loans.filter((loan) => loan.status === "ACTIVE" || loan.status === "PAID_OFF" || loan.status === "WRITTEN_OFF");
  const stats: RiskStats = {
    dueInstallments: 0,
    paidOnTime: 0,
    paidLate: 0,
    unpaidOverdue: 0,
    currentDaysOverdue: 0,
    worstDaysLate: 0,
    activeLoans: delivered.filter((loan) => loan.status === "ACTIVE").length,
    paidOffLoans: delivered.filter((loan) => loan.status === "PAID_OFF").length,
    writtenOffLoans: delivered.filter((loan) => loan.status === "WRITTEN_OFF").length,
  };

  for (const loan of delivered) {
    if (loan.status === "ACTIVE") {
      stats.currentDaysOverdue = Math.max(stats.currentDaysOverdue, daysOverdue(loan.balances, today));
    }
    const settled = settlementDates(loan);
    for (const balance of loan.balances) {
      if (balance.dueDate > today) {
        continue;
      }
      const paidOn = settled.get(balance.number) ?? null;
      const daysLate = Math.max(0, daysBetween(balance.dueDate, paidOn ?? today));
      // Una cuota sin pagar que venció hace poco (dentro de la tolerancia) todavía no cuenta como tarde.
      if (paidOn === null && daysLate <= RISK_RULES.onTimeGraceDays) {
        continue;
      }
      stats.dueInstallments += 1;
      stats.worstDaysLate = Math.max(stats.worstDaysLate, daysLate);
      if (paidOn === null) {
        stats.unpaidOverdue += 1;
      } else if (daysLate <= RISK_RULES.onTimeGraceDays) {
        stats.paidOnTime += 1;
      } else {
        stats.paidLate += 1;
      }
    }
  }

  const latePercent = stats.dueInstallments === 0 ? 0 : Math.round(((stats.paidLate + stats.unpaidOverdue) * 100) / stats.dueInstallments);
  const enoughHistory = stats.dueInstallments >= RISK_RULES.minHistoryInstallments;
  const factors: RiskFactor[] = [];
  let level: RiskLevel;

  // ---- Motivos que suben el riesgo ----
  const high: RiskFactor[] = [];
  const medium: RiskFactor[] = [];
  if (stats.writtenOffLoans > 0) {
    high.push({ code: "WRITTEN_OFF", effect: "BAD", label: "Tiene un préstamo castigado", detail: `${plural(stats.writtenOffLoans, "préstamo se dio", "préstamos se dieron")} por perdido${stats.writtenOffLoans === 1 ? "" : "s"}.` });
  }
  if (stats.currentDaysOverdue > RISK_RULES.highOverdueDays) {
    high.push({ code: "OVERDUE_NOW_HIGH", effect: "BAD", label: "Atraso grave hoy", detail: `Lleva ${plural(stats.currentDaysOverdue, "día", "días")} de atraso (más de ${RISK_RULES.highOverdueDays}).` });
  } else if (stats.currentDaysOverdue >= RISK_RULES.mediumOverdueDays) {
    medium.push({ code: "OVERDUE_NOW", effect: "BAD", label: "Tiene atraso hoy", detail: `Lleva ${plural(stats.currentDaysOverdue, "día", "días")} de atraso.` });
  }
  if (enoughHistory && latePercent >= RISK_RULES.highLatePercent) {
    high.push({ code: "LATE_RATIO_HIGH", effect: "BAD", label: "Paga tarde con mucha frecuencia", detail: `${latePercent}% de sus cuotas vencidas se pagaron tarde o siguen sin pagar (límite: ${RISK_RULES.highLatePercent}%).` });
  } else if (enoughHistory && latePercent >= RISK_RULES.mediumLatePercent) {
    medium.push({ code: "LATE_RATIO", effect: "BAD", label: "Paga tarde a veces", detail: `${latePercent}% de sus cuotas vencidas se pagaron tarde o siguen sin pagar (límite: ${RISK_RULES.mediumLatePercent}%).` });
  }
  if (stats.worstDaysLate > RISK_RULES.highOverdueDays && stats.currentDaysOverdue <= RISK_RULES.highOverdueDays) {
    medium.push({ code: "WORST_LATE", effect: "BAD", label: "Tuvo un atraso largo", detail: `Alguna cuota llegó a ${plural(stats.worstDaysLate, "día", "días")} de atraso (más de ${RISK_RULES.highOverdueDays}).` });
  }
  if (stats.activeLoans >= RISK_RULES.manyActiveLoans) {
    medium.push({ code: "MANY_LOANS", effect: "BAD", label: "Varios préstamos a la vez", detail: `Tiene ${stats.activeLoans} préstamos activos contigo (a partir de ${RISK_RULES.manyActiveLoans} se considera mucha deuda).` });
  }

  if (high.length > 0) {
    level = "HIGH";
  } else if (medium.length > 0) {
    level = "MEDIUM";
  } else if (enoughHistory) {
    level = "LOW";
  } else {
    level = "NO_HISTORY";
  }
  factors.push(...high, ...medium);

  // ---- Motivos a favor y datos de contexto ----
  if (stats.dueInstallments === 0) {
    factors.push({ code: "NO_HISTORY", effect: "NEUTRAL", label: "Todavía no tiene cuotas vencidas", detail: "Sin cuotas vencidas no hay cómo saber cómo paga. Pide referencias y revisa sus documentos." });
  } else {
    if (!enoughHistory) {
      factors.push({ code: "SHORT_HISTORY", effect: "NEUTRAL", label: "Historial corto", detail: `Solo ${plural(stats.dueInstallments, "cuota vencida", "cuotas vencidas")}; hacen falta ${RISK_RULES.minHistoryInstallments} para opinar.` });
    }
    if (stats.paidOnTime > 0) {
      factors.push({ code: "ON_TIME", effect: "GOOD", label: "Cuotas pagadas a tiempo", detail: `${stats.paidOnTime} de ${stats.dueInstallments} cuotas vencidas se pagaron a tiempo (hasta ${RISK_RULES.onTimeGraceDays} días de tolerancia).` });
    }
  }
  if (stats.paidOffLoans > 0) {
    factors.push({ code: "PAID_OFF", effect: "GOOD", label: "Ya terminó de pagar préstamos", detail: `${plural(stats.paidOffLoans, "préstamo pagado", "préstamos pagados")} por completo.` });
  }
  if (stats.activeLoans > 0 && stats.currentDaysOverdue === 0) {
    factors.push({ code: "CURRENT", effect: "GOOD", label: "Está al día hoy", detail: "Ninguna cuota de sus préstamos activos está vencida." });
  }
  return { level, stats, factors };
}
