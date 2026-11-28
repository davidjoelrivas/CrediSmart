import { addDays, isValidIsoDate } from "./dates";
import { outstandingOf, statusOf, type InstallmentBalance } from "./installment-balance";
import { Money } from "./money";

export class InvalidRescheduleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidRescheduleError";
  }
}

export interface RescheduleInput {
  /** Desde qué cuota se corre el calendario (esa y todas las siguientes que todavía no estén pagadas). */
  fromInstallment: number;
  /** Cuántos días se corren las fechas. */
  days: number;
  /** Si es verdadero, la mora todavía no pagada de las cuotas corridas se perdona. */
  waiveLateFees: boolean;
}

export interface RescheduleResult {
  balances: InstallmentBalance[];
  /** Cuántas cuotas cambiaron de fecha. */
  shifted: number;
  /** Mora perdonada (cero si no se pidió perdonarla). */
  waivedLateFees: Money;
}

export const MAX_EXTENSION_DAYS = 90;

/**
 * Prórroga: corre las fechas de vencimiento de una cuota y de las siguientes sin cambiar lo que se debe de capital ni
 * de interés (el calendario se mueve, no el monto). Las cuotas ya pagadas no se tocan.
 */
export function rescheduleInstallments(
  balances: readonly InstallmentBalance[],
  input: RescheduleInput,
): RescheduleResult {
  if (!Number.isInteger(input.days) || input.days < 1 || input.days > MAX_EXTENSION_DAYS) {
    throw new InvalidRescheduleError(`La prórroga debe ser de 1 a ${MAX_EXTENSION_DAYS} días`);
  }
  const target = balances.find((balance) => balance.number === input.fromInstallment);
  if (!target) {
    throw new InvalidRescheduleError(`La cuota ${input.fromInstallment} no existe`);
  }
  if (statusOf(target) === "PAID") {
    throw new InvalidRescheduleError("Esa cuota ya está pagada: elige una cuota pendiente");
  }

  let shifted = 0;
  let waived = Money.zero();
  const updated = balances.map((balance) => {
    if (balance.number < input.fromInstallment || statusOf(balance) === "PAID") {
      return balance;
    }
    if (!isValidIsoDate(balance.dueDate)) {
      throw new InvalidRescheduleError("Una cuota tiene una fecha inválida");
    }
    shifted += 1;
    const owed = outstandingOf(balance).lateFee;
    waived = input.waiveLateFees ? waived.add(owed) : waived;
    return {
      ...balance,
      dueDate: addDays(balance.dueDate, input.days),
      lateFeeDue: input.waiveLateFees ? balance.lateFeePaid : balance.lateFeeDue,
    };
  });
  return { balances: updated, shifted, waivedLateFees: waived };
}
