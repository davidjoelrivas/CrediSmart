import type { PaymentMethod } from "@app/domain";
import { asNullableString, asNumber, asString, runStatement, selectRows, type Executor, type Row } from "../../../../shared/infrastructure/postgres/sql";
import type { InstallmentSaleRepository, ProductRepository, StockMovementRepository } from "../../application/ports";
import type { InstallmentSale, Product, SoldSummary, StockMovement, StockMovementKind } from "../../domain/catalog";

const PRODUCT_COLUMNS = "id, organization_id, name, sku, price_cents, active, cost_cents, track_stock, stock_units";
const SALE_COLUMNS = "loan_id, organization_id, product_id, item_name, price_cents, down_payment_cents, financed_cents, delivered_on, down_payment_method, cost_cents, stock_discounted";

function productOf(row: Row): Product {
  return {
    id: asString(row.id),
    organizationId: asString(row.organization_id),
    name: asString(row.name),
    sku: asNullableString(row.sku),
    priceCents: asNumber(row.price_cents),
    active: row.active === true,
    costCents: row.cost_cents === null ? null : asNumber(row.cost_cents),
    trackStock: row.track_stock === true,
    stockUnits: asNumber(row.stock_units),
  };
}

/** Catálogo de artículos en Postgres. Siempre filtrado por negocio. */
export class PostgresProductRepository implements ProductRepository {
  /**
   * `lockRows`: dentro de una transacción, leer un artículo bloquea su fila. Así vender, entregar y mover existencias del mismo artículo
   * se atienden uno tras otro y dos ventas simultáneas no apartan la misma última unidad.
   */
  constructor(
    private readonly db: Executor,
    private readonly lockRows = false,
  ) {}

  async save(product: Product): Promise<void> {
    await runStatement(
      this.db,
      // Las existencias NO se actualizan aquí: solo cambian con adjustStock, que es atómico (guardar un artículo no puede pisar un descuento).
      `INSERT INTO products (id, organization_id, name, sku, price_cents, active, cost_cents, track_stock, stock_units)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, sku = EXCLUDED.sku, price_cents = EXCLUDED.price_cents, active = EXCLUDED.active,
         cost_cents = EXCLUDED.cost_cents, track_stock = EXCLUDED.track_stock
       WHERE products.organization_id = EXCLUDED.organization_id`,
      [product.id, product.organizationId, product.name, product.sku, product.priceCents, product.active, product.costCents, product.trackStock, product.stockUnits],
    );
  }

  async findById(organizationId: string, id: string): Promise<Product | null> {
    const lock = this.lockRows ? " FOR UPDATE" : "";
    const [row] = await selectRows(
      this.db,
      `SELECT ${PRODUCT_COLUMNS} FROM products WHERE organization_id = $1 AND id = $2${lock}`,
      [organizationId, id],
    );
    return row ? productOf(row) : null;
  }

