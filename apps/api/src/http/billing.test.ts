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

const send = (session: string | null, method: "GET" | "POST" | "PUT", url: string, payload?: unknown): Promise<LightMyRequestResponse> =>
  app.inject({ method, url, payload: payload as object, cookies: session ? { [SESSION_COOKIE]: session } : undefined });

async function sessionOf(login: string, password: string): Promise<string> {
  const response = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { login, password } });
  expect(response.statusCode, response.body).toBe(200);
  return response.cookies.find((cookie) => cookie.name === SESSION_COOKIE)!.value;
}

async function createLender(name: string, email: string, plan: string | null) {
  const created = await app.inject({ method: "POST", url: "/api/v1/public/lender-applications", payload: { businessName: name, ownerName: "Dueño Prueba", email, phone: "99000000", department: "Copán", acceptTerms: true } });
  const lender = (await send(admin, "POST", `/api/v1/platform/applications/${created.json().id}/verify`)).json().lender as { organizationId: string; temporaryPassword: string };
  await send(admin, "POST", `/api/v1/platform/organizations/${lender.organizationId}/plan`, { plan });
  return { organizationId: lender.organizationId, session: await sessionOf(email, lender.temporaryPassword) };
}

const prices = { PRUEBA: null, BASICO: 50_000, PROFESIONAL: 150_000, EMPRESARIAL: null };

beforeEach(async () => {
  system = createMemoryServices({ today: "2026-12-05" });
  app = await buildApp(system.services, { loginRateLimitPerMinute: 1000, globalRateLimitPerMinute: 10_000 });
  await system.services.createUser.execute({ organizationId: PLATFORM_ORG, role: "PLATFORM_ADMIN", fullName: "Admin", email: "admin@plataforma.test", password: PASSWORD });
  admin = await sessionOf("admin@plataforma.test", PASSWORD);
});

afterEach(async () => {
  await app.close();
});

describe("precios de los planes", () => {
  it("el administrador fija los precios; la página pública los muestra y lo que no tiene precio queda por confirmar", async () => {
    expect((await send(null, "GET", "/api/v1/public/plan-prices")).json().prices).toEqual({ PRUEBA: null, BASICO: null, PROFESIONAL: null, EMPRESARIAL: null });

    const saved = await send(admin, "PUT", "/api/v1/platform/billing/prices", prices);

    expect(saved.statusCode, saved.body).toBe(200);
    expect((await send(null, "GET", "/api/v1/public/plan-prices")).json().prices).toEqual(prices);
    expect((await send(admin, "PUT", "/api/v1/platform/billing/prices", { ...prices, BASICO: -1 })).statusCode).toBe(400);
    const audit = await system.harness.repositories.audit.recordsOf(PLATFORM_ORG);
    expect(audit.find((entry) => entry.action === "PLAN_PRICES_CHANGED")).toMatchObject({ details: { BASICO: 50_000, PRUEBA: null } });
  });
});

describe("emitir facturas", () => {
  it("factura a los prestamistas con plan de precio mayor que cero, avisa al dueño y no duplica el mes", async () => {
    const basico = await createLender("Créditos Uno", "uno@ejemplo.com", "BASICO");
    await createLender("Piloto Sin Plan", "piloto@ejemplo.com", null);
    await createLender("Créditos Prueba", "prueba@ejemplo.com", "PRUEBA");
    await send(admin, "PUT", "/api/v1/platform/billing/prices", prices);

    const first = await send(admin, "POST", "/api/v1/platform/billing/generate", { period: "2026-12" });
    const second = await send(admin, "POST", "/api/v1/platform/billing/generate", { period: "2026-12" });

    expect(first.json().result).toEqual({ period: "2026-12", created: 1, alreadyBilled: 0, notBillable: 2 });
    expect(second.json().result).toEqual({ period: "2026-12", created: 0, alreadyBilled: 1, notBillable: 2 });
    const bell = (await send(basico.session, "GET", "/api/v1/notifications")).json();
    expect(bell.notifications[0]).toMatchObject({ kind: "INVOICE_ISSUED", title: "Factura de diciembre de 2026: US$ 500.00", link: "/configuracion" });
    const mine = (await send(basico.session, "GET", "/api/v1/billing")).json().subscription;
    expect(mine).toMatchObject({ plan: "BASICO", planName: "Básico", monthlyPriceCents: 50_000, dueCents: 50_000, overdueCount: 0 });
    expect(mine.invoices[0]).toMatchObject({ period: "2026-12", amountCents: 50_000, status: "PENDING", issuedOn: "2026-12-05", dueOn: "2026-12-15", overdue: false });
  });

  it("no emite facturas de un mes que todavía no empieza", async () => {
    const response = await send(admin, "POST", "/api/v1/platform/billing/generate", { period: "2027-01" });

    expect(response.statusCode).toBe(422);
    expect((await send(admin, "POST", "/api/v1/platform/billing/generate", { period: "2026-13" })).statusCode).toBe(400);
  });
});

