import { Money } from "@app/domain";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMemoryServices } from "../testing/memory-services";
import { buildApp } from "./app";
import { SESSION_COOKIE } from "./security";

/** Solicitud detallada del mercado (B5): dinero o artículo, situación por rangos, a quién llega y la calculadora pública. */

const PLATFORM_ORG = "01900000-0000-7000-8000-0000000000a1";
const PASSWORD = "una-clave-larga-123";

let system: ReturnType<typeof createMemoryServices>;
let app: FastifyInstance;
let admin: string;

interface Business {
  organizationId: string;
  session: string;
}
let prestamista: Business;
let comercial: Business;
let empresa: Business;

const send = (session: string | null, method: "GET" | "POST" | "PUT", url: string, payload?: unknown): Promise<LightMyRequestResponse> =>
  app.inject({ method, url, payload: payload as object, cookies: session ? { [SESSION_COOKIE]: session } : undefined });

async function sessionOf(login: string, password: string, organization?: string): Promise<string> {
  const response = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { login, password, organization } });
  expect(response.statusCode, response.body).toBe(200);
  return response.cookies.find((cookie) => cookie.name === SESSION_COOKIE)!.value;
}

async function createBusiness(name: string, email: string, businessType: "LENDER" | "COMMERCE" | "EMPLOYER"): Promise<Business> {
  const created = await app.inject({
    method: "POST",
    url: "/api/v1/public/lender-applications",
    payload: { businessName: name, businessType, ownerName: "Dueño", email, phone: "99000000", department: "Copán", acceptTerms: true },
  });
  expect(created.statusCode, created.body).toBe(201);
  const verified = await send(admin, "POST", `/api/v1/platform/applications/${created.json().id}/verify`);
  const lender = verified.json().lender as { organizationId: string; temporaryPassword: string };
  const session = await sessionOf(email, lender.temporaryPassword);
  const me = (await send(session, "GET", "/api/v1/auth/me")).json().user;
  await system.services.recordCapitalMovement.execute({ organizationId: lender.organizationId, actorId: me.id }, { type: "CONTRIBUTION", amount: Money.fromLempiras("200000"), method: "CASH" });
  return { organizationId: lender.organizationId, session };
}

let phones = 0;
async function applicant() {
  const phone = `9988${String(7000 + phones++).padStart(4, "0")}`;
  const response = await app.inject({ method: "POST", url: "/api/v1/public/applicants", payload: { fullName: "Ana Paz", phone, password: PASSWORD, acceptTerms: true } });
  expect(response.statusCode, response.body).toBe(201);
  return sessionOf(phone, PASSWORD, "plataforma");
}

const profile = {
  purposeCategory: "HOME",
  employment: "EMPLOYEE",
  tenure: "OVER_3Y",
  incomeRange: "15K_30K",
  hasOtherDebts: true,
  otherDebtsMonthlyCents: 120_000,
  dependents: 2,
  canProvideGuarantor: true,
};
const money = { kind: "MONEY", amountCents: 1_500_000, installments: 6, paymentFrequency: "BIWEEKLY", purpose: "Techo nuevo", department: "Copán", consent: true, profile };
const item = { ...money, kind: "ITEM", itemDescription: "Refrigeradora de 14 pies", amountCents: 1_800_000, installments: 12, paymentFrequency: "MONTHLY", purpose: "Para la casa" };
const offer = { rateBp: 300, ratePeriod: "MONTHLY", interestMethod: "FLAT", installments: 6, paymentFrequency: "BIWEEKLY" };

async function publish(session: string, body: object) {
  const response = await send(session, "POST", "/api/v1/marketplace/requests", body);
  expect(response.statusCode, response.body).toBe(201);
  return response.json() as { id: string; notifiedBusinesses: number };
}

