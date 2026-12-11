import { Money } from "@app/domain";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMemoryServices } from "../testing/memory-services";
import { buildApp } from "./app";
import { SESSION_COOKIE } from "./security";

const PLATFORM_ORG = "01900000-0000-7000-8000-0000000000a1";
const PASSWORD = "una-clave-larga-123";
const DNI_MOROSO = "0401-1990-00011";
const DNI_OTRO = "0401-1985-00022";
/** Una imagen PNG mínima (la firma del formato y unos bytes): basta para comprobar el tipo real del archivo. */
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]).toString("base64");

let system: ReturnType<typeof createMemoryServices>;
let app: FastifyInstance;
let admin: string;

interface Lender {
  organizationId: string;
  session: string;
}
let uno: Lender;
let dos: Lender;

const send = (session: string | null, method: "GET" | "POST", url: string, payload?: unknown): Promise<LightMyRequestResponse> =>
  app.inject({ method, url, payload: payload as object, cookies: session ? { [SESSION_COOKIE]: session } : undefined });

async function sessionOf(login: string, password: string, organization?: string): Promise<string> {
  const response = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { login, password, organization } });
  expect(response.statusCode, response.body).toBe(200);
  return response.cookies.find((cookie) => cookie.name === SESSION_COOKIE)!.value;
}

async function createLender(name: string, email: string): Promise<Lender> {
  const created = await app.inject({
    method: "POST",
    url: "/api/v1/public/lender-applications",
    payload: { businessName: name, ownerName: "Dueño", email, phone: "99000000", department: "Copán", acceptTerms: true },
  });
  const verified = await send(admin, "POST", `/api/v1/platform/applications/${created.json().id}/verify`);
  const lender = verified.json().lender as { organizationId: string; temporaryPassword: string };
  const session = await sessionOf(email, lender.temporaryPassword);
  const me = (await send(session, "GET", "/api/v1/auth/me")).json().user;
  await system.services.recordCapitalMovement.execute({ organizationId: lender.organizationId, actorId: me.id }, { type: "CONTRIBUTION", amount: Money.fromLempiras("200000"), method: "CASH" });
  return { organizationId: lender.organizationId, session };
}

async function createBorrower(lender: Lender, nationalId: string, extra: object = {}): Promise<LightMyRequestResponse> {
  return send(lender.session, "POST", "/api/v1/borrowers", { fullName: "Pedro Moroso", nationalId, phone: "98765432", privacyConsent: true, ...extra });
}

/** Un préstamo de junio con 3 cuotas mensuales y ningún pago: al 5 de diciembre la primera cuota lleva 157 días de atraso. */
async function overdueLoan(lender: Lender, borrowerId: string): Promise<string> {
  const approved = await send(lender.session, "POST", "/api/v1/loans", {
    borrowerId,
    terms: { principalCents: 1_000_000, rateBp: 500, ratePeriod: "MONTHLY", paymentFrequency: "MONTHLY", installments: 3, interestMethod: "FLAT", startDate: "2026-06-01" },
  });
  expect(approved.statusCode, approved.body).toBe(201);
  const loanId = approved.json().loan.id as string;
  const disbursed = await send(lender.session, "POST", `/api/v1/loans/${loanId}/disburse`, { method: "CASH" });
  expect(disbursed.statusCode, disbursed.body).toBe(200);
  return loanId;
}

async function registerApplicant(phone: string, name: string) {
  const response = await app.inject({ method: "POST", url: "/api/v1/public/applicants", payload: { fullName: name, phone, password: PASSWORD, acceptTerms: true } });
  expect(response.statusCode, response.body).toBe(201);
  return { session: await sessionOf(phone, PASSWORD, "plataforma"), id: response.json().id as string };
}

const submitIdentity = (session: string, nationalId: string) =>
  send(session, "POST", "/api/v1/marketplace/identity", { nationalId, documentPhotoBase64: PNG, selfiePhotoBase64: PNG, consent: true });

const requestBody = { amountCents: 1_500_000, installments: 6, paymentFrequency: "BIWEEKLY", purpose: "Capital para mi pulpería", department: "Copán", consent: true };