describe("cobrar, anular y vencidas", () => {
  async function withInvoice() {
    const lender = await createLender("Créditos Uno", "uno@ejemplo.com", "BASICO");
    await send(admin, "PUT", "/api/v1/platform/billing/prices", prices);
    await send(admin, "POST", "/api/v1/platform/billing/generate", { period: "2026-12" });
    const invoice = (await send(admin, "GET", "/api/v1/platform/billing/invoices")).json().invoices[0];
    return { lender, invoice };
  }

  it("registra el pago con método y referencia; no acepta fechas futuras ni pagar dos veces; queda en la bitácora", async () => {
    const { lender, invoice } = await withInvoice();

    expect((await send(admin, "POST", `/api/v1/platform/billing/invoices/${invoice.id}/pay`, { paidOn: "2026-12-06", method: "TRANSFER" })).statusCode).toBe(422);
    const paid = await send(admin, "POST", `/api/v1/platform/billing/invoices/${invoice.id}/pay`, { paidOn: "2026-12-05", method: "TRANSFER", reference: "BAC 123456" });

    expect(paid.statusCode, paid.body).toBe(200);
    expect(paid.json().invoice).toMatchObject({ status: "PAID", paidOn: "2026-12-05", paymentMethod: "TRANSFER", paymentReference: "BAC 123456" });
    expect((await send(admin, "POST", `/api/v1/platform/billing/invoices/${invoice.id}/pay`, { paidOn: "2026-12-05", method: "CASH" })).statusCode).toBe(409);
    expect((await send(lender.session, "GET", "/api/v1/billing")).json().subscription.dueCents).toBe(0);
    expect((await send(admin, "GET", "/api/v1/platform/billing/summary")).json().summary).toMatchObject({ pendingCents: 0, paidThisMonthCents: 50_000 });
    const audit = await system.harness.repositories.audit.recordsOf(PLATFORM_ORG);
    expect(audit.some((entry) => entry.action === "SUBSCRIPTION_INVOICE_PAID" && entry.entityId === invoice.id)).toBe(true);
  });

  it("anula una factura pendiente con motivo; una anulada ya no se cobra", async () => {
    const { invoice } = await withInvoice();

    expect((await send(admin, "POST", `/api/v1/platform/billing/invoices/${invoice.id}/void`, { reason: "x" })).statusCode).toBe(400);
    const voided = await send(admin, "POST", `/api/v1/platform/billing/invoices/${invoice.id}/void`, { reason: "Se le regaló el primer mes del piloto" });

    expect(voided.json().invoice).toMatchObject({ status: "VOID", voidReason: "Se le regaló el primer mes del piloto" });
    expect((await send(admin, "POST", `/api/v1/platform/billing/invoices/${invoice.id}/pay`, { paidOn: "2026-12-05", method: "CASH" })).statusCode).toBe(409);
  });

  it("al pasar la fecha, la factura sale como vencida para el administrador y para el prestamista", async () => {
    const { lender } = await withInvoice();
    system.harness.clock.date = "2026-12-20";

    const overdue = (await send(admin, "GET", "/api/v1/platform/billing/invoices?status=OVERDUE")).json();

    expect(overdue.page.total).toBe(1);
    expect(overdue.invoices[0].overdue).toBe(true);
    expect((await send(admin, "GET", "/api/v1/platform/billing/summary")).json().summary).toMatchObject({ overdueCount: 1, overdueCents: 50_000 });
    expect((await send(lender.session, "GET", "/api/v1/billing")).json().subscription.overdueCount).toBe(1);
  });

  it("solo la plataforma administra la facturación; el prestamista solo ve la suya", async () => {
    const { lender, invoice } = await withInvoice();

    for (const [method, url] of [["GET", "/api/v1/platform/billing/invoices"], ["GET", "/api/v1/platform/billing/summary"], ["POST", `/api/v1/platform/billing/invoices/${invoice.id}/pay`]] as const) {
      expect((await send(lender.session, method, url, { paidOn: "2026-12-05", method: "CASH" })).statusCode, url).toBe(403);
    }
    expect((await send(null, "GET", "/api/v1/billing")).statusCode).toBe(401);
  });
});
