import type { PaymentMethod } from "@app/domain";

/** Un artículo del catálogo de una casa comercial. No es inventario: no lleva existencias ni costo. */
export interface Product {
  id: string;
  organizationId: string;
  name: string;
  sku: string | null;
  priceCents: number;
  active: boolean;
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
}
