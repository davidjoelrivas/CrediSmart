/**
 * Cuánto se cobra por mes a un negocio que paga «por módulos»: el núcleo más los módulos que tiene encendidos.
 * Los precios son centavos de dólar (los fija la plataforma). Es una cuenta pura: no cobra nada, solo calcula y explica.
 */

export interface SubscriptionLine {
  /** `CORE` o la clave de un módulo. */
  key: string;
  cents: number;
}

export type ModuleSubscription =
  | { ok: true; lines: SubscriptionLine[]; totalCents: number }
  /** No se puede calcular porque a estas partes todavía no se les puso precio. */
  | { ok: false; unpriced: string[] };

/**
 * @param prices precio mensual de cada parte; `null` o ausente = «a confirmar».
 * @param enabled los módulos encendidos del negocio, en el orden en que se quiere el detalle.
 */
export function moduleSubscription(prices: Readonly<Record<string, number | null | undefined>>, enabled: readonly string[]): ModuleSubscription {
  const keys = ["CORE", ...enabled.filter((key) => key !== "CORE")];
  const lines: SubscriptionLine[] = [];
  const unpriced: string[] = [];
  for (const key of keys) {
    const price = prices[key];
    if (price === null || price === undefined) {
      unpriced.push(key);
      continue;
    }
    if (!Number.isInteger(price) || price < 0) {
      throw new RangeError(`El precio de ${key} debe ser un monto en centavos, sin negativos`);
    }
    lines.push({ key, cents: price });
  }
  if (unpriced.length > 0) {
    return { ok: false, unpriced };
  }
  return { ok: true, lines, totalCents: lines.reduce((sum, line) => sum + line.cents, 0) };
}
