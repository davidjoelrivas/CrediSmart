import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMemoryServices } from "../testing/memory-services";
import { buildApp } from "./app";
import { SESSION_COOKIE } from "./security";

const PLATFORM_ORG = "01900000-0000-7000-8000-0000000000a1";
const PASSWORD = "una-clave-larga-123";

let system: ReturnType<typeof createMemoryServices>;
let app: FastifyInstance;
let admin: string;

interface Business {
  organizationId: string;
  session: string;
}
let comercial: Business;

const send = (session: string | null, method: "GET" | "POST" | "PUT" | "PATCH", url: string, payload?: unknown): Promise<LightMyRequestResponse> =>
  app.inject({ method, url, payload: payload as object, cookies: session ? { [SESSION_COOKIE]: session } : undefined });

async function sessionOf(login: string, password: string): Promise<string> {
  const response = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { login, password } });
  expect(response.statusCode, response.body).toBe(200);
  return response.cookies.find((cookie) => cookie.name === SESSION_COOKIE)!.value;
}

async function createBusiness(name: string, email: string, businessType: string): Promise<Business> {
  const created = await app.inject({
    method: "POST",
    url: "/api/v1/public/lender-applications",
    payload: { businessName: name, ownerName: "Dueña", email, phone: "99000000", department: "Copán", acceptTerms: true, businessType },
  });
  expect(created.statusCode, created.body).toBe(201);
  const verified = await send(admin, "POST", `/api/v1/platform/applications/${created.json().id}/verify`);
  const lender = verified.json().lender as { organizationId: string; temporaryPassword: string };
  return { organizationId: lender.organizationId, session: await sessionOf(email, lender.temporaryPassword) };
}

async function newClient(session: string, dni = "0801-1990-12345"): Promise<string> {
  const response = await send(session, "POST", "/api/v1/borrowers", { fullName: "María López", nationalId: dni, phone: "99887766", privacyConsent: true });
  expect(response.statusCode, response.body).toBe(201);
  return response.json().borrower.id as string;
}

async function newProduct(session: string, body: Record<string, unknown> = { name: "Refrigeradora de 14 pies", sku: "REF-14", priceCents: 1_800_000 }): Promise<string> {
  const response = await send(session, "POST", "/api/v1/catalog/products", body);
  expect(response.statusCode, response.body).toBe(201);
  return response.json().product.id as string;
}

const saleBody = (productId: string, borrowerId: string, extra: Record<string, unknown> = {}) => ({
  productId,
  borrowerId,
  downPaymentCents: 300_000,
  rateBp: 0,
  paymentFrequency: "MONTHLY",
  installments: 6,
  startDate: "2026-12-10",
  ...extra,
});

const report = async (session: string) => (await send(session, "GET", "/api/v1/accounting/report")).json();

beforeEach(async () => {
  system = createMemoryServices({ today: "2026-12-10", requireFunds: true });
  app = await buildApp(system.services, { loginRateLimitPerMinute: 1000, globalRateLimitPerMinute: 10_000 });
  await system.services.createUser.execute({ organizationId: PLATFORM_ORG, role: "PLATFORM_ADMIN", fullName: "Admin", email: "admin@plataforma.test", password: PASSWORD });
  admin = await sessionOf("admin@plataforma.test", PASSWORD);
  comercial = await createBusiness("Comercial La Económica", "ventas@laeconomica.test", "COMMERCE");
});

afterEach(async () => {
  await app.close();
});

