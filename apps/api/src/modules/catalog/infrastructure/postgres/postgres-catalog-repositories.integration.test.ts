import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPool } from "../../../../shared/infrastructure/postgres/connection";
import { runStatement, selectRows } from "../../../../shared/infrastructure/postgres/sql";
import { newUuidV7 } from "../../../../shared/infrastructure/postgres/uuid";
import { seedOrganization, testDatabaseConfig } from "../../../../testing/postgres/test-database";
import type { InstallmentSale, Product } from "../../domain/catalog";
import { PostgresInstallmentSaleRepository, PostgresProductRepository, PostgresStockMovementRepository } from "./postgres-catalog-repositories";

let pool: Pool;
let products: PostgresProductRepository;
let sales: PostgresInstallmentSaleRepository;
let movements: PostgresStockMovementRepository;

beforeAll(() => {
  pool = createPool(testDatabaseConfig());
  products = new PostgresProductRepository(pool);
  sales = new PostgresInstallmentSaleRepository(pool);
  movements = new PostgresStockMovementRepository(pool);
});

afterAll(async () => {
  await pool.end();
});

function productOf(organizationId: string, overrides: Partial<Product> = {}): Product {
  return { id: newUuidV7(), organizationId, name: "Refrigeradora de 14 pies", sku: `REF-${newUuidV7().slice(-6)}`, priceCents: 1_800_000, active: true, costCents: null, trackStock: false, stockUnits: 0, ...overrides };
}

/** Un crédito aprobado (todavía sin entregar) que sirve de base a la venta. */
async function approvedLoan(organizationId: string, borrowerId: string): Promise<string> {
  const loanId = newUuidV7();
  await runStatement(
    pool,
    `INSERT INTO loans (id, organization_id, borrower_id, code, principal, rate_bp, rate_period, payment_frequency,
       installments_count, interest_method, start_date, apr_bp, status, approved_on)
     VALUES ($1, $2, $3, $4, 1500000, 0, 'MONTHLY', 'MONTHLY', 6, 'FLAT', '2026-12-10', 0, 'PENDING_SIGNATURE', '2026-12-10')`,
    [loanId, organizationId, borrowerId, `V-${loanId.slice(-6)}`],
  );
  return loanId;
}

function saleOf(product: Product, loanId: string, overrides: Partial<InstallmentSale> = {}): InstallmentSale {
  return {
    loanId,
    organizationId: product.organizationId,
    productId: product.id,
    itemName: product.name,
    priceCents: 1_800_000,
    downPaymentCents: 300_000,
    financedCents: 1_500_000,
    deliveredOn: null,
    downPaymentMethod: null,
    costCents: null,
    stockDiscounted: false,
    ...overrides,
  };
}

describe("PostgresProductRepository", () => {
  it("guarda, edita y lista los artículos de un negocio, sin mezclar negocios", async () => {
    const mine = await seedOrganization(pool);
    const other = await seedOrganization(pool);
    const product = productOf(mine.organizationId);
    await products.save(product);
    await products.save(productOf(other.organizationId));

    await products.save({ ...product, priceCents: 1_900_000, active: false });

    expect(await products.findById(mine.organizationId, product.id)).toEqual({ ...product, priceCents: 1_900_000, active: false });
    expect(await products.findById(other.organizationId, product.id)).toBeNull();
    expect((await products.list(mine.organizationId)).map((p) => p.id)).toEqual([product.id]);
  });

  it("no deja que otro negocio pise un artículo ajeno con el mismo id", async () => {
    const mine = await seedOrganization(pool);
    const other = await seedOrganization(pool);
    const product = productOf(mine.organizationId);
    await products.save(product);

    await products.save({ ...product, organizationId: other.organizationId, name: "Robado", priceCents: 1 });

    expect(await products.findById(mine.organizationId, product.id)).toEqual(product);
  });

  it("el código (SKU) es único por negocio sin importar mayúsculas", async () => {
    const mine = await seedOrganization(pool);
    const other = await seedOrganization(pool);
    const product = productOf(mine.organizationId, { sku: "TV-55" });
    await products.save(product);

    expect(await products.skuTaken(mine.organizationId, "tv-55", null)).toBe(true);
    expect(await products.skuTaken(mine.organizationId, "TV-55", product.id)).toBe(false);
    expect(await products.skuTaken(other.organizationId, "TV-55", null)).toBe(false);
    await expect(products.save(productOf(mine.organizationId, { sku: "tv-55" }))).rejects.toThrow();
  });

  it("la base rechaza un precio de cero", async () => {
    const mine = await seedOrganization(pool);

    await expect(products.save(productOf(mine.organizationId, { priceCents: 0 }))).rejects.toThrow();
  });
});

