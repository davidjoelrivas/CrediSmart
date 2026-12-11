import type { InstallmentSale, Product, SoldSummary, StockMovement } from "../domain/catalog";

export interface ProductRepository {
  save(product: Product): Promise<void>;
  findById(organizationId: string, id: string): Promise<Product | null>;
  /** Por nombre; los inactivos al final. */
  list(organizationId: string): Promise<Product[]>;
  /** ¿Otro artículo del negocio ya usa ese código interno? (sin importar mayúsculas) */
  skuTaken(organizationId: string, sku: string, exceptId: string | null): Promise<boolean>;
  /** Cuántas ventas a plazos tiene cada artículo. */
  salesCountByProduct(organizationId: string): Promise<Map<string, number>>;
  /**
   * Suma (o resta) existencias de forma atómica: la base no deja el resultado por debajo de cero aunque dos personas lo intenten a la
   * vez. Devuelve las existencias nuevas, o null si el artículo no existe o no alcanzan.
   */
  adjustStock(organizationId: string, id: string, change: number): Promise<number | null>;
}

export interface InstallmentSaleRepository {
  save(sale: InstallmentSale): Promise<void>;
  findByLoan(organizationId: string, loanId: string): Promise<InstallmentSale | null>;
  /** Los créditos que son ventas a plazos todavía sin entregar (no comprometen el capital para prestar). */
  undeliveredLoanIds(organizationId: string): Promise<Set<string>>;
  /** Cuántas ventas sin entregar tiene cada artículo: son lo que ya está comprometido de las existencias. */
  pendingDeliveriesByProduct(organizationId: string): Promise<Map<string, number>>;
  /** Lo vendido y entregado de cada artículo, con el costo con el que salió. */
  soldSummaryByProduct(organizationId: string): Promise<SoldSummary[]>;
}

export interface StockMovementRepository {
  append(movement: StockMovement): Promise<void>;
  /** Los más recientes primero, con el código del crédito cuando es una venta. */
  listByProduct(organizationId: string, productId: string, limit: number): Promise<(StockMovement & { loanCode: string | null })[]>;
}
