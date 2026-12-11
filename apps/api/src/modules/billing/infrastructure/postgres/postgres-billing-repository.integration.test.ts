import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPool } from "../../../../shared/infrastructure/postgres/connection";
import { runStatement, selectRows } from "../../../../shared/infrastructure/postgres/sql";
import { newUuidV7 } from "../../../../shared/infrastructure/postgres/uuid";
import { seedOrganization, testDatabaseConfig } from "../../../../testing/postgres/test-database";
import type { SubscriptionInvoice } from "../../domain/invoice";
import { PostgresBillingRepository } from "./postgres-billing-repository";

let pool: Pool;
let repository: PostgresBillingRepository;
let adminId: string;

beforeAll(async () => {
  pool = createPool(testDatabaseConfig());
  repository = new PostgresBillingRepository(pool);
  const [platform] = await selectRows(pool, "SELECT id FROM organizations WHERE kind = 'PLATFORM'");
  adminId = newUuidV7();
  await runStatement(pool, "INSERT INTO users (id, organization_id, role, full_name, email, password_hash) VALUES ($1, $2, 'PLATFORM_ADMIN', 'Admin', $3, 'x')", [adminId, String(platform!.id), `${adminId}@prueba.test`]);
});

afterAll(async () => {
  await pool.end();
});

async function lender(plan: string | null = "BASICO") {
  const { organizationId } = await seedOrganization(pool);
  await runStatement(pool, "UPDATE organizations SET plan = $2, verification_status = 'VERIFIED' WHERE id = $1", [organizationId, plan]);
  return organizationId;
}

const invoiceOf = (organizationId: string, overrides: Partial<SubscriptionInvoice> = {}): SubscriptionInvoice => ({
  id: newUuidV7(),
  organizationId,
  period: "2026-12",
  plan: "BASICO",
  billingModel: "PLAN",
  lines: null,
  amountCents: 50_000,
  status: "PENDING",
  issuedOn: "2026-12-05",
  dueOn: "2026-12-15",
  paidOn: null,
  paymentMethod: null,
  paymentReference: null,
  voidReason: null,
  ...overrides,
});

describe("facturación de la suscripción (migración 0025)", () => {
  it("guarda y quita el precio de un plan", async () => {
    await repository.setPrice("PROFESIONAL", 150_000, adminId);
    expect((await repository.prices()).get("PROFESIONAL")).toBe(150_000);
    await repository.setPrice("PROFESIONAL", 175_000, adminId);
    expect((await repository.prices()).get("PROFESIONAL")).toBe(175_000);
    await repository.setPrice("PROFESIONAL", null, adminId);
    expect((await repository.prices()).has("PROFESIONAL")).toBe(false);
  });

  it("una sola factura por prestamista y por mes", async () => {
    const organizationId = await lender();

    expect(await repository.saveIfAbsent(invoiceOf(organizationId))).toBe(true);
    expect(await repository.saveIfAbsent(invoiceOf(organizationId))).toBe(false);
    expect(await repository.saveIfAbsent(invoiceOf(organizationId, { period: "2026-11" }))).toBe(true);
  });

  it("se paga o se anula una sola vez, y la base exige método al pagar y motivo al anular", async () => {
    const organizationId = await lender();
    const invoice = invoiceOf(organizationId);
    await repository.saveIfAbsent(invoice);

    expect(await repository.markPaid(invoice.id, { paidOn: "2026-12-06", method: "TRANSFER", reference: "BAC 1", recordedBy: adminId })).toBe(true);
    expect(await repository.markPaid(invoice.id, { paidOn: "2026-12-06", method: "CASH", reference: null, recordedBy: adminId })).toBe(false);
    expect(await repository.markVoid(invoice.id, "Tarde", adminId)).toBe(false);
    expect(await repository.findInvoice(invoice.id)).toMatchObject({ status: "PAID", paymentMethod: "TRANSFER", paymentReference: "BAC 1", paidOn: "2026-12-06" });
    await expect(runStatement(pool, "UPDATE subscription_invoices SET status = 'VOID' WHERE id = $1", [invoice.id])).rejects.toThrow();
    await expect(runStatement(pool, "UPDATE subscription_invoices SET period = '2026-13' WHERE id = $1", [invoice.id])).rejects.toThrow();
  });

  it("lista por estado (incluidas las vencidas), pagina y resume", async () => {
    const organizationId = await lender();
    const late = invoiceOf(organizationId, { period: "2026-10", issuedOn: "2026-10-01", dueOn: "2026-10-11" });
    const current = invoiceOf(organizationId, { period: "2026-12" });
    await repository.saveIfAbsent(late);
    await repository.saveIfAbsent(current);

    const overdue = await repository.listInvoices({ organizationId, status: "OVERDUE" }, "2026-12-05", 25, 0);
    const all = await repository.listInvoices({ organizationId }, "2026-12-05", 1, 0);
    const summary = await repository.summary("2026-12-05");

    expect(overdue.invoices.map((invoice) => invoice.id)).toEqual([late.id]);
    expect(all.total).toBe(2);
    expect(all.invoices[0]!.id).toBe(current.id);
    expect(summary.overdueCount).toBeGreaterThanOrEqual(1);
    expect(summary.pendingCents).toBeGreaterThanOrEqual(100_000);
  });

  it("solo factura a prestamistas verificados, con sus dueños para el aviso", async () => {
    const verified = await lender("BASICO");
    const suspended = await lender("BASICO");
    await runStatement(pool, "UPDATE organizations SET verification_status = 'SUSPENDED' WHERE id = $1", [suspended]);
    const ownerId = newUuidV7();
    await runStatement(pool, "INSERT INTO users (id, organization_id, role, full_name, email, password_hash) VALUES ($1, $2, 'OWNER', 'Dueño', $3, 'x')", [ownerId, verified, `${ownerId}@prueba.test`]);

    const lenders = await repository.billableLenders();

    expect(lenders.find((item) => item.organizationId === verified)).toMatchObject({ plan: "BASICO", ownerUserIds: [ownerId] });
    expect(lenders.some((item) => item.organizationId === suspended)).toBe(false);
  });
});

