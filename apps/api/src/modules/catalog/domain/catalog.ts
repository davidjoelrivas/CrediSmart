import type { PaymentMethod } from "@app/domain";

/** Un artículo del catálogo de una casa comercial. Si lleva existencias, no se vende sin ellas; el costo sirve para el margen. */
export interface Product {
  id: string;
  organizationId: string;
  name: string;
  sku: string | null;
  priceCents: number;
  active: boolean;
  /** Lo que le cuesta al negocio; null = no lo sabe. */
  costCents: number | null;
  /** ¿Lleva existencias? Si no, `stockUnits` no significa nada y el artículo se vende sin límite. */
  trackStock: boolean;
  stockUnits: number;
}

/**
 * La venta a plazos que acompaña a un crédito. El crédito (`loans`) es el plan de cuotas de siempre; aquí queda qué se vendió, a qué
 * precio y con qué prima. Nombre y precio se guardan como se vendieron, aunque después cambien en el catálogo.
 */
export interface InstallmentSale {
  loanId: string;
  organizationId: string;
  productId: string;
  itemName: string;
  priceCents: number;
  downPaymentCents: number;
  financedCents: number;
  deliveredOn: string | null;
  downPaymentMethod: PaymentMethod | null;
  /** El costo con el que salió el artículo al entregarlo (null = no se sabía). Fijo: no cambia si el costo del artículo cambia. */
  costCents: number | null;
  /** ¿Al entregarla se descontó de las existencias? */
  stockDiscounted: boolean;
}

export type StockMovementKind = "RECEIPT" | "SALE" | "ADJUSTMENT";

/** Un renglón del historial de existencias. Inmutable: un error se corrige con otro movimiento. */
export interface StockMovement {
  id: string;
  organizationId: string;
  productId: string;
  kind: StockMovementKind;
  /** Con signo: una entrada suma, una venta resta. */
  units: number;
  loanId: string | null;
  note: string | null;
  actorId: string | null;
  occurredOn: string;
}

/** Lo vendido y entregado de un artículo, para el reporte de margen. */
export interface SoldSummary {
  productId: string;
  units: number;
  revenueCents: number;
  /** Costo de las unidades con costo conocido. */
  costCents: number;
  unitsWithCost: number;
  /** Ingresos de las unidades con costo conocido. */
  revenueWithCostCents: number;
}
