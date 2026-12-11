import type { PaymentMethod } from "@app/domain";
import { asNullableString, asNumber, asString, runStatement, selectRows, type Executor, type Row } from "../../../../shared/infrastructure/postgres/sql";
import type { InstallmentSaleRepository, ProductRepository } from "../../application/ports";
import type { InstallmentSale, Product } from "../../domain/catalog";

function productOf(row: Row): Product {
  return {
    id: asString(row.id),
    organizationId: asString(row.organization_id),
    name: asString(row.name),
    sku: asNullableString(row.sku),
    priceCents: asNumber(row.price_cents),
    active: row.active === true,
  };
}

/** Catálogo de artículos en Postgres. Siempre filtrado por negocio. */
export class PostgresProductRepository implements ProductRepository {
  constructor(private readonly db: Executor) {}

  async save(product: Product): Promise<void> {
    await runStatement(
      this.db,
      `INSERT INTO products (id, organization_id, name, sku, price_cents, active)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, sku = EXCLUDED.sku, price_cents = EXCLUDED.price_cents, active = EXCLUDED.active
       WHERE products.organization_id = EXCLUDED.organization_id`,
      [product.id, product.organizationId, product.name, product.sku, product.priceCents, product.active],
    );
  }

  async findById(organizationId: string, id: string): Promise<Product | null> {
    const [row] = await selectRows(
      this.db,
      "SELECT id, organization_id, name, sku, price_cents, active FROM products WHERE organization_id = $1 AND id = $2",
      [organizationId, id],
    );
    return row ? productOf(row) : null;
  }

  async list(organizationId: string): Promise<Product[]> {
    const rows = await selectRows(
      this.db,
      "SELECT id, organization_id, name, sku, price_cents, active FROM products WHERE organization_id = $1 ORDER BY active DESC, lower(name), id",
      [organizationId],
    );
    return rows.map(productOf);
  }

  async skuTaken(organizationId: string, sku: string, exceptId: string | null): Promise<boolean> {
    const [row] = await selectRows(
      this.db,
      "SELECT 1 AS hay FROM products WHERE organization_id = $1 AND lower(sku) = lower($2) AND ($3::uuid IS NULL OR id <> $3::uuid) LIMIT 1",
      [organizationId, sku, exceptId],
    );
    return Boolean(row);
  }

  async salesCountByProduct(organizationId: string): Promise<Map<string, number>> {
    const rows = await selectRows(
      this.db,
      "SELECT product_id, count(*)::int AS total FROM installment_sales WHERE organization_id = $1 GROUP BY product_id",
      [organizationId],
    );
    return new Map(rows.map((row) => [asString(row.product_id), asNumber(row.total)]));
  }
}

function saleOf(row: Row): InstallmentSale {
  return {
    loanId: asString(row.loan_id),
    organizationId: asString(row.organization_id),
    productId: asString(row.product_id),
    itemName: asString(row.item_name),
    priceCents: asNumber(row.price_cents),
    downPaymentCents: asNumber(row.down_payment_cents),
    financedCents: asNumber(row.financed_cents),
    deliveredOn: asNullableString(row.delivered_on),
    downPaymentMethod: asNullableString(row.down_payment_method) as PaymentMethod | null,
  };
}

/** Ventas a plazos en Postgres: una por crédito. Solo cambia una vez, al entregar el artículo. */
export class PostgresInstallmentSaleRepository implements InstallmentSaleRepository {
  constructor(private readonly db: Executor) {}

  async save(sale: InstallmentSale): Promise<void> {
    await runStatement(
      this.db,
      `INSERT INTO installment_sales (loan_id, organization_id, product_id, item_name, price_cents, down_payment_cents, financed_cents, delivered_on, down_payment_method)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (loan_id) DO UPDATE SET delivered_on = EXCLUDED.delivered_on, down_payment_method = EXCLUDED.down_payment_method
       WHERE installment_sales.organization_id = EXCLUDED.organization_id`,
      [sale.loanId, sale.organizationId, sale.productId, sale.itemName, sale.priceCents, sale.downPaymentCents, sale.financedCents, sale.deliveredOn, sale.downPaymentMethod],
    );
  }

  async findByLoan(organizationId: string, loanId: string): Promise<InstallmentSale | null> {
    const [row] = await selectRows(
      this.db,
      `SELECT loan_id, organization_id, product_id, item_name, price_cents, down_payment_cents, financed_cents, delivered_on, down_payment_method
       FROM installment_sales WHERE organization_id = $1 AND loan_id = $2`,
      [organizationId, loanId],
    );
    return row ? saleOf(row) : null;
  }

  async undeliveredLoanIds(organizationId: string): Promise<Set<string>> {
    const rows = await selectRows(this.db, "SELECT loan_id FROM installment_sales WHERE organization_id = $1 AND delivered_on IS NULL", [organizationId]);
    return new Set(rows.map((row) => asString(row.loan_id)));
  }
}
