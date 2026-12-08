import { Money } from "@app/domain";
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

const send = (session: string | null, method: "GET" | "POST", url: string, payload?: unknown): Promise<LightMyRequestResponse> =>
  app.inject({ method, url, payload: payload as object, cookies: session ? { [SESSION_COOKIE]: session } : undefined });

async function sessionOf(login: string, password: string, organization?: string): Promise<string> {
  const response = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { login, password, organization } });
  expect(response.statusCode, response.body).toBe(200);
  return response.cookies.find((cookie) => cookie.name === SESSION_COOKIE)!.value;
}

async function createLender(name: string, email: string, department = "Copán") {
  const created = await app.inject({
    method: "POST",
    url: "/api/v1/public/lender-applications",
    payload: { businessName: name, ownerName: "Dueño Prueba", email, phone: "99000000", department, acceptTerms: true },
  });
  const lender = (await send(admin, "POST", `/api/v1/platform/applications/${created.json().id}/verify`)).json().lender as { organizationId: string; temporaryPassword: string };
  const session = await sessionOf(email, lender.temporaryPassword);
  const ownerId = (await send(session, "GET", "/api/v1/auth/me")).json().user.id as string;
  await system.services.recordCapitalMovement.execute({ organizationId: lender.organizationId, actorId: ownerId }, { type: "CONTRIBUTION", amount: Money.fromLempiras("500000"), method: "CASH" });
  return { organizationId: lender.organizationId, session, ownerId };
}

async function registerApplicant(phone: string, name = "Juan Pérez") {
  await app.inject({ method: "POST", url: "/api/v1/public/applicants", payload: { fullName: name, phone, password: PASSWORD, acceptTerms: true } });
  return sessionOf(phone, PASSWORD, "plataforma");
}

const terms = { principalCents: 1_000_000, rateBp: 500, ratePeriod: "MONTHLY", paymentFrequency: "BIWEEKLY", installments: 4, startDate: "2026-12-05" };
const requestBody = { amountCents: 1_500_000, installments: 6, paymentFrequency: "BIWEEKLY", purpose: "Capital", department: "Copán", consent: true };
const offerBody = { rateBp: 500, ratePeriod: "MONTHLY", interestMethod: "FLAT", installments: 6, paymentFrequency: "BIWEEKLY" };

async function newLoan(session: string, index: number) {
  const borrower = await send(session, "POST", "/api/v1/borrowers", { fullName: `Cliente ${index}`, nationalId: `0801-1990-${String(10000 + index)}`, phone: `9988-${String(1000 + index)}`, privacyConsent: true });
  expect(borrower.statusCode, borrower.body).toBe(201);
  return send(session, "POST", "/api/v1/loans", { borrowerId: borrower.json().borrower.id, terms });
}

beforeEach(async () => {
  system = createMemoryServices({ today: "2026-12-05", requireFunds: true });
  app = await buildApp(system.services, { loginRateLimitPerMinute: 1000, globalRateLimitPerMinute: 10_000 });
  await system.services.createUser.execute({ organizationId: PLATFORM_ORG, role: "PLATFORM_ADMIN", fullName: "Admin", email: "admin@plataforma.test", password: PASSWORD });
  admin = await sessionOf("admin@plataforma.test", PASSWORD);
});

afterEach(async () => {
  await app.close();
});