describe("cobro por módulos (migración 0038)", () => {
  it("un negocio nace cobrándose por plan, y la lista de facturables trae su modelo y sus módulos encendidos", async () => {
    const organizationId = await lender("BASICO");
    expect(await repository.billingOf(organizationId)).toEqual({ billingModel: "PLAN", enabledModules: ["TEAM", "ACCOUNTING", "PRESCREENING", "MARKETPLACE", "CATALOG", "PAYROLL", "BRANDING", "API"] });

    await runStatement(pool, "UPDATE organizations SET billing_model = 'MODULES', disabled_modules = '{CATALOG,PAYROLL,API}' WHERE id = $1", [organizationId]);

    expect(await repository.billingOf(organizationId)).toEqual({ billingModel: "MODULES", enabledModules: ["TEAM", "ACCOUNTING", "PRESCREENING", "MARKETPLACE", "BRANDING"] });
    expect((await repository.billableLenders()).find((item) => item.organizationId === organizationId)).toMatchObject({ billingModel: "MODULES", enabledModules: ["TEAM", "ACCOUNTING", "PRESCREENING", "MARKETPLACE", "BRANDING"] });
    expect(await repository.billingOf(newUuidV7())).toBeNull();
  });

  it("guarda el detalle de una factura por módulos y lo devuelve igual; una por plan no lleva detalle", async () => {
    const organizationId = await lender("BASICO");
    const lines = [{ key: "CORE", cents: 1500 }, { key: "TEAM", cents: 1000 }];
    const invoice = invoiceOf(organizationId, { period: "2026-11", billingModel: "MODULES", lines, amountCents: 2500 });

    expect(await repository.saveIfAbsent(invoice)).toBe(true);

    expect(await repository.findInvoice(invoice.id)).toMatchObject({ billingModel: "MODULES", lines, amountCents: 2500 });
    const byPlan = invoiceOf(organizationId, { period: "2026-10" });
    await repository.saveIfAbsent(byPlan);
    expect(await repository.findInvoice(byPlan.id)).toMatchObject({ billingModel: "PLAN", lines: null });
  });

  it("la base rechaza una factura por módulos sin detalle, una por plan con detalle y un modelo desconocido", async () => {
    const organizationId = await lender("BASICO");

    await expect(repository.saveIfAbsent(invoiceOf(organizationId, { period: "2026-09", billingModel: "MODULES", lines: null }))).rejects.toThrow(/ck_subscription_invoices_lines/);
    await expect(repository.saveIfAbsent(invoiceOf(organizationId, { period: "2026-08", billingModel: "PLAN", lines: [{ key: "CORE", cents: 1 }] }))).rejects.toThrow(/ck_subscription_invoices_lines/);
    await expect(runStatement(pool, "UPDATE organizations SET billing_model = 'OTRO' WHERE id = $1", [organizationId])).rejects.toThrow(/ck_organizations_billing_model/);
  });

  it("lee los precios del núcleo y de los módulos", async () => {
    await runStatement(pool, "INSERT INTO module_prices (module, monthly_price) VALUES ('CORE', 1500), ('TEAM', 1000) ON CONFLICT (module) DO UPDATE SET monthly_price = EXCLUDED.monthly_price");
    expect(await repository.modulePrices()).toMatchObject({ CORE: 1500, TEAM: 1000 });
  });
});