describe("catálogo de artículos", () => {
  it("el dueño agrega, lista, cambia el precio y desactiva un artículo; todo queda en la bitácora", async () => {
    const id = await newProduct(comercial.session);
    await newProduct(comercial.session, { name: "Cocina de 4 hornillas", priceCents: 950_000 });

    const changed = await send(comercial.session, "PATCH", `/api/v1/catalog/products/${id}`, { priceCents: 1_750_000 });
    expect(changed.statusCode, changed.body).toBe(200);
    expect(changed.json().product).toMatchObject({ priceCents: 1_750_000, active: true, salesCount: 0 });
    await send(comercial.session, "PATCH", `/api/v1/catalog/products/${id}`, { active: false });

    const products = (await send(comercial.session, "GET", "/api/v1/catalog/products")).json().products as Array<{ name: string; active: boolean }>;
    // Los activos primero; el desactivado al final.
    expect(products.map((product) => [product.name, product.active])).toEqual([
      ["Cocina de 4 hornillas", true],
      ["Refrigeradora de 14 pies", false],
    ]);
    const audit = await system.harness.repositories.audit.recordsOf(comercial.organizationId);
    expect(audit.filter((record) => record.entity === "product").map((record) => record.action)).toEqual(["PRODUCT_CREATED", "PRODUCT_CREATED", "PRODUCT_UPDATED", "PRODUCT_UPDATED"]);
    expect(audit.find((record) => record.action === "PRODUCT_UPDATED")?.details).toMatchObject({ fromPriceCents: 1_800_000, toPriceCents: 1_750_000 });
  });

  it("valida los datos y no repite un código interno en el mismo negocio (sin importar mayúsculas)", async () => {
    await newProduct(comercial.session);

    expect((await send(comercial.session, "POST", "/api/v1/catalog/products", { name: "X", priceCents: 100 })).statusCode).toBe(400);
    expect((await send(comercial.session, "POST", "/api/v1/catalog/products", { name: "Lavadora", priceCents: 0 })).statusCode).toBe(400);
    expect((await send(comercial.session, "POST", "/api/v1/catalog/products", { name: "Lavadora", sku: "ref-14", priceCents: 900_000 })).statusCode).toBe(409);
    // Otro negocio sí puede usar el mismo código, y no ve el catálogo ajeno.
    const otro = await createBusiness("Muebles Paz", "paz@muebles.test", "COMMERCE");
    await newProduct(otro.session, { name: "Sala de 3 piezas", sku: "REF-14", priceCents: 2_000_000 });
    expect((await send(otro.session, "GET", "/api/v1/catalog/products")).json().products).toHaveLength(1);
  });

  it("un artículo de otro negocio no existe (404 al cambiarlo o venderlo)", async () => {
    const otro = await createBusiness("Muebles Paz", "paz@muebles.test", "COMMERCE");
    const ajeno = await newProduct(otro.session);
    const cliente = await newClient(comercial.session);

    expect((await send(comercial.session, "PATCH", `/api/v1/catalog/products/${ajeno}`, { priceCents: 1 })).statusCode).toBe(404);
    expect((await send(comercial.session, "POST", "/api/v1/catalog/sales", saleBody(ajeno, cliente))).statusCode).toBe(404);
  });
});

