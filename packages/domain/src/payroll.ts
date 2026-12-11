import { isValidIsoDate } from "./dates";
import { outstandingOf, type InstallmentBalance } from "./installment-balance";
import { Money } from "./money";

export class InvalidPayrollError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidPayrollError";
  }
}

/** Lo que se descuenta de un crédito en una planilla: qué cuotas y cuánto, con su desglose. */
export interface PayrollDeduction {
  /** Los números de las cuotas que vencen hasta el día de pago y tienen algo pendiente. */
  installments: number[];
  principal: Money;
  interest: Money;
  lateFee: Money;
  /** El monto a descontar del salario: todo lo pendiente de esas cuotas. */
  total: Money;
}

/**
 * Cuánto se descuenta por planilla de un crédito en un día de pago: todo lo pendiente (mora, interés y capital) de las cuotas que
 * vencen ese día o antes. Una cuota que vence después no se toca, aunque falte poco: la planilla cobra lo vencido, no adelanta.
 * Lo ya pagado de una cuota (en parte o completo) no se vuelve a descontar.
 */
export function payrollDeduction(balances: readonly InstallmentBalance[], payDate: string): PayrollDeduction {
  if (!isValidIsoDate(payDate)) {
    throw new InvalidPayrollError("La fecha de pago de la planilla no es válida");
  }
  const result: PayrollDeduction = { installments: [], principal: Money.zero(), interest: Money.zero(), lateFee: Money.zero(), total: Money.zero() };
  for (const balance of balances) {
    if (balance.dueDate > payDate) {
      continue;
    }
    const outstanding = outstandingOf(balance);
    if (outstanding.total.isZero()) {
      continue;
    }
    result.installments.push(balance.number);
    result.principal = result.principal.add(outstanding.principal);
    result.interest = result.interest.add(outstanding.interest);
    result.lateFee = result.lateFee.add(outstanding.lateFee);
    result.total = result.total.add(outstanding.total);
  }
  return result;
}
