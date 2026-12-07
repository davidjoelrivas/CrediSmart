import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMemoryServices } from "../testing/memory-services";
import { buildApp } from "./app";
import { SESSION_COOKIE } from "./security";

const PLATFORM_ORG = "01900000-0000-7000-8000-0000000000a1";
const PASSWORD = "una-clave-larga-123";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64").toString("base64");

let system: ReturnType<typeof createMemoryServices>;
let app: FastifyInstance;
let admin: string;
let lender: { organizationId: string; session: string; invoiceId: string };

const send = (session: string | null, method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: unknown): Promise<LightMyRequestResponse> =>
  app.inject({ method, url, payload: payload as object, cookies: session ? { [SESSION_COOKIE]: session } : undefined });

async function sessionOf(login: string, password: string): Promise<string> {
  const response = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { login, password } });
  expect(response.statusCode, response.body).toBe(200);
  return response.cookies.find((cookie) => cookie.name === SESSION_COOKIE)!.value;
}

async function createLender(name: string, email: string) {
  const created = await app.inject({ method: "POST", url: "/api/v1/public/lender-applications", payload: { businessName: name, ownerName: "Dueño Prueba", email, phone: "99000000", department: "Copán", acceptTerms: true } });
  const verified = (await send(admin, "POST", `/api/v1/platform/applications/${created.json().id}/verify`)).json().lender as { organizationId: string; temporaryPassword: string };
  await send(admin, "POST", `/api/v1/platform/organizations/${verified.organizationId}/plan`, { plan: "BASICO" });
  return { organizationId: verified.organizationId, session: await sessionOf(email, verified.temporaryPassword) };
}

const notice = (overrides: object = {}) => ({ paidOn: "2026-12-05", method: "TRANSFER", reference: "TRX-889900", ...overrides });
const noticeUrl = () => `/api/v1/billing/invoices/${lender.invoiceId}/notice`;

beforeEach(async () => {
  system = createMemoryServices({ today: "2026-12-05" });
  app = await buildApp(system.services, { loginRateLimitPerMinute: 1000, globalRateLimitPerMinute: 10_000 });
  await system.services.createUser.execute({ organizationId: PLATFORM_ORG, role: "PLATFORM_ADMIN", fullName: "Admin", email: "admin@plataforma.test", password: PASSWORD });
  admin = await sessionOf("admin@plataforma.test", PASSWORD);
  const created = await createLender("Créditos Uno", "uno@ejemplo.com");
  await send(admin, "PUT", "/api/v1/platform/billing/prices", { PRUEBA: null, BASICO: 50_000, PROFESIONAL: null, EMPRESARIAL: null });
  await send(admin, "POST", "/api/v1/platform/billing/generate", { period: "2026-12" });
  const invoices = (await send(created.session, "GET", "/api/v1/billing")).json().subscription.invoices as Array<{ id: string }>;
  lender = { ...created, invoiceId: invoices[0]!.id };
});

afterEach(async () => {
  await app.close();
});

describe("a dónde pagar", () => {
  it("el administrador registra las cuentas de CrediSmart y el prestamista las ve (solo las activas)", async () => {
    expect((await send(lender.session, "GET", "/api/v1/billing/payment-accounts")).json().accounts).toEqual([]);

    const created = await send(admin, "POST", "/api/v1/platform/payment-accounts", { bankName: "Banco Atlántida", holderName: "CrediSmart S. de R. L.", accountNumber: "1234-5678", accountType: "CHECKING" });
    expect(created.statusCode, created.body).toBe(201);
    await send(admin, "POST", "/api/v1/platform/payment-accounts", { bankName: "BAC", holderName: "CrediSmart S. de R. L.", accountNumber: "9999", accountType: "SAVINGS" });
    expect((await send(admin, "DELETE", `/api/v1/platform/payment-accounts/${created.json().account.id}`)).statusCode).toBe(204);

    expect((await send(lender.session, "GET", "/api/v1/billing/payment-accounts")).json().accounts.map((account: { bankName: string }) => account.bankName)).toEqual(["BAC"]);
    expect((await send(admin, "GET", "/api/v1/platform/payment-accounts")).json().accounts).toHaveLength(2);
    // Un prestamista no administra las cuentas de la plataforma, y sus propias cuentas no se mezclan con ellas.
    expect((await send(lender.session, "POST", "/api/v1/platform/payment-accounts", { bankName: "X", holderName: "Y", accountNumber: "1", accountType: "SAVINGS" })).statusCode).toBe(403);
    expect((await send(lender.session, "GET", "/api/v1/payment-accounts")).json().accounts).toEqual([]);
  });
});