beforeEach(async () => {
  system = createMemoryServices({ today: "2026-12-10", requireFunds: true });
  app = await buildApp(system.services, { loginRateLimitPerMinute: 1000, globalRateLimitPerMinute: 10_000 });
  await system.services.createUser.execute({ organizationId: PLATFORM_ORG, role: "PLATFORM_ADMIN", fullName: "Admin", email: "admin@plataforma.test", password: PASSWORD });
  admin = await sessionOf("admin@plataforma.test", PASSWORD);
  prestamista = await createBusiness("Juan Créditos", "juan@ejemplo.com", "LENDER");
  comercial = await createBusiness("Comercial La Económica", "economica@ejemplo.com", "COMMERCE");
  empresa = await createBusiness("Cooperativa Empleados", "coop@ejemplo.com", "EMPLOYER");
});

afterEach(async () => {
  await app.close();
});

const unread = async (business: Business) => (await send(business.session, "GET", "/api/v1/notifications")).json().unread as number;
const zone = async (business: Business) => (await send(business.session, "GET", "/api/v1/marketplace/lender/requests")).json().requests as Array<Record<string, unknown>>;

describe("a quién le llega cada solicitud", () => {
  it("el dinero llega solo a los prestamistas y el artículo solo a las casas comerciales", async () => {
    const session = await applicant();

    const sent = await publish(session, money);
    expect(sent.notifiedBusinesses).toBe(1);
    expect(await unread(prestamista)).toBe(1);
    expect(await unread(comercial)).toBe(0);
    expect(await unread(empresa)).toBe(0);

    const other = await applicant();
    const sentItem = await publish(other, item);
    expect(sentItem.notifiedBusinesses).toBe(1);
    expect(await unread(comercial)).toBe(1);
    const bell = (await send(comercial.session, "GET", "/api/v1/notifications")).json().notifications[0];
    expect(bell.title).toContain("Refrigeradora de 14 pies");
    expect(await unread(prestamista)).toBe(1);

    expect((await zone(prestamista)).map((request) => request.id)).toEqual([sent.id]);
    expect((await zone(comercial)).map((request) => request.id)).toEqual([sentItem.id]);
    expect(await zone(empresa)).toEqual([]);
  });

  it("un negocio con el mercado apagado no recibe avisos", async () => {
    const off = await send(admin, "PUT", `/api/v1/platform/organizations/${prestamista.organizationId}/modules`, {
      enabled: ["TEAM", "ACCOUNTING", "PRESCREENING", "BRANDING", "API"],
    });
    expect(off.statusCode, off.body).toBe(200);

    expect((await publish(await applicant(), money)).notifiedBusinesses).toBe(0);
    expect(await unread(prestamista)).toBe(0);
  });

  it("un prestamista no puede ofertar por un artículo, y la casa comercial sí", async () => {
    const { id } = await publish(await applicant(), item);

    expect((await send(prestamista.session, "POST", `/api/v1/marketplace/lender/requests/${id}/offers`, offer)).statusCode).toBe(404);
    const sent = await send(comercial.session, "POST", `/api/v1/marketplace/lender/requests/${id}/offers`, { ...offer, installments: 12, paymentFrequency: "MONTHLY" });
    expect(sent.statusCode, sent.body).toBe(201);
  });
});