describe("venta a plazos", () => {
  it("vender: lo financiado es el precio menos la prima, al 0 % sin interés, y queda pendiente de firma", async () => {
    const product = await newProduct(comercial.session);
    const cliente = await newClient(comercial.session);

    const response = await send(comercial.session, "POST", "/api/v1/catalog/sales", saleBody(product, cliente));

    expect(response.statusCode, response.body).toBe(201);
    const loan = response.json().loan;
    expect(loan).toMatchObject({ status: "PENDING_SIGNATURE", principalCents: 1_500_000, aprBp: 0, installments: 6 });
    expect(loan.sale).toEqual({
      productId: product,
      itemName: "Refrigeradora de 14 pies",
      priceCents: 1_800_000,
      downPaymentCents: 300_000,
      financedCents: 1_500_000,
      deliveredOn: null,
      downPaymentMethod: null,
    });
    expect(loan.installmentsDetail.map((row: { principalDueCents: number; interestDueCents: number }) => row.principalDueCents + row.interestDueCents)).toEqual([
      250_000, 250_000, 250_000, 250_000, 250_000, 250_000,
    ]);
    const products = (await send(comercial.session, "GET", "/api/v1/catalog/products")).json().products;
    expect(products[0].salesCount).toBe(1);
  });

  it("vender no depende del efectivo: sin un lempira en caja se vende y se entrega (un préstamo de dinero sí lo necesita)", async () => {
    const product = await newProduct(comercial.session);
    const cliente = await newClient(comercial.session);
    expect((await report(comercial.session)).balanceSheet.cashCents).toBe(0);

    const sale = await send(comercial.session, "POST", "/api/v1/catalog/sales", saleBody(product, cliente));
    expect(sale.statusCode, sale.body).toBe(201);
    const delivered = await send(comercial.session, "POST", `/api/v1/loans/${sale.json().loan.id}/deliver`, { downPaymentMethod: "CASH" });
    expect(delivered.statusCode, delivered.body).toBe(200);
    expect(delivered.json().loan).toMatchObject({ status: "ACTIVE", disbursedOn: "2026-12-10", sale: { deliveredOn: "2026-12-10", downPaymentMethod: "CASH" } });

    // El mismo monto como préstamo de dinero: rechazado por falta de capital.
    const loan = await send(comercial.session, "POST", "/api/v1/loans", {
      borrowerId: cliente,
      terms: { principalCents: 1_500_000, rateBp: 0, ratePeriod: "MONTHLY", paymentFrequency: "MONTHLY", installments: 6, startDate: "2026-12-10" },
    });
    expect(loan.statusCode).toBe(409);
  });

  it("entregar registra Dr Cartera + Dr Caja (prima) / Cr Ventas a plazos (4103) y la contabilidad cuadra", async () => {
    const product = await newProduct(comercial.session);
    const cliente = await newClient(comercial.session);
    const sale = (await send(comercial.session, "POST", "/api/v1/catalog/sales", saleBody(product, cliente))).json().loan;

    await send(comercial.session, "POST", `/api/v1/loans/${sale.id}/deliver`, { downPaymentMethod: "TRANSFER" });

    const accounting = await report(comercial.session);
    expect(accounting.balanced).toBe(true);
    expect(accounting.incomeStatement).toMatchObject({ installmentSalesCents: 1_800_000, interestCents: 0, netIncomeCents: 1_800_000 });
    expect(accounting.balanceSheet).toMatchObject({ cashCents: 0, bankCents: 300_000, portfolioCents: 1_500_000, totalAssetsCents: 1_800_000, totalEquityCents: 1_800_000 });
    const entry = accounting.journal.find((item: { description: string }) => item.description.startsWith("Entrega de la venta a plazos"));
    expect(entry.lines.map((line: { accountCode: string; accountName: string; debitCents: number; creditCents: number }) => [line.accountCode, line.accountName, line.debitCents, line.creditCents])).toEqual([
      ["1201", "Cartera de préstamos (capital)", 1_500_000, 0],
      ["1102", "Bancos", 300_000, 0],
      ["4103", "Ventas a plazos", 0, 1_800_000],
    ]);
    const audit = await system.harness.repositories.audit.recordsOf(comercial.organizationId);
    expect(audit.find((record) => record.action === "SALE_DELIVERED")?.details).toMatchObject({ item: "Refrigeradora de 14 pies", priceCents: 1_800_000, downPaymentCents: 300_000 });
  });

  it("las cuotas se cobran como cualquier crédito, con recibo; al terminar queda pagado y la cartera en cero", async () => {
    const product = await newProduct(comercial.session, { name: "Celular", priceCents: 600_000 });
    const cliente = await newClient(comercial.session);
    const sale = (await send(comercial.session, "POST", "/api/v1/catalog/sales", saleBody(product, cliente, { downPaymentCents: 0, installments: 2 }))).json().loan;
    await send(comercial.session, "POST", `/api/v1/loans/${sale.id}/deliver`, {});

    for (const [index, key] of ["cuota-1-abcdefgh", "cuota-2-abcdefgh"].entries()) {
      const paid = await send(comercial.session, "POST", "/api/v1/payments", { loanId: sale.id, amountCents: 300_000, method: "CASH", idempotencyKey: key });
      expect(paid.statusCode, paid.body).toBe(201);
      expect(paid.json().receipt.folio).toBe(index + 1);
    }

    const detail = (await send(comercial.session, "GET", `/api/v1/loans/${sale.id}`)).json().loan;
    expect(detail.status).toBe("PAID_OFF");
    const accounting = await report(comercial.session);
    expect(accounting.balanceSheet).toMatchObject({ portfolioCents: 0, cashCents: 600_000 });
    expect(accounting.balanced).toBe(true);
  });

  it("una venta no se «desembolsa» en dinero, y un préstamo no se «entrega» como artículo", async () => {
    const product = await newProduct(comercial.session);
    const cliente = await newClient(comercial.session);
    const sale = (await send(comercial.session, "POST", "/api/v1/catalog/sales", saleBody(product, cliente))).json().loan;

    const disburse = await send(comercial.session, "POST", `/api/v1/loans/${sale.id}/disburse`, { method: "CASH" });
    expect(disburse.statusCode).toBe(409);
    expect(disburse.json().error.message).toMatch(/venta a plazos/);

    await send(comercial.session, "POST", "/api/v1/capital", { type: "CONTRIBUTION", amountCents: 1_000_000, method: "CASH" });
    const loan = await send(comercial.session, "POST", "/api/v1/loans", {
      borrowerId: cliente,
      terms: { principalCents: 500_000, rateBp: 300, ratePeriod: "MONTHLY", paymentFrequency: "MONTHLY", installments: 2, startDate: "2026-12-10" },
    });
    expect(loan.statusCode, loan.body).toBe(201);
    expect((await send(comercial.session, "POST", `/api/v1/loans/${loan.json().loan.id}/deliver`, {})).statusCode).toBe(404);
  });

  it("entregar dos veces no duplica nada", async () => {
    const product = await newProduct(comercial.session);
    const cliente = await newClient(comercial.session);
    const sale = (await send(comercial.session, "POST", "/api/v1/catalog/sales", saleBody(product, cliente))).json().loan;

    expect((await send(comercial.session, "POST", `/api/v1/loans/${sale.id}/deliver`, {})).statusCode).toBe(200);
    expect((await send(comercial.session, "POST", `/api/v1/loans/${sale.id}/deliver`, {})).statusCode).toBe(409);
    expect((await report(comercial.session)).incomeStatement.installmentSalesCents).toBe(1_800_000);
  });

  it("las ventas sin entregar no le quitan capital a los préstamos de dinero", async () => {
    const product = await newProduct(comercial.session);
    const cliente = await newClient(comercial.session);
    await send(comercial.session, "POST", "/api/v1/capital", { type: "CONTRIBUTION", amountCents: 500_000, method: "CASH" });
    await send(comercial.session, "POST", "/api/v1/catalog/sales", saleBody(product, cliente));

    const loan = await send(comercial.session, "POST", "/api/v1/loans", {
      borrowerId: cliente,
      terms: { principalCents: 500_000, rateBp: 300, ratePeriod: "MONTHLY", paymentFrequency: "MONTHLY", installments: 2, startDate: "2026-12-10" },
    });
    expect(loan.statusCode, loan.body).toBe(201);
  });

  it("rechaza una prima que paga todo, un artículo desactivado y un cliente que no es del negocio", async () => {
    const product = await newProduct(comercial.session);
    const cliente = await newClient(comercial.session);

    const allPaid = await send(comercial.session, "POST", "/api/v1/catalog/sales", saleBody(product, cliente, { downPaymentCents: 1_800_000 }));
    expect(allPaid.statusCode).toBe(422);
    expect(allPaid.json().error.message).toMatch(/venta de contado/);

    const otro = await createBusiness("Muebles Paz", "paz@muebles.test", "COMMERCE");
    const ajeno = await newClient(otro.session, "0801-1985-54321");
    expect((await send(comercial.session, "POST", "/api/v1/catalog/sales", saleBody(product, ajeno))).statusCode).toBe(404);

    await send(comercial.session, "PATCH", `/api/v1/catalog/products/${product}`, { active: false });
    const inactive = await send(comercial.session, "POST", "/api/v1/catalog/sales", saleBody(product, cliente));
    expect(inactive.statusCode).toBe(409);
    expect(inactive.json().error.message).toMatch(/desactivado/);
  });

  it("el contrato es de «venta a plazos»: trae el artículo, el precio y la prima, y sale en PDF", async () => {
    const product = await newProduct(comercial.session);
    const cliente = await newClient(comercial.session);
    const sale = (await send(comercial.session, "POST", "/api/v1/catalog/sales", saleBody(product, cliente))).json().loan;

    const data = await system.services.contractQueries.forLoan({ organizationId: comercial.organizationId, actorId: "x" }, sale.id);
    expect(data.sale).toEqual({ itemName: "Refrigeradora de 14 pies", priceCents: 1_800_000, downPaymentCents: 300_000 });
    expect(data.principalCents).toBe(1_500_000);
    const pdf = await send(comercial.session, "GET", `/api/v1/loans/${sale.id}/contract.pdf`);
    expect(pdf.statusCode).toBe(200);
    expect(pdf.headers["content-type"]).toContain("application/pdf");
    expect(pdf.rawPayload.subarray(0, 4).toString()).toBe("%PDF");
  });

  it("cambiar el precio del artículo no cambia la venta ya hecha", async () => {
    const product = await newProduct(comercial.session);
    const cliente = await newClient(comercial.session);
    const sale = (await send(comercial.session, "POST", "/api/v1/catalog/sales", saleBody(product, cliente))).json().loan;

    await send(comercial.session, "PATCH", `/api/v1/catalog/products/${product}`, { priceCents: 2_500_000, name: "Refrigeradora nueva" });

    const detail = (await send(comercial.session, "GET", `/api/v1/loans/${sale.id}`)).json().loan;
    expect(detail.sale).toMatchObject({ itemName: "Refrigeradora de 14 pies", priceCents: 1_800_000 });
  });
});