beforeEach(async () => {
  system = createMemoryServices({ today: "2026-12-05", requireFunds: true, requireIdentity: true });
  app = await buildApp(system.services, { loginRateLimitPerMinute: 1000, globalRateLimitPerMinute: 10_000 });
  await system.services.createUser.execute({ organizationId: PLATFORM_ORG, role: "PLATFORM_ADMIN", fullName: "Admin", email: "admin@plataforma.test", password: PASSWORD });
  admin = await sessionOf("admin@plataforma.test", PASSWORD);
  uno = await createLender("Créditos Uno", "uno@ejemplo.com");
  dos = await createLender("Créditos Dos", "dos@ejemplo.com");
});

afterEach(async () => {
  await app.close();
});

describe("alerta de incumplimiento entre negocios", () => {
  it("un negocio reporta un préstamo con más de 90 días de atraso y el otro negocio lo sabe antes de registrar a la persona", async () => {
    const borrowerId = (await createBorrower(uno, DNI_MOROSO)).json().borrower.id as string;
    const loanId = await overdueLoan(uno, borrowerId);

    const state = (await send(uno.session, "GET", `/api/v1/loans/${loanId}/alert`)).json().state;
    expect(state).toMatchObject({ alert: null, eligible: true });

    const reported = await send(uno.session, "POST", `/api/v1/loans/${loanId}/alert`, { confirm: true });
    expect(reported.statusCode, reported.body).toBe(201);
    expect(reported.json().alert).toMatchObject({ status: "ACTIVE", daysOverdue: 157, borrowerName: "Pedro Moroso" });

    // El otro negocio consulta: sabe cuántas alertas hay y desde cuándo, pero NO quién reportó ni el detalle.
    const check = await send(dos.session, "POST", "/api/v1/alerts/check", { nationalId: "0401199000011" });
    expect(check.json().check).toEqual({ openAlerts: 1, disputed: 0, lastReportedOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
    expect(check.body).not.toContain("Créditos Uno");

    // Sin explicar por qué sigue, no lo registra; con el motivo sí (la decisión es humana) y queda constancia.
    expect((await createBorrower(dos, DNI_MOROSO)).statusCode).toBe(409);
    const accepted = await createBorrower(dos, DNI_MOROSO, { alertAcknowledgement: "Trae fiador con casa propia" });
    expect(accepted.statusCode, accepted.body).toBe(201);
    expect(system.trust.acknowledgements).toEqual([expect.objectContaining({ organizationId: dos.organizationId, reason: "Trae fiador con casa propia" })]);
  });

  it("no deja reportar un atraso corto, ni dos veces el mismo préstamo, ni a quien no es el dueño", async () => {
    const borrowerId = (await createBorrower(uno, DNI_MOROSO)).json().borrower.id as string;
    const approved = await send(uno.session, "POST", "/api/v1/loans", {
      borrowerId,
      terms: { principalCents: 500_000, rateBp: 500, ratePeriod: "MONTHLY", paymentFrequency: "MONTHLY", installments: 3, interestMethod: "FLAT", startDate: "2026-11-01" },
    });
    const recentLoan = approved.json().loan.id as string;
    await send(uno.session, "POST", `/api/v1/loans/${recentLoan}/disburse`, { method: "CASH" });
    const tooSoon = await send(uno.session, "POST", `/api/v1/loans/${recentLoan}/alert`, { confirm: true });
    expect(tooSoon.statusCode).toBe(422);
    expect(tooSoon.json().error.message).toContain("90 días");

    const oldLoan = await overdueLoan(uno, borrowerId);
    expect((await send(uno.session, "POST", `/api/v1/loans/${oldLoan}/alert`, { confirm: true })).statusCode).toBe(201);
    expect((await send(uno.session, "POST", `/api/v1/loans/${oldLoan}/alert`, { confirm: true })).statusCode).toBe(409);
    // Otro negocio no puede ver ni reportar el préstamo ajeno.
    expect((await send(dos.session, "POST", `/api/v1/loans/${oldLoan}/alert`, { confirm: true })).statusCode).toBe(404);
  });

  it("el dueño puede quitar su propio reporte y entonces la red ya no lo muestra", async () => {
    const borrowerId = (await createBorrower(uno, DNI_MOROSO)).json().borrower.id as string;
    const loanId = await overdueLoan(uno, borrowerId);
    const alertId = (await send(uno.session, "POST", `/api/v1/loans/${loanId}/alert`, { confirm: true })).json().alert.id as string;
    expect((await send(uno.session, "POST", `/api/v1/alerts/${alertId}/withdraw`, { note: "Llegamos a un arreglo de pago" })).statusCode).toBe(200);
    expect((await send(dos.session, "POST", "/api/v1/alerts/check", { nationalId: DNI_MOROSO })).json().check.openAlerts).toBe(0);
    expect((await send(uno.session, "GET", "/api/v1/alerts")).json().alerts[0]).toMatchObject({ status: "RESOLVED", reviewNote: "Llegamos a un arreglo de pago" });
  });
});

describe("identidad de quien pide crédito", () => {
  it("un DNI es una sola cuenta, y quien tiene una alerta activa no publica hasta resolverla o ganar la disputa", async () => {
    const borrowerId = (await createBorrower(uno, DNI_MOROSO)).json().borrower.id as string;
    const loanId = await overdueLoan(uno, borrowerId);
    const alertId = (await send(uno.session, "POST", `/api/v1/loans/${loanId}/alert`, { confirm: true })).json().alert.id as string;

    const pedro = await registerApplicant("98765432", "Pedro Moroso");
    // Sin identidad no publica.
    expect((await send(pedro.session, "POST", "/api/v1/marketplace/requests", requestBody)).statusCode).toBe(422);
    expect((await submitIdentity(pedro.session, DNI_MOROSO)).statusCode).toBe(201);

    // Otra cuenta no puede usar el mismo DNI.
    const impostor = await registerApplicant("97000000", "Otra Persona");
    expect((await submitIdentity(impostor.session, DNI_MOROSO)).statusCode).toBe(409);

    // Ve su alerta (y qué negocio la reportó) y está bloqueado para publicar.
    const identity = (await send(pedro.session, "GET", "/api/v1/marketplace/identity")).json().identity;
    expect(identity).toMatchObject({ status: "PENDING", nationalIdMasked: "•••• 0011", blocked: true });
    expect(identity.alerts[0]).toMatchObject({ organizationName: "Créditos Uno", status: "ACTIVE" });
    expect((await send(pedro.session, "POST", "/api/v1/marketplace/requests", requestBody)).statusCode).toBe(409);

    // La disputa la decide una persona de la plataforma; si la quita, ya puede publicar y se le avisa.
    expect((await send(pedro.session, "POST", `/api/v1/marketplace/alerts/${alertId}/dispute`, { reason: "Ya pagué en efectivo y tengo el recibo firmado" })).statusCode).toBe(200);
    const disputed = (await send(admin, "GET", "/api/v1/platform/alerts/disputed")).json().alerts;
    expect(disputed).toEqual([expect.objectContaining({ id: alertId, organizationName: "Créditos Uno", disputeReason: "Ya pagué en efectivo y tengo el recibo firmado" })]);
    expect((await send(admin, "POST", `/api/v1/platform/alerts/${alertId}/review`, { decision: "REMOVE", note: "El recibo es auténtico" })).statusCode).toBe(200);
    expect((await send(pedro.session, "POST", "/api/v1/marketplace/requests", requestBody)).statusCode).toBe(201);
    const notifications = (await send(pedro.session, "GET", "/api/v1/notifications")).json().notifications as Array<{ kind: string }>;
    expect(notifications.map((item) => item.kind)).toContain("ALERT_REVIEWED");
  });

  it("si un negocio registra un crédito con el DNI de una cuenta del mercado, a esa persona le llega un aviso", async () => {
    const ana = await registerApplicant("96000000", "Ana López");
    expect((await submitIdentity(ana.session, DNI_OTRO)).statusCode).toBe(201);
    expect((await createBorrower(uno, DNI_OTRO)).statusCode).toBe(201);
    const notifications = (await send(ana.session, "GET", "/api/v1/notifications")).json().notifications as Array<{ kind: string; title: string }>;
    expect(notifications[0]).toMatchObject({ kind: "IDENTITY_USED", title: "Créditos Uno registró un crédito con tu DNI" });
  });

  it("la plataforma revisa las fotos y verifica; el prestamista ve el sello en la solicitud", async () => {
    const ana = await registerApplicant("96000000", "Ana López");
    await submitIdentity(ana.session, DNI_OTRO);
    const pending = (await send(admin, "GET", "/api/v1/platform/identities")).json().identities;
    expect(pending).toEqual([expect.objectContaining({ userId: ana.id, fullName: "Ana López", nationalIdMasked: "•••• 0022", openAlerts: 0 })]);
    const photo = await send(admin, "GET", `/api/v1/platform/identities/${ana.id}/photo/selfie`);
    expect(photo.statusCode).toBe(200);
    expect(photo.headers["content-type"]).toBe("image/png");
    // Nadie más ve las fotos.
    expect((await send(uno.session, "GET", `/api/v1/platform/identities/${ana.id}/photo/selfie`)).statusCode).toBe(403);
    expect((await send(admin, "POST", `/api/v1/platform/identities/${ana.id}/review`, { decision: "REJECTED" })).statusCode).toBe(422);
    expect((await send(admin, "POST", `/api/v1/platform/identities/${ana.id}/review`, { decision: "VERIFIED" })).statusCode).toBe(200);

    expect((await send(ana.session, "POST", "/api/v1/marketplace/requests", requestBody)).statusCode).toBe(201);
    const seen = (await send(uno.session, "GET", "/api/v1/marketplace/lender/requests")).json().requests;
    expect(seen[0]).toMatchObject({ applicantIdentity: "VERIFIED" });
  });

  it("rechaza fotos que no son imágenes", async () => {
    const ana = await registerApplicant("96000000", "Ana López");
    const response = await send(ana.session, "POST", "/api/v1/marketplace/identity", {
      nationalId: DNI_OTRO,
      documentPhotoBase64: Buffer.from("esto no es una imagen, es texto").toString("base64"),
      selfiePhotoBase64: PNG,
      consent: true,
    });
    expect(response.statusCode).toBe(422);
  });
});

describe("Índice de Confianza (ranking público)", () => {
  const row = (name: string, completedLoans: number, aprs: number[], hours: number[]) => ({
    organizationId: `org-${name}`,
    name,
    slug: null,
    kind: "LENDER" as const,
    department: "Copán",
    municipality: null,
    verifiedSince: "2026-12-01",
    completedLoans,
    activeClients: 60,
    offerAprsBp: aprs,
    responseHours: hours,
    acceptedOffers: 0,
    fulfilledOffers: 0,
    ratings: [],
  });

  it("ordena por el índice, muestra el volumen en rangos y deja fuera a quien no tiene 5 créditos pagados", async () => {
    system.trust.rows = [row("Caro y lento", 30, [9_000], [60]), row("Justo y rápido", 30, [3_000], [1]), row("Recién llegado", 2, [1_000], [1])];
    system.trust.offerAprs = [3_000, 6_000, 9_000];
    const response = await send(null, "GET", "/api/v1/public/ranking?department=Cop%C3%A1n");
    expect(response.statusCode).toBe(200);
    const ranking = response.json().ranking;
    expect(ranking.entries.map((entry: { name: string }) => entry.name)).toEqual(["Justo y rápido", "Caro y lento"]);
    expect(ranking.entries[0]).toMatchObject({ position: 1, clientsRange: "De 50 a 99 clientes", badges: expect.arrayContaining(["Responde en menos de 2 horas", "Costo por debajo del mercado"]) });
    expect(ranking.marketMedianAprBp).toBe(6_000);
    expect(ranking.weights).toEqual({ history: 30, fairCost: 25, speed: 20, fulfillment: 15, rating: 10 });
  });

  it("los números de la portada son públicos", async () => {
    const response = await send(null, "GET", "/api/v1/public/stats");
    expect(response.statusCode).toBe(200);
    expect(response.json().stats).toHaveProperty("verifiedBusinesses");
  });
});
