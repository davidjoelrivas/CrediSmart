import { daysBetween, isValidIsoDate } from "./dates";
import { outstandingOf, type InstallmentBalance } from "./installment-balance";
import { Money } from "./money";

export class InvalidSettlementError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidSettlementError";
  }
}

/** Cómo se compone lo que hay que pagar hoy para dejar el préstamo en cero. */
export interface SettlementQuote {
  asOf: string;
  /** Capital que todavía se debe (todo). */
  principal: Money;
  /** Interés de las cuotas que ya vencieron y no se pagó. */
  overdueInterest: Money;
  /** Interés ya ganado de la cuota en curso (proporcional a los días transcurridos). */
  accruedInterest: Money;
  /** Mora pendiente. */
  lateFee: Money;
  /** Total a pagar hoy. */
  total: Money;
  /** Interés de cuotas futuras que se deja de cobrar al cancelar antes. */
  waivedInterest: Money;
  /** Cuotas con sus montos ajustados: con ellas, pagar `total` deja todo en cero. */
  adjustedBalances: InstallmentBalance[];
}

/**
 * Cuánto cuesta cancelar un préstamo hoy.
 *
 * REGLA PROVISIONAL (pendiente de confirmar con el prestamista): se paga todo el capital pendiente, el interés de
 * las cuotas ya vencidas, el interés de la cuota en curso solo por los días que ya pasaron, y la mora; el interés
 * de las cuotas futuras no se cobra. Es la regla más habitual y la más favorable al cliente; si el prestamista
 * prefiere otra (por ejemplo cobrar la cuota en curso completa), se cambia aquí y nada más.
 *
 * Las cuotas deben venir con la mora ya calculada al día `asOf`.
 */
export function quoteEarlySettlement(
  balances: readonly InstallmentBalance[],
  startDate: string,
  asOf: string,
): SettlementQuote {
  if (!isValidIsoDate(asOf) || !isValidIsoDate(startDate)) {
    throw new InvalidSettlementError("Las fechas deben tener el formato AAAA-MM-DD");
  }
  if (asOf < startDate) {
    throw new InvalidSettlementError("No se puede liquidar antes de que empiece el préstamo");
  }

  let principal = Money.zero();
  let overdueInterest = Money.zero();
  let accruedInterest = Money.zero();
  let lateFee = Money.zero();
  let waivedInterest = Money.zero();

  const sorted = [...balances].sort((first, second) => first.number - second.number);
  const adjusted = sorted.map((balance, index) => {
    const outstanding = outstandingOf(balance);
    principal = principal.add(outstanding.principal);
    lateFee = lateFee.add(outstanding.lateFee);

    const periodStart = index === 0 ? startDate : sorted[index - 1]!.dueDate;
    let interestDue = balance.interestDue;

    if (balance.dueDate <= asOf) {
      // Ya venció: se debe el interés completo que falte.
      overdueInterest = overdueInterest.add(outstanding.interest);
    } else if (periodStart <= asOf) {
      // Cuota en curso: solo el interés de los días transcurridos.
      const elapsed = daysBetween(periodStart, asOf);
      const length = daysBetween(periodStart, balance.dueDate);
      const earned = length <= 0 ? balance.interestDue : balance.interestDue.multiplyByRatio(elapsed, length);
      interestDue = earned.compareTo(balance.interestPaid) === 1 ? earned : balance.interestPaid;
      accruedInterest = accruedInterest.add(interestDue.subtract(balance.interestPaid));
      waivedInterest = waivedInterest.add(balance.interestDue.subtract(interestDue));
    } else {
      // Cuota futura: no se cobra su interés (queda lo que ya se hubiera pagado).
      interestDue = balance.interestPaid;
      waivedInterest = waivedInterest.add(balance.interestDue.subtract(interestDue));
    }
    return { ...balance, interestDue };
  });

  return {
    asOf,
    principal,
    overdueInterest,
    accruedInterest,
    lateFee,
    total: principal.add(overdueInterest).add(accruedInterest).add(lateFee),
    waivedInterest,
    adjustedBalances: adjusted,
  };
}