describe("planes de los prestamistas", () => {
  it("un prestamista nuevo empieza en Prueba y ve sus límites y cuánto usa", async () => {
    const lender = await createLender("Créditos Uno", "uno@ejemplo.com");

    const plan = (await send(lender.session, "GET", "/api/v1/plan")).json().plan;

    expect(plan).toEqual({ plan: "PRUEBA", planName: "Prueba", maxOpenLoans: 3, maxStaffUsers: 1, openLoans: 0, staffUsers: 1 });
    const organizations = (await send(admin, "GET", "/api/v1/platform/organizations")).json().organizations;
    expect(organizations[0]).toMatchObject({ name: "Créditos Uno", plan: "PRUEBA" });
  });

  it("el plan limita los usuarios del equipo: en Prueba solo el dueño; al subir a Básico se puede agregar uno", async () => {
    const lender = await createLender("Créditos Uno", "uno@ejemplo.com");
    const collector = { role: "COLLECTOR", fullName: "Cobrador", email: "cobrador@uno.test", password: PASSWORD };

    const blocked = await send(lender.session, "POST", "/api/v1/users", collector);
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json().error).toMatchObject({ code: "PLAN_LIMIT" });
    expect(blocked.json().error.message).toBe("Tu plan Prueba permite hasta 1 usuario. Para crecer, pide a CrediSmart un plan mayor.");

    expect((await send(admin, "POST", `/api/v1/platform/organizations/${lender.organizationId}/plan`, { plan: "BASICO" })).statusCode).toBe(200);
    expect((await send(lender.session, "POST", "/api/v1/users", collector)).statusCode).toBe(201);
    expect((await send(lender.session, "POST", "/api/v1/users", { ...collector, email: "otro@uno.test" })).statusCode).toBe(409);
  });

  it("el plan limita los préstamos abiertos; sin plan (piloto) no hay límite", async () => {
    const lender = await createLender("Créditos Uno", "uno@ejemplo.com");
    for (let index = 0; index < 3; index++) {
      expect((await newLoan(lender.session, index)).statusCode).toBe(201);
    }

    const fourth = await newLoan(lender.session, 3);
    expect(fourth.statusCode).toBe(409);
    expect(fourth.json().error.message).toContain("hasta 3 préstamos abiertos");
    expect((await send(lender.session, "GET", "/api/v1/plan")).json().plan).toMatchObject({ openLoans: 3 });

    await send(admin, "POST", `/api/v1/platform/organizations/${lender.organizationId}/plan`, { plan: null });
    expect((await newLoan(lender.session, 6)).statusCode).toBe(201);
    expect((await send(lender.session, "GET", "/api/v1/plan")).json().plan).toMatchObject({ plan: null, planName: "Piloto (sin límites)", maxOpenLoans: null });
  });

  it("cambiar el plan queda en la bitácora; solo lo hace la plataforma y solo con planes válidos", async () => {
    const lender = await createLender("Créditos Uno", "uno@ejemplo.com");

    expect((await send(lender.session, "POST", `/api/v1/platform/organizations/${lender.organizationId}/plan`, { plan: "EMPRESARIAL" })).statusCode).toBe(403);
    expect((await send(admin, "POST", `/api/v1/platform/organizations/${lender.organizationId}/plan`, { plan: "GRATIS" })).statusCode).toBe(400);
    expect((await send(admin, "POST", `/api/v1/platform/organizations/${PLATFORM_ORG}/plan`, { plan: "BASICO" })).statusCode).toBe(404);
    await send(admin, "POST", `/api/v1/platform/organizations/${lender.organizationId}/plan`, { plan: "PROFESIONAL" });

    const audit = await system.harness.repositories.audit.recordsOf(PLATFORM_ORG);
    expect(audit.find((entry) => entry.action === "LENDER_PLAN_CHANGED")).toMatchObject({ entityId: lender.organizationId, details: { from: "PRUEBA", to: "PROFESIONAL" } });
  });
});