describe("PostgresInstallmentSaleRepository", () => {
  it("guarda la venta, la entrega una sola vez y cuenta las ventas por artículo", async () => {
    const mine = await seedOrganization(pool);
    const product = productOf(mine.organizationId);
    await products.save(product);
    const loanId = await approvedLoan(mine.organizationId, mine.borrowerId);
    const sale = saleOf(product, loanId);
    await sales.save(sale);

    expect(await sales.findByLoan(mine.organizationId, loanId)).toEqual(sale);
    expect(await sales.undeliveredLoanIds(mine.organizationId)).toEqual(new Set([loanId]));

    await sales.save({ ...sale, deliveredOn: "2026-12-11", downPaymentMethod: "TRANSFER", priceCents: 2_000_000, financedCents: 1_700_000 });

    expect(await sales.findByLoan(mine.organizationId, loanId)).toEqual({ ...sale, deliveredOn: "2026-12-11", downPaymentMethod: "TRANSFER" });
    expect(await sales.undeliveredLoanIds(mine.organizationId)).toEqual(new Set());
    expect(await products.salesCountByProduct(mine.organizationId)).toEqual(new Map([[product.id, 1]]));
  });

  it("la base exige que lo financiado sea el precio menos la prima y que la prima no cubra todo", async () => {
    const mine = await seedOrganization(pool);
    const product = productOf(mine.organizationId);
    await products.save(product);

    const descuadrada = await approvedLoan(mine.organizationId, mine.borrowerId);
    await expect(sales.save(saleOf(product, descuadrada, { financedCents: 1_400_000 }))).rejects.toThrow();
    const deContado = await approvedLoan(mine.organizationId, mine.borrowerId);
    await expect(sales.save(saleOf(product, deContado, { downPaymentCents: 1_800_000, financedCents: 0 }))).rejects.toThrow();
  });

  it("la base exige fecha de entrega y forma de pago de la prima juntas", async () => {
    const mine = await seedOrganization(pool);
    const product = productOf(mine.organizationId);
    await products.save(product);
    const loanId = await approvedLoan(mine.organizationId, mine.borrowerId);

    await expect(sales.save(saleOf(product, loanId, { deliveredOn: "2026-12-11" }))).rejects.toThrow();
  });

  it("la base no deja enlazar una venta con el artículo o el crédito de otro negocio", async () => {
    const mine = await seedOrganization(pool);
    const other = await seedOrganization(pool);
    const foreignProduct = productOf(other.organizationId);
    await products.save(foreignProduct);
    const myProduct = productOf(mine.organizationId);
    await products.save(myProduct);
    const myLoan = await approvedLoan(mine.organizationId, mine.borrowerId);
    const foreignLoan = await approvedLoan(other.organizationId, other.borrowerId);

    await expect(sales.save({ ...saleOf(foreignProduct, myLoan), organizationId: mine.organizationId })).rejects.toThrow();
    await expect(sales.save(saleOf(myProduct, foreignLoan))).rejects.toThrow();
  });

  it("las dos tablas tienen seguridad por fila activa", async () => {
    const rows = await selectRows(pool, "SELECT relname, relrowsecurity FROM pg_class WHERE relname IN ('products', 'installment_sales') ORDER BY relname");

    expect(rows).toEqual([
      { relname: "installment_sales", relrowsecurity: true },
      { relname: "products", relrowsecurity: true },
    ]);
  });
});

