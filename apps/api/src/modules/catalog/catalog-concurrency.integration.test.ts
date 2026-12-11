import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ConflictError } from "../../shared/application/errors";
import type { RequestContext } from "../../shared/application/ports";
import { FixedClock } from "../../shared/infrastructure/memory/in-memory-database";
import { createPool } from "../../shared/infrastructure/postgres/connection";
import { PostgresDatabase } from "../../shared/infrastructure/postgres/postgres-database";
import { selectRows } from "../../shared/infrastructure/postgres/sql";
import { newUuidV7, UuidV7Generator } from "../../shared/infrastructure/postgres/uuid";
import { seedOrganization, testCipher, testDatabaseConfig } from "../../testing/postgres/test-database";
import { ApproveLoan } from "../lending/application/approve-loan";
import { PostgresLegalCapProvider } from "../lending/infrastructure/postgres/postgres-loan-support";
import { CreateInstallmentSale, DeliverSale, ProductCatalog, StockKeeper } from "./application/catalog-use-cases";

let pool: Pool;
let database: PostgresDatabase;

beforeAll(() => {
  pool = createPool(testDatabaseConfig());
  database = new PostgresDatabase(pool, testCipher);
});

afterAll(async () => {
  await database.close();
});

function system() {
  const unitOfWork = database.unitOfWork();
  const clock = new FixedClock("2026-12-11");
  const ids = new UuidV7Generator();
  const approveLoan = new ApproveLoan({ unitOfWork, clock, ids, legalCap: new PostgresLegalCapProvider(pool), requireFunds: false });
  return {
    catalog: new ProductCatalog({ unitOfWork, clock, ids }),
    stock: new StockKeeper({ unitOfWork, clock, ids }),
    sell: new CreateInstallmentSale({ unitOfWork, approveLoan }),
    deliver: new DeliverSale({ unitOfWork, clock, ids }),
  };
}

const saleInput = (productId: string, borrowerId: string) => ({
  productId,
  borrowerId,
  downPaymentCents: 300_000,
  rateBp: 0,
  ratePeriod: "MONTHLY" as const,
  paymentFrequency: "MONTHLY" as const,
  installments: 6,
  interestMethod: "FLAT" as const,
  startDate: "2026-12-11",
  lateFee: { type: "NONE" as const },
  graceDays: 0,
});

async function stockedProduct(units: number) {
  const { organizationId, borrowerId } = await seedOrganization(pool);
  const services = system();
  const context: RequestContext = { organizationId, actorId: newUuidV7() };
  const product = await services.catalog.create(context, { name: "Refrigeradora", priceCents: 1_800_000, costCents: 1_300_000, trackStock: true });
  if (units > 0) await services.stock.record(context, product.id, { kind: "RECEIPT", units });
  return { organizationId, borrowerId, services, context, productId: product.id };
}

describe("existencias con operaciones simultáneas (PostgreSQL real)", () => {
  it("dos ventas a la vez de la última unidad: solo una se registra", async () => {
    const { borrowerId, services, context, productId } = await stockedProduct(1);

    const results = await Promise.allSettled([services.sell.execute(context, saleInput(productId, borrowerId)), services.sell.execute(context, saleInput(productId, borrowerId))]);

    expect(results.filter((item) => item.status === "fulfilled")).toHaveLength(1);
    const failed = results.find((item) => item.status === "rejected") as PromiseRejectedResult;
    expect(failed.reason).toBeInstanceOf(ConflictError);
    const [product] = (await services.catalog.list(context)).filter((item) => item.id === productId);
    expect(product).toMatchObject({ stockUnits: 1, availableUnits: 0, pendingDeliveries: 1 });
  });

  it("entregar la misma venta dos veces a la vez descuenta una sola unidad", async () => {
    const { borrowerId, services, context, productId } = await stockedProduct(3);
    const loan = await services.sell.execute(context, saleInput(productId, borrowerId));

    await Promise.allSettled([services.deliver.execute(context, loan.id, { downPaymentMethod: "CASH" }), services.deliver.execute(context, loan.id, { downPaymentMethod: "CASH" })]);

    const [product] = (await services.catalog.list(context)).filter((item) => item.id === productId);
    expect(product!.stockUnits).toBe(2);
    const movements = await selectRows(pool, "SELECT units FROM stock_movements WHERE organization_id = $1 AND kind = 'SALE'", [context.organizationId]);
    expect(movements).toHaveLength(1);
  });

  it("un ajuste que resta y una entrega a la vez: la bodega nunca queda en negativo", async () => {
    const { borrowerId, services, context, productId } = await stockedProduct(1);
    const loan = await services.sell.execute(context, saleInput(productId, borrowerId));

    const results = await Promise.allSettled([
      services.stock.record(context, productId, { kind: "ADJUSTMENT", units: -1, note: "Conteo físico" }),
      services.deliver.execute(context, loan.id, { downPaymentMethod: "CASH" }),
    ]);

    expect(results.filter((item) => item.status === "fulfilled")).toHaveLength(1);
    const [product] = (await services.catalog.list(context)).filter((item) => item.id === productId);
    expect(product!.stockUnits).toBe(0);
  });
});