describe("métricas del mercado", () => {
  it("cuenta prestamistas, solicitudes, ofertas, elecciones y oferta y demanda por departamento, sin datos de personas", async () => {
    const uno = await createLender("Créditos Uno", "uno@ejemplo.com");
    await createLender("Créditos Cortés", "cortes@ejemplo.com", "Cortés");
    await app.inject({ method: "POST", url: "/api/v1/public/lender-applications", payload: { businessName: "Pendiente", ownerName: "Persona Pendiente", email: "p@ejemplo.com", phone: "99000000", department: "Lempira", acceptTerms: true } });
    const juan = await registerApplicant("99887766");
    const maria = await registerApplicant("99112233", "María López");
    const first = (await send(juan, "POST", "/api/v1/marketplace/requests", requestBody)).json().id;
    await send(maria, "POST", "/api/v1/marketplace/requests", { ...requestBody, department: "Olancho" });
    const offer = (await send(uno.session, "POST", `/api/v1/marketplace/lender/requests/${first}/offers`, offerBody)).json().offer;
    await send(juan, "POST", `/api/v1/marketplace/offers/${offer.id}/accept`, { nationalId: "0801-1990-12345", address: "Centro", consentShare: true });

    const response = await send(admin, "GET", "/api/v1/platform/market/metrics");

    expect(response.statusCode).toBe(200);
    const metrics = response.json().metrics;
    expect(metrics.lenders).toMatchObject({ verified: 2, suspended: 0, pendingApplications: 1 });
    expect(metrics.lenders.byPlan).toEqual([{ plan: "PRUEBA", count: 2 }]);
    expect(metrics.applicants).toEqual({ active: 2 });
    expect(metrics.requests).toMatchObject({ total: 2, open: 1, accepted: 1, withOffers: 1, last30Days: 2 });
    expect(metrics.offers).toMatchObject({ total: 1, averageAprBp: offer.aprBp, acceptedAverageAprBp: offer.aprBp });
    expect(metrics.handoffs).toEqual({ pending: 1, approved: 0, rejected: 0 });
    expect(metrics.departments).toEqual(
      expect.arrayContaining([
        { department: "Olancho", openRequests: 1, verifiedLenders: 0 },
        { department: "Copán", openRequests: 0, verifiedLenders: 1 },
        { department: "Cortés", openRequests: 0, verifiedLenders: 1 },
      ]),
    );
    expect(JSON.stringify(metrics)).not.toMatch(/Juan|María|9988/);
  });

  it("solo la ve el administrador de plataforma", async () => {
    const lender = await createLender("Créditos Uno", "uno@ejemplo.com");

    expect((await send(lender.session, "GET", "/api/v1/platform/market/metrics")).statusCode).toBe(403);
    expect((await send(null, "GET", "/api/v1/platform/market/metrics")).statusCode).toBe(401);
  });
});

describe("moderación de solicitudes", () => {
  it("la plataforma ve las solicitudes con quién las publicó y cierra una con motivo: la persona lo lee y los prestamistas dejan de verla", async () => {
    const lender = await createLender("Créditos Uno", "uno@ejemplo.com");
    const juan = await registerApplicant("99887766");
    const id = (await send(juan, "POST", "/api/v1/marketplace/requests", { ...requestBody, purpose: "Mi DNI es 0801199012345" })).json().id;

    const listed = (await send(admin, "GET", "/api/v1/platform/market/requests?status=OPEN")).json().requests;
    expect(listed).toMatchObject([{ id, applicantName: "Juan Pérez", status: "OPEN", offersCount: 0 }]);

    expect((await send(admin, "POST", `/api/v1/platform/market/requests/${id}/close`, { reason: "x" })).statusCode).toBe(400);
    const closed = await send(admin, "POST", `/api/v1/platform/market/requests/${id}/close`, { reason: "Escribiste tu DNI en el texto: publica de nuevo sin datos personales." });
    expect(closed.statusCode).toBe(200);

    expect((await send(lender.session, "GET", "/api/v1/marketplace/lender/requests")).json().requests).toEqual([]);
    const bell = (await send(juan, "GET", "/api/v1/notifications")).json();
    expect(bell.notifications[0]).toMatchObject({ kind: "REQUEST_CLOSED", body: "Escribiste tu DNI en el texto: publica de nuevo sin datos personales." });
    expect((await send(admin, "POST", `/api/v1/platform/market/requests/${id}/close`, { reason: "Otra vez" })).statusCode).toBe(409);
    const audit = await system.harness.repositories.audit.recordsOf(PLATFORM_ORG);
    expect(audit.some((entry) => entry.action === "MARKET_REQUEST_CLOSED" && entry.entityId === id)).toBe(true);
    // Puede volver a publicar.
    expect((await send(juan, "POST", "/api/v1/marketplace/requests", requestBody)).statusCode).toBe(201);
  });

  it("nadie más modera", async () => {
    const lender = await createLender("Créditos Uno", "uno@ejemplo.com");
    const juan = await registerApplicant("99887766");

    for (const session of [lender.session, juan]) {
      expect((await send(session, "GET", "/api/v1/platform/market/requests")).statusCode).toBe(403);
    }
  });
});