describe("existencias, costo y margen (migración 0039)", () => {
  it("guarda el costo y si lleva existencias, pero guardar un artículo no pisa sus existencias", async () => {
    const { organizationId } = await seedOrganization(pool);
    const product = productOf(organizationId, { costCents: 1_300_000, trackStock: true });
    await products.save(product);
    expect(await products.adjustStock(organizationId, product.id, 5)).toBe(5);

    // Quien guarda con una copia vieja (stockUnits: 0) no debe borrar lo que otro registró.
    await products.save({ ...product, priceCents: 1_850_000 });

    expect(await products.findById(organizationId, product.id)).toMatchObject({ costCents: 1_300_000, trackStock: true, stockUnits: 5, priceCents: 1_850_000 });
  });

  it("las existencias no bajan de cero: la base lo impide aunque dos entregas lo intenten a la vez", async () => {
    const { organizationId } = await seedOrganization(pool);
    const product = productOf(organizationId, { trackStock: true });
    await products.save(product);
    await products.adjustStock(organizationId, product.id, 1);

    const results = await Promise.all([products.adjustStock(organizationId, product.id, -1), products.adjustStock(organizationId, product.id, -1), products.adjustStock(organizationId, product.id, -1)]);

    expect(results.filter((value) => value === 0)).toHaveLength(1);
    expect(results.filter((value) => value === null)).toHaveLength(2);
    expect((await products.findById(organizationId, product.id))!.stockUnits).toBe(0);
    expect(await products.adjustStock(organizationId, newUuidV7(), 1)).toBeNull();
    await expect(runStatement(pool, "UPDATE products SET stock_units = -1 WHERE id = $1", [product.id])).rejects.toThrow(/ck_products_stock/);
  });

  it("el historial de existencias solo se agrega, con su crédito y sin repetir una venta", async () => {
    const { organizationId, borrowerId } = await seedOrganization(pool);
    const product = productOf(organizationId, { trackStock: true });
    await products.save(product);
    const loanId = await approvedLoan(organizationId, borrowerId);
    const base = { organizationId, productId: product.id, actorId: null, occurredOn: "2026-12-11" } as const;

    await movements.append({ ...base, id: newUuidV7(), kind: "RECEIPT", units: 3, loanId: null, note: "Llegó el pedido" });
    await movements.append({ ...base, id: newUuidV7(), kind: "SALE", units: -1, loanId, note: null });

    const list = await movements.listByProduct(organizationId, product.id, 10);
    expect(list.map((item) => [item.kind, item.units])).toEqual([["SALE", -1], ["RECEIPT", 3]]);
    expect(list[0]!.loanCode).toMatch(/^V-/);
    await expect(movements.append({ ...base, id: newUuidV7(), kind: "SALE", units: -1, loanId, note: null })).rejects.toThrow(/uq_stock_movements_sale/);
    await expect(runStatement(pool, "UPDATE stock_movements SET units = 9 WHERE organization_id = $1", [organizationId])).rejects.toThrow();
    await expect(runStatement(pool, "DELETE FROM stock_movements WHERE organization_id = $1", [organizationId])).rejects.toThrow();
  });

  it("la base rechaza movimientos incoherentes: entrada que resta, venta sin crédito, ajuste sin motivo", async () => {
    const { organizationId } = await seedOrganization(pool);
    const product = productOf(organizationId, { trackStock: true });
    await products.save(product);
    const base = { organizationId, productId: product.id, actorId: null, occurredOn: "2026-12-11" } as const;

    await expect(movements.append({ ...base, id: newUuidV7(), kind: "RECEIPT", units: -2, loanId: null, note: null })).rejects.toThrow(/ck_stock_movements_units/);
    await expect(movements.append({ ...base, id: newUuidV7(), kind: "SALE", units: -1, loanId: null, note: null })).rejects.toThrow(/ck_stock_movements_loan/);
    await expect(movements.append({ ...base, id: newUuidV7(), kind: "ADJUSTMENT", units: -1, loanId: null, note: null })).rejects.toThrow(/ck_stock_movements_note/);
    await expect(movements.append({ ...base, id: newUuidV7(), kind: "ADJUSTMENT", units: 0, loanId: null, note: "nada" })).rejects.toThrow(/ck_stock_movements_units/);
  });

  it("resume lo entregado con su costo fijo y deja aparte lo que no tenía costo; una venta sin entregar no cuenta", async () => {
    const { organizationId, borrowerId } = await seedOrganization(pool);
    const product = productOf(organizationId);
    await products.save(product);
    const deliveredWithCost = await approvedLoan(organizationId, borrowerId);
    const deliveredNoCost = await approvedLoan(organizationId, borrowerId);
    const pending = await approvedLoan(organizationId, borrowerId);
    await sales.save(saleOf(product, deliveredWithCost, { deliveredOn: "2026-12-11", downPaymentMethod: "CASH", costCents: 1_300_000, stockDiscounted: true }));
    await sales.save(saleOf(product, deliveredNoCost, { deliveredOn: "2026-12-11", downPaymentMethod: "CASH" }));
    await sales.save(saleOf(product, pending));

    expect(await sales.soldSummaryByProduct(organizationId)).toEqual([
      { productId: product.id, units: 2, revenueCents: 3_600_000, costCents: 1_300_000, unitsWithCost: 1, revenueWithCostCents: 1_800_000 },
    ]);
    expect((await sales.pendingDeliveriesByProduct(organizationId)).get(product.id)).toBe(1);
    expect(await sales.findByLoan(organizationId, deliveredWithCost)).toMatchObject({ costCents: 1_300_000, stockDiscounted: true });
  });

  it("una venta sin entregar no puede traer costo ni descuento de existencias", async () => {
    const { organizationId, borrowerId } = await seedOrganization(pool);
    const product = productOf(organizationId);
    await products.save(product);
    const loanId = await approvedLoan(organizationId, borrowerId);

    await expect(sales.save(saleOf(product, loanId, { costCents: 5, stockDiscounted: true }))).rejects.toThrow(/ck_installment_sales_inventory_delivered/);
  });
});
