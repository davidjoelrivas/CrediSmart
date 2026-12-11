import type { InstallmentSale, Product } from "../domain/catalog";

export interface ProductRepository {
  save(product: Product): Promise<void>;
  findById(organizationId: string, id: string): Promise<Product | null>;
  /** Por nombre; los inactivos al final. */
  list(organizationId: string): Promise<Product[]>;
  /** ¿Otro artículo del negocio ya usa ese código interno? (sin importar mayúsculas) */
  skuTaken(organizationId: string, sku: string, exceptId: string | null): Promise<boolean>;
  /** Cuántas ventas a plazos tiene cada artículo. */
  salesCountByProduct(organizationId: string): Promise<Map<string, number>>;
}

export interface InstallmentSaleRepository {
  save(sale: InstallmentSale): Promise<void>;
  findByLoan(organizationId: string, loanId: string): Promise<InstallmentSale | null>;
  /** Los créditos que son ventas a plazos todavía sin entregar (no comprometen el capital para prestar). */
  undeliveredLoanIds(organizationId: string): Promise<Set<string>>;
}