describe("permisos y módulo", () => {
  it("un prestamista nace sin el catálogo (no vende artículos) y una casa comercial con él", async () => {
    const prestamista = await createBusiness("Préstamos Rápidos", "dueno@rapidos.test", "LENDER");

    const lenderMe = (await send(prestamista.session, "GET", "/api/v1/auth/me")).json().user;
    expect(lenderMe.business.modules.CATALOG).toBe(false);
    expect(lenderMe.permissions).not.toContain("catalog:read");
    expect((await send(prestamista.session, "GET", "/api/v1/catalog/products")).statusCode).toBe(403);
    const commerceMe = (await send(comercial.session, "GET", "/api/v1/auth/me")).json().user;
    expect(commerceMe.business.modules.CATALOG).toBe(true);
    expect(commerceMe.permissions).toContain("catalog:manage");
  });

  it("con el módulo de catálogo apagado, el catálogo y vender responden 403; los préstamos de siempre siguen", async () => {
    const all = ["TEAM", "ACCOUNTING", "PRESCREENING", "MARKETPLACE", "BRANDING", "API"];
    const off = await send(admin, "PUT", `/api/v1/platform/organizations/${comercial.organizationId}/modules`, { enabled: all });
    expect(off.statusCode, off.body).toBe(200);

    expect((await send(comercial.session, "GET", "/api/v1/catalog/products")).statusCode).toBe(403);
    expect((await send(comercial.session, "POST", "/api/v1/catalog/products", { name: "Lavadora", priceCents: 900_000 })).statusCode).toBe(403);
    expect((await send(comercial.session, "GET", "/api/v1/loans")).statusCode).toBe(200);
  });

  it("sin sesión, 401", async () => {
    expect((await send(null, "GET", "/api/v1/catalog/products")).statusCode).toBe(401);
    expect((await send(null, "POST", "/api/v1/catalog/sales", {})).statusCode).toBe(401);
  });
});

