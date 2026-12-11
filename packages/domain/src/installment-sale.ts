import { Money } from "./money";

export class InvalidInstallmentSaleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidInstallmentSaleError";
  }
}

/** Las cifras de una venta a plazos: precio, prima (pago inicial) y lo que se financia en cuotas. */
export interface InstallmentSaleAmounts {
  price: Money;
  downPayment: Money;
  /** Precio menos prima: es el capital del plan de cuotas. */
  financed: Money;
}

/**
 * Valida y calcula una venta a plazos. La prima puede ser cero, pero no puede cubrir todo el precio: si se paga completo no es una
 * venta a plazos, es una venta de contado (y esa no pasa por este sistema).
 */
export function installmentSaleAmounts(priceCents: number, downPaymentCents: number): InstallmentSaleAmounts {
  if (!Number.isInteger(priceCents) || priceCents <= 0) {
    throw new InvalidInstallmentSaleError("El precio del artículo debe ser mayor que cero");
  }
  if (!Number.isInteger(downPaymentCents) || downPaymentCents < 0) {
    throw new InvalidInstallmentSaleError("La prima no puede ser negativa");
  }
  if (downPaymentCents >= priceCents) {
    throw new InvalidInstallmentSaleError("La prima cubre todo el precio: eso es una venta de contado, no a plazos");
  }
  const price = Money.fromCents(priceCents);
  const downPayment = Money.fromCents(downPaymentCents);
  return { price, downPayment, financed: price.subtract(downPayment) };
}