describe("avisar el pago", () => {
  it("el prestamista avisa con su comprobante, la plataforma recibe el aviso y ve el archivo", async () => {
    const reported = await send(lender.session, "POST", noticeUrl(), notice({ note: "Desde la cuenta de la empresa", voucher: { filename: "comprobante.png", dataBase64: PNG } }));
    expect(reported.statusCode, reported.body).toBe(201);
    expect(reported.json().notice).toMatchObject({ organizationName: "Créditos Uno", period: "2026-12", amountCents: 50_000, method: "TRANSFER", reference: "TRX-889900", status: "PENDING", hasVoucher: true });

    const queue = (await send(admin, "GET", "/api/v1/platform/billing/notices?status=PENDING")).json();
    expect(queue.page.total).toBe(1);
    expect(queue.notices[0].id).toBe(reported.json().notice.id);
    const bell = (await send(admin, "GET", "/api/v1/notifications")).json().notifications;
    expect(bell[0]).toMatchObject({ kind: "SUBSCRIPTION_PAYMENT_REPORTED", link: "/plataforma" });
    expect(bell[0].title).toContain("Créditos Uno");

    const voucher = await send(admin, "GET", `/api/v1/platform/billing/notices/${reported.json().notice.id}/voucher`);
    expect(voucher.statusCode).toBe(200);
    expect(voucher.headers["content-type"]).toBe("image/png");
    expect((await send(lender.session, "GET", `/api/v1/platform/billing/notices/${reported.json().notice.id}/voucher`)).statusCode).toBe(403);
    expect((await send(lender.session, "GET", "/api/v1/billing/notices")).json().notices).toHaveLength(1);
  });

  it("sin comprobante también se puede, pero no con una fecha futura, anterior a la factura ni con un archivo que no sea foto o PDF", async () => {
    expect((await send(lender.session, "POST", noticeUrl(), notice({ paidOn: "2026-12-06" }))).statusCode).toBe(422);
    expect((await send(lender.session, "POST", noticeUrl(), notice({ paidOn: "2026-12-01" }))).statusCode).toBe(422);
    expect((await send(lender.session, "POST", noticeUrl(), notice({ voucher: { filename: "virus.exe", dataBase64: Buffer.from("MZ-no-es-una-foto").toString("base64") } }))).statusCode).toBe(422);
    expect((await send(lender.session, "POST", noticeUrl(), notice({ reference: "x" }))).statusCode).toBe(400);
    const ok = await send(lender.session, "POST", noticeUrl(), notice());
    expect(ok.statusCode, ok.body).toBe(201);
    expect(ok.json().notice.hasVoucher).toBe(false);
    expect((await send(admin, "GET", `/api/v1/platform/billing/notices/${ok.json().notice.id}/voucher`)).statusCode).toBe(404);
  });

  it("no se amontonan avisos de una misma factura, y la factura de otro prestamista «no existe»", async () => {
    expect((await send(lender.session, "POST", noticeUrl(), notice())).statusCode).toBe(201);
    expect((await send(lender.session, "POST", noticeUrl(), notice({ reference: "OTRA-111" }))).statusCode).toBe(409);

    const other = await createLender("Créditos Dos", "dos@ejemplo.com");
    expect((await send(other.session, "POST", noticeUrl(), notice())).statusCode).toBe(404);
    expect((await send(other.session, "GET", "/api/v1/billing/notices")).json().notices).toEqual([]);
  });

  it("solo el dueño del prestamista avisa; un cobrador o la plataforma, no", async () => {
    const collector = await system.services.createUser.execute({ organizationId: lender.organizationId, role: "COLLECTOR", fullName: "Cobrador", email: "cobrador@uno.test", password: PASSWORD });
    expect(collector.id).toBeTruthy();
    const collectorSession = await sessionOf("cobrador@uno.test", PASSWORD);
    expect((await send(collectorSession, "POST", noticeUrl(), notice())).statusCode).toBe(403);
    expect((await send(admin, "POST", noticeUrl(), notice())).statusCode).toBe(403);
    expect((await send(null, "POST", noticeUrl(), notice())).statusCode).toBe(401);
  });
});

