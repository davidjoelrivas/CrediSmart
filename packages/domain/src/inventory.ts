export class InsufficientStockError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InsufficientStockError";
  }
}

/** Lo que se puede vender de un artículo: lo que hay en bodega menos lo ya vendido que todavía no se entrega. Nunca negativo. */
export function availableUnits(stockUnits: number, pendingDeliveries: number): number {
  assertCount(stockUnits, "Las existencias");
  assertCount(pendingDeliveries, "Las entregas pendientes");
  return Math.max(0, stockUnits - pendingDeliveries);
}

/** Las existencias después de un movimiento (suma o resta). Si quedaran por debajo de cero, el movimiento no se puede hacer. */
export function stockAfter(stockUnits: number, change: number): number {
  assertCount(stockUnits, "Las existencias");
  if (!Number.isInteger(change) || change === 0) {
    throw new RangeError("Un movimiento de existencias debe ser un entero distinto de cero");
  }
  const next = stockUnits + change;
  if (next < 0) {
    throw new InsufficientStockError(`Solo hay ${stockUnits} en existencia y el movimiento resta ${-change}`);
  }
  return next;
}

/** Ganancia bruta de una venta: precio menos costo. null si el negocio no sabe lo que le costó el artículo. */
export function grossMarginCents(priceCents: number, costCents: number | null): number | null {
  assertCount(priceCents, "El precio");
  if (costCents === null) return null;
  assertCount(costCents, "El costo");
  return priceCents - costCents;
}

export interface SoldLine {
  units: number;
  revenueCents: number;
  /** Suma del costo de las unidades cuyo costo se conocía al entregarlas. */
  costCents: number;
  /** Cuántas de esas unidades tenían costo conocido. */
  unitsWithCost: number;
}

export interface MarginSummary {
  units: number;
  revenueCents: number;
  /** Costo de lo vendido, solo de las unidades con costo conocido. */
  costCents: number;
  /** Ingresos de las unidades con costo conocido (la base honesta para el margen). */
  revenueWithCostCents: number;
  /** Ganancia bruta sobre lo que tiene costo conocido. */
  marginCents: number;
  /** Margen en puntos base sobre esos ingresos; null si no hay nada con costo. */
  marginBp: number | null;
  /** Unidades vendidas sin costo conocido: no entran al margen. */
  unitsWithoutCost: number;
}

/**
 * Resume lo vendido. El margen solo cuenta lo que tiene costo conocido: una unidad sin costo no se trata como costo cero, porque
 * inflaría la ganancia. Esas unidades se informan aparte.
 */
export function summarizeMargin(lines: readonly { units: number; revenueCents: number; costCents: number; unitsWithCost: number; revenueWithCostCents: number }[]): MarginSummary {
  let units = 0;
  let revenueCents = 0;
  let costCents = 0;
  let unitsWithCost = 0;
  let revenueWithCostCents = 0;
  for (const line of lines) {
    for (const [value, label] of [[line.units, "Las unidades"], [line.revenueCents, "Los ingresos"], [line.costCents, "El costo"], [line.unitsWithCost, "Las unidades con costo"], [line.revenueWithCostCents, "Los ingresos con costo"]] as const) {
      assertCount(value, label);
    }
    if (line.unitsWithCost > line.units || line.revenueWithCostCents > line.revenueCents) {
      throw new RangeError("Lo que tiene costo conocido no puede superar a lo vendido");
    }
    units += line.units;
    revenueCents += line.revenueCents;
    costCents += line.costCents;
    unitsWithCost += line.unitsWithCost;
    revenueWithCostCents += line.revenueWithCostCents;
  }
  const marginCents = revenueWithCostCents - costCents;
  return {
    units,
    revenueCents,
    costCents,
    revenueWithCostCents,
    marginCents,
    marginBp: revenueWithCostCents > 0 ? Math.round((marginCents * 10_000) / revenueWithCostCents) : null,
    unitsWithoutCost: units - unitsWithCost,
  };
}

function assertCount(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`${label} debe ser un entero mayor o igual que cero`);
  }
}