describe("la solicitud detallada", () => {
  it("el negocio ve la situación por rangos, sin nombre ni teléfono", async () => {
    await publish(await applicant(), money);

    const [seen] = await zone(prestamista);
    expect(seen).toMatchObject({ kind: "MONEY", itemDescription: null, profile });
    expect(JSON.stringify(seen)).not.toContain("Ana Paz");
  });

  it("quien la publicó ve su artículo y su perfil", async () => {
    const session = await applicant();
    await publish(session, item);

    const [mine] = (await send(session, "GET", "/api/v1/marketplace/requests/mine")).json().requests;
    expect(mine).toMatchObject({ kind: "ITEM", itemDescription: "Refrigeradora de 14 pies", profile: { incomeRange: "15K_30K" } });
  });

  it("valida el artículo y el perfil", async () => {
    const session = await applicant();

    expect((await send(session, "POST", "/api/v1/marketplace/requests", { ...item, itemDescription: "" })).statusCode).toBe(400);
    expect((await send(session, "POST", "/api/v1/marketplace/requests", { ...money, profile: { ...profile, incomeRange: "MILLONES" } })).statusCode).toBe(400);
    expect((await send(session, "POST", "/api/v1/marketplace/requests", { ...money, profile: { ...profile, hasOtherDebts: false } })).statusCode).toBe(400);
  });

  it("la versión anterior de la aplicación (sin tipo ni perfil) sigue publicando dinero", async () => {
    const session = await applicant();
    const { kind: _kind, profile: _profile, ...legacy } = money;

    await publish(session, legacy);

    const [mine] = (await send(session, "GET", "/api/v1/marketplace/requests/mine")).json().requests;
    expect(mine).toMatchObject({ kind: "MONEY", profile: null });
  });

  it("al aceptar la oferta de una casa comercial, el pedido dice qué artículo es", async () => {
    const session = await applicant();
    const { id } = await publish(session, item);
    const made = (await send(comercial.session, "POST", `/api/v1/marketplace/lender/requests/${id}/offers`, { ...offer, installments: 12, paymentFrequency: "MONTHLY" })).json().offer;

    const accepted = await send(session, "POST", `/api/v1/marketplace/offers/${made.id}/accept`, { nationalId: "0801-1990-12345", address: "Barrio El Centro", consentShare: true });

    expect(accepted.statusCode, accepted.body).toBe(200);
    const [order] = (await send(comercial.session, "GET", "/api/v1/loan-requests")).json().requests;
    expect(order.purpose).toContain("Venta a plazos desde el mercado: Refrigeradora de 14 pies");
  });
});

describe("la calculadora pública", () => {
  const cost = (query: string) => app.inject({ method: "GET", url: `/api/v1/public/market-cost?${query}` });

  it("con menos de 3 ofertas reales no inventa nada", async () => {
    const { id } = await publish(await applicant(), money);
    await send(prestamista.session, "POST", `/api/v1/marketplace/lender/requests/${id}/offers`, offer);

    const response = await cost("amountCents=1000000&installments=4&paymentFrequency=MONTHLY");

    expect(response.statusCode, response.body).toBe(200);
    expect(response.json().cost).toEqual({ sample: 1, totalToPay: null, installment: null, aprBp: null });
  });

  it("aplica las condiciones de ofertas reales al monto y plazo de la persona, con el mismo motor", async () => {
    for (const rateBp of [200, 300, 500]) {
      const { id } = await publish(await applicant(), money);
      const response = await send(prestamista.session, "POST", `/api/v1/marketplace/lender/requests/${id}/offers`, { ...offer, rateBp });
      expect(response.statusCode, response.body).toBe(201);
    }

    const response = await cost("amountCents=1000000&installments=4&paymentFrequency=MONTHLY&department=Cop%C3%A1n");

    const { sample, totalToPay, installment, aprBp } = response.json().cost;
    expect(sample).toBe(3);
    // Interés simple mensual sobre L 10,000 por 4 meses: 2 %, 3 % y 5 % → L 800, L 1,200 y L 2,000 de interés.
    expect(totalToPay).toEqual({ minCents: 1_080_000, medianCents: 1_120_000, maxCents: 1_200_000 });
    expect(installment).toEqual({ minCents: 270_000, medianCents: 280_000, maxCents: 300_000 });
    expect(aprBp.min).toBeLessThan(aprBp.median);
    expect(aprBp.median).toBeLessThan(aprBp.max);
    // Los artículos se miden aparte.
    expect((await cost("amountCents=1000000&installments=4&paymentFrequency=MONTHLY&kind=ITEM")).json().cost.sample).toBe(0);
  });

  it("valida lo que llega", async () => {
    expect((await cost("amountCents=10&installments=4&paymentFrequency=MONTHLY")).statusCode).toBe(400);
    expect((await cost("amountCents=1000000&installments=99&paymentFrequency=MONTHLY")).statusCode).toBe(400);
  });
});