describe("revisar el aviso", () => {
  it("al confirmarlo la factura queda pagada con la referencia, el dueño lo sabe y no se confirma dos veces", async () => {
    const id = (await send(lender.session, "POST", noticeUrl(), notice())).json().notice.id as string;

    const confirmed = await send(admin, "POST", `/api/v1/platform/billing/notices/${id}/confirm`);
    expect(confirmed.statusCode, confirmed.body).toBe(200);
    expect(confirmed.json().notice).toMatchObject({ status: "CONFIRMED", decidedOn: "2026-12-05" });

    const mine = (await send(lender.session, "GET", "/api/v1/billing")).json().subscription;
    expect(mine.dueCents).toBe(0);
    expect(mine.invoices[0]).toMatchObject({ status: "PAID", paidOn: "2026-12-05", paymentMethod: "TRANSFER", paymentReference: "TRX-889900" });
    expect((await send(lender.session, "GET", "/api/v1/notifications")).json().notifications[0]).toMatchObject({ kind: "SUBSCRIPTION_PAYMENT_DECIDED", title: "Tu pago fue confirmado" });
    expect((await send(admin, "POST", `/api/v1/platform/billing/notices/${id}/confirm`)).statusCode).toBe(409);
    expect((await send(admin, "POST", `/api/v1/platform/billing/notices/${id}/reject`, { note: "Ya no aplica" })).statusCode).toBe(409);
    const audit = await system.harness.repositories.audit.recordsOf(PLATFORM_ORG);
    expect(audit.map((entry) => entry.action)).toEqual(expect.arrayContaining(["SUBSCRIPTION_PAYMENT_CONFIRMED", "SUBSCRIPTION_INVOICE_PAID"]));
  });

  it("al rechazarlo (con motivo) la factura sigue pendiente, el dueño lee el motivo y puede avisar de nuevo", async () => {
    const id = (await send(lender.session, "POST", noticeUrl(), notice())).json().notice.id as string;

    expect((await send(admin, "POST", `/api/v1/platform/billing/notices/${id}/reject`, { note: "x" })).statusCode).toBe(400);
    const rejected = await send(admin, "POST", `/api/v1/platform/billing/notices/${id}/reject`, { note: "No aparece en el banco" });
    expect(rejected.json().notice).toMatchObject({ status: "REJECTED", decisionNote: "No aparece en el banco" });

    expect((await send(lender.session, "GET", "/api/v1/billing")).json().subscription.invoices[0].status).toBe("PENDING");
    const bell = (await send(lender.session, "GET", "/api/v1/notifications")).json().notifications[0];
    expect(bell).toMatchObject({ kind: "SUBSCRIPTION_PAYMENT_DECIDED", title: "No pudimos confirmar tu pago" });
    expect(bell.body).toContain("No aparece en el banco");
    // Con el aviso resuelto, se puede avisar otra vez.
    expect((await send(lender.session, "POST", noticeUrl(), notice({ reference: "TRX-CORREGIDA" }))).statusCode).toBe(201);
    expect((await send(admin, "GET", "/api/v1/platform/billing/notices?status=PENDING")).json().page.total).toBe(1);
    expect((await send(admin, "GET", "/api/v1/platform/billing/notices")).json().page.total).toBe(2);
  });

  it("si la factura se anuló antes, confirmar no la paga y el aviso sigue pendiente; solo la plataforma revisa", async () => {
    const id = (await send(lender.session, "POST", noticeUrl(), notice())).json().notice.id as string;
    await send(admin, "POST", `/api/v1/platform/billing/invoices/${lender.invoiceId}/void`, { reason: "Se emitió por error" });

    expect((await send(admin, "POST", `/api/v1/platform/billing/notices/${id}/confirm`)).statusCode).toBe(409);
    expect((await send(admin, "GET", "/api/v1/platform/billing/notices?status=PENDING")).json().page.total).toBe(1);
    expect((await send(lender.session, "POST", `/api/v1/platform/billing/notices/${id}/confirm`)).statusCode).toBe(403);
    expect((await send(lender.session, "GET", "/api/v1/platform/billing/notices")).statusCode).toBe(403);
    expect((await send(admin, "POST", "/api/v1/platform/billing/notices/01900000-0000-7000-8000-0000000000ff/confirm")).statusCode).toBe(404);
  });
});