describe("existencias y costo de lo vendido (ADR 0018)", () => {
  const stock = (session: string | null, productId: string, body: unknown) => send(session, "POST", `/api/v1/catalog/products/${productId}/stock`, body);
  const productOf = async (session: string, id: string) => ((await send(session, "GET", "/api/v1/catalog/products")).json().products as Array<Record<string, unknown>>).find((item) => item.id === id)!;
  const sell = async (productId: string, clientId: string) => send(comercial.session, "POST", "/api/v1/catalog/sales", saleBody(productId, clientId));
  const deliver = (loanId: string) => send(comercial.session, "POST", `/api/v1/loans/${loanId}/deliver`, { downPaymentMethod: "CASH" });
  const tracked = { name: "Refrigeradora de 14 pies", sku: "REF-14", priceCents: 1_800_000, costCents: 1_300_000, trackStock: true };

  it("sin existencias no se vende: la entrada de mercadería lo permite, y una venta pendiente aparta la unidad", async () => {
    const product = await newProduct(comercial.session, tracked);
    const cliente = await newClient(comercial.session);

    const blocked = await sell(product, cliente);
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json().error.message).toContain("no tiene existencias");

    const entry = await stock(comercial.session, product, { kind: "RECEIPT", units: 1, note: "Pedido del proveedor" });
    expect(entry.statusCode, entry.body).toBe(201);
    expect(entry.json().product).toMatchObject({ stockUnits: 1, availableUnits: 1, pendingDeliveries: 0 });

    const first = await sell(product, cliente);
    expect(first.statusCode, first.body).toBe(201);
    expect(await productOf(comercial.session, product)).toMatchObject({ stockUnits: 1, availableUnits: 0, pendingDeliveries: 1 });
    // La única unidad ya está apartada por la primera venta.
    expect((await sell(product, cliente)).statusCode).toBe(409);
  });

  it("entregar descuenta una unidad, deja el movimiento con el código del crédito y fija el costo de esa venta", async () => {
    const product = await newProduct(comercial.session, tracked);
    const cliente = await newClient(comercial.session);
    await stock(comercial.session, product, { kind: "RECEIPT", units: 2 });
    const loan = (await sell(product, cliente)).json().loan as { id: string; code: string };

    expect((await deliver(loan.id)).statusCode).toBe(200);

    expect(await productOf(comercial.session, product)).toMatchObject({ stockUnits: 1, availableUnits: 1, pendingDeliveries: 0 });
    const movements = (await send(comercial.session, "GET", `/api/v1/catalog/products/${product}/movements`)).json().movements as Array<Record<string, unknown>>;
    expect(movements.map((item) => [item.kind, item.units, item.loanCode])).toEqual([["SALE", -1, loan.code], ["RECEIPT", 2, null]]);

    // Cambiar el costo después no cambia el margen de lo ya entregado.
    await send(comercial.session, "PATCH", `/api/v1/catalog/products/${product}`, { costCents: 1_700_000 });
    const { report } = (await send(comercial.session, "GET", "/api/v1/catalog/report")).json();
    expect(report.lines).toHaveLength(1);
    expect(report.lines[0]).toMatchObject({ unitsSold: 1, revenueCents: 1_800_000, costCents: 1_300_000, marginCents: 500_000, marginBp: 2778, unitsWithoutCost: 0, stockUnits: 1, stockValueCents: 1_700_000 });
    expect(report.totals).toMatchObject({ unitsSold: 1, marginCents: 500_000, stockValueCents: 1_700_000 });
  });

  it("si la bodega se vació antes de entregar, no se entrega: el crédito sigue pendiente y no se asienta nada", async () => {
    const product = await newProduct(comercial.session, tracked);
    const cliente = await newClient(comercial.session);
    await stock(comercial.session, product, { kind: "RECEIPT", units: 1 });
    const loan = (await sell(product, cliente)).json().loan as { id: string };
    expect((await stock(comercial.session, product, { kind: "ADJUSTMENT", units: -1, note: "Se dañó en bodega" })).statusCode).toBe(201);

    const response = await deliver(loan.id);

    expect(response.statusCode).toBe(409);
    expect(response.json().error.message).toContain("No hay existencias");
    expect((await send(comercial.session, "GET", `/api/v1/loans/${loan.id}`)).json().loan.status).toBe("PENDING_SIGNATURE");
    expect((await report(comercial.session)).trialBalance?.accounts ?? []).not.toContainEqual(expect.objectContaining({ code: "4103" }));
  });

  it("entradas y ajustes: el ajuste exige motivo, no resta de más y solo aplica a artículos con existencias", async () => {
    const product = await newProduct(comercial.session, tracked);
    const sinControl = await newProduct(comercial.session, { name: "Colchón", priceCents: 500_000 });
    await stock(comercial.session, product, { kind: "RECEIPT", units: 3 });

    expect((await stock(comercial.session, product, { kind: "ADJUSTMENT", units: -1 })).statusCode).toBe(400);
    expect((await stock(comercial.session, product, { kind: "RECEIPT", units: -1 })).statusCode).toBe(400);
    expect((await stock(comercial.session, product, { kind: "RECEIPT", units: 0 })).statusCode).toBe(400);
    const tooMuch = await stock(comercial.session, product, { kind: "ADJUSTMENT", units: -4, note: "Conteo físico" });
    expect(tooMuch.statusCode).toBe(409);
    expect((await productOf(comercial.session, product)).stockUnits).toBe(3);
    expect((await stock(comercial.session, sinControl, { kind: "RECEIPT", units: 1 })).statusCode).toBe(409);

    expect((await stock(comercial.session, product, { kind: "ADJUSTMENT", units: -1, note: "Conteo físico" })).json().product.stockUnits).toBe(2);
    const audit = await system.harness.repositories.audit.recordsOf(comercial.organizationId);
    expect(audit.filter((record) => record.action === "STOCK_MOVED").map((record) => record.details)).toEqual([
      expect.objectContaining({ kind: "RECEIPT", units: 3, left: 3 }),
      expect.objectContaining({ kind: "ADJUSTMENT", units: -1, left: 2, note: "Conteo físico" }),
    ]);
  });

  it("un artículo sin control de existencias se vende sin límite y su venta sin costo se informa aparte del margen", async () => {
    const product = await newProduct(comercial.session, { name: "Colchón", priceCents: 500_000 });
    const cliente = await newClient(comercial.session);
    const loan = (await sell(product, cliente)).json().loan as { id: string };
    expect((await sell(product, cliente)).statusCode).toBe(201);

    expect((await deliver(loan.id)).statusCode).toBe(200);

    expect(await productOf(comercial.session, product)).toMatchObject({ trackStock: false, availableUnits: null, stockUnits: 0 });
    const { report } = (await send(comercial.session, "GET", "/api/v1/catalog/report")).json();
    expect(report.lines[0]).toMatchObject({ unitsSold: 1, revenueCents: 500_000, costCents: 0, unitsWithoutCost: 1, marginCents: 0, marginBp: null });
    expect(report.totals.unitsWithoutCost).toBe(1);
  });

  it("el costo no puede ser negativo y se puede quitar (null)", async () => {
    expect((await send(comercial.session, "POST", "/api/v1/catalog/products", { ...tracked, costCents: -1 })).statusCode).toBe(400);
    const product = await newProduct(comercial.session, tracked);
    const cleared = await send(comercial.session, "PATCH", `/api/v1/catalog/products/${product}`, { costCents: null });
    expect(cleared.json().product.costCents).toBeNull();
  });

  it("un artículo, sus movimientos y el reporte son de un solo negocio; sin sesión o sin el módulo, no hay acceso", async () => {
    const otro = await createBusiness("Muebles Paz", "paz@muebles.test", "COMMERCE");
    const ajeno = await newProduct(otro.session, tracked);

    expect((await stock(comercial.session, ajeno, { kind: "RECEIPT", units: 1 })).statusCode).toBe(404);
    expect((await send(comercial.session, "GET", `/api/v1/catalog/products/${ajeno}/movements`)).statusCode).toBe(404);
    expect((await send(comercial.session, "GET", "/api/v1/catalog/report")).json().report.lines).toEqual([]);
    expect((await stock(null, ajeno, { kind: "RECEIPT", units: 1 })).statusCode).toBe(401);
    expect((await send(null, "GET", "/api/v1/catalog/report")).statusCode).toBe(401);

    await send(admin, "PUT", `/api/v1/platform/organizations/${comercial.organizationId}/modules`, { enabled: ["TEAM", "ACCOUNTING", "PRESCREENING", "MARKETPLACE", "BRANDING", "API"] });
    expect((await send(comercial.session, "GET", "/api/v1/catalog/report")).statusCode).toBe(403);
    expect((await stock(comercial.session, ajeno, { kind: "RECEIPT", units: 1 })).statusCode).toBe(403);
  });
});