  async list(organizationId: string): Promise<Product[]> {
    const rows = await selectRows(
      this.db,
      `SELECT ${PRODUCT_COLUMNS} FROM products WHERE organization_id = $1 ORDER BY active DESC, lower(name), id`,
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

  async adjustStock(organizationId: string, id: string, change: number): Promise<number | null> {
    // Un solo UPDATE: la condición y la resta se evalúan juntas bajo el bloqueo de la fila, así dos entregas a la vez no pasan de cero.
    const [row] = await selectRows(
      this.db,
      "UPDATE products SET stock_units = stock_units + $3 WHERE organization_id = $1 AND id = $2 AND stock_units + $3 >= 0 RETURNING stock_units",
      [organizationId, id, change],
    );
    return row ? asNumber(row.stock_units) : null;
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
    costCents: row.cost_cents === null ? null : asNumber(row.cost_cents),
    stockDiscounted: row.stock_discounted === true,
  };
}

/** Ventas a plazos en Postgres: una por crédito. Solo cambia una vez, al entregar el artículo. */
export class PostgresInstallmentSaleRepository implements InstallmentSaleRepository {
  constructor(private readonly db: Executor) {}

  async save(sale: InstallmentSale): Promise<void> {
    await runStatement(
      this.db,
      `INSERT INTO installment_sales (${SALE_COLUMNS})
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       ON CONFLICT (loan_id) DO UPDATE SET delivered_on = EXCLUDED.delivered_on, down_payment_method = EXCLUDED.down_payment_method,
         cost_cents = EXCLUDED.cost_cents, stock_discounted = EXCLUDED.stock_discounted
       WHERE installment_sales.organization_id = EXCLUDED.organization_id`,
      [sale.loanId, sale.organizationId, sale.productId, sale.itemName, sale.priceCents, sale.downPaymentCents, sale.financedCents, sale.deliveredOn, sale.downPaymentMethod, sale.costCents, sale.stockDiscounted],
    );
  }

  async findByLoan(organizationId: string, loanId: string): Promise<InstallmentSale | null> {
    const [row] = await selectRows(
      this.db,
      `SELECT ${SALE_COLUMNS} FROM installment_sales WHERE organization_id = $1 AND loan_id = $2`,
      [organizationId, loanId],
    );
    return row ? saleOf(row) : null;
  }

  async undeliveredLoanIds(organizationId: string): Promise<Set<string>> {
    const rows = await selectRows(this.db, "SELECT loan_id FROM installment_sales WHERE organization_id = $1 AND delivered_on IS NULL", [organizationId]);
    return new Set(rows.map((row) => asString(row.loan_id)));
  }

  async pendingDeliveriesByProduct(organizationId: string): Promise<Map<string, number>> {
    const rows = await selectRows(
      this.db,
      "SELECT product_id, count(*)::int AS total FROM installment_sales WHERE organization_id = $1 AND delivered_on IS NULL GROUP BY product_id",
      [organizationId],
    );
    return new Map(rows.map((row) => [asString(row.product_id), asNumber(row.total)]));
  }

  async soldSummaryByProduct(organizationId: string): Promise<SoldSummary[]> {
    const rows = await selectRows(
      this.db,
      `SELECT product_id,
              count(*)::int AS units,
              COALESCE(sum(price_cents), 0)::bigint AS revenue_cents,
              COALESCE(sum(cost_cents), 0)::bigint AS cost_cents,
              (count(cost_cents))::int AS units_with_cost,
              COALESCE(sum(price_cents) FILTER (WHERE cost_cents IS NOT NULL), 0)::bigint AS revenue_with_cost_cents
         FROM installment_sales
        WHERE organization_id = $1 AND delivered_on IS NOT NULL
        GROUP BY product_id`,
      [organizationId],
    );
    return rows.map((row) => ({
      productId: asString(row.product_id),
      units: asNumber(row.units),
      revenueCents: asNumber(row.revenue_cents),
      costCents: asNumber(row.cost_cents),
      unitsWithCost: asNumber(row.units_with_cost),
      revenueWithCostCents: asNumber(row.revenue_with_cost_cents),
    }));
  }
}

/** Historial de existencias en Postgres. Solo se agrega: la base impide cambiar o borrar un movimiento. */
export class PostgresStockMovementRepository implements StockMovementRepository {
  constructor(private readonly db: Executor) {}

  async append(movement: StockMovement): Promise<void> {
    await runStatement(
      this.db,
      `INSERT INTO stock_movements (id, organization_id, product_id, kind, units, loan_id, note, actor_id, occurred_on)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [movement.id, movement.organizationId, movement.productId, movement.kind, movement.units, movement.loanId, movement.note, movement.actorId, movement.occurredOn],
    );
  }

  async listByProduct(organizationId: string, productId: string, limit: number): Promise<(StockMovement & { loanCode: string | null })[]> {
    const rows = await selectRows(
      this.db,
      `SELECT m.id, m.organization_id, m.product_id, m.kind, m.units, m.loan_id, m.note, m.actor_id, m.occurred_on, l.code AS loan_code
         FROM stock_movements m
         LEFT JOIN loans l ON l.organization_id = m.organization_id AND l.id = m.loan_id
        WHERE m.organization_id = $1 AND m.product_id = $2
        ORDER BY m.created_at DESC, m.id DESC
        LIMIT $3`,
      [organizationId, productId, limit],
    );
    return rows.map((row) => ({
      id: asString(row.id),
      organizationId: asString(row.organization_id),
      productId: asString(row.product_id),
      kind: asString(row.kind) as StockMovementKind,
      units: asNumber(row.units),
      loanId: asNullableString(row.loan_id),
      note: asNullableString(row.note),
      actorId: asNullableString(row.actor_id),
      occurredOn: asString(row.occurred_on),
      loanCode: asNullableString(row.loan_code),
    }));
  }
}
