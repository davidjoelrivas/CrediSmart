import { Money } from "@app/domain";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMemoryServices } from "../testing/memory-services";
import { buildApp } from "./app";
import { SESSION_COOKIE } from "./security";

const PLATFORM_ORG = "01900000-0000-7000-8000-0000000000a1";
const PASSWORD = "una-clave-larga-123";
// Un préstamo que empezó en septiembre: ya tiene cuatro cuotas vencidas (hoy es 2026-12-05).
const terms = { principalCents: 1_000_000, rateBp: 500, ratePeriod: "MONTHLY", paymentFrequency: "BIWEEKLY", installments: 4, startDate: "2026-09-01" };

let system: ReturnType<typeof createMemoryServices>;
let app: FastifyInstance;
let admin: string;
let owner: string;
let ownerOrganization: string;
let maria: { id: string; loanId: string };

const send = (session: string | null, method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: unknown): Promise<LightMyRequestResponse> =>
  app.inject({ method, url, payload: payload as object, cookies: session ? { [SESSION_COOKIE]: session } : undefined });

async function sessionOf(login: string, password: string, organization?: string): Promise<string> {
  const response = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { login, password, organization } });
  expect(response.statusCode, response.body).toBe(200);
  return response.cookies.find((cookie) => cookie.name === SESSION_COOKIE)!.value;
}

async function createLender(name: string, email: string) {
  const created = await app.inject({ method: "POST", url: "/api/v1/public/lender-applications", payload: { businessName: name, ownerName: "Dueño", email, phone: "99000000", department: "Copán", acceptTerms: true } });
  const verified = (await send(admin, "POST", `/api/v1/platform/applications/${created.json().id}/verify`)).json().lender as { organizationId: string; temporaryPassword: string };
  const session = await sessionOf(email, verified.temporaryPassword);
  const me = (await send(session, "GET", "/api/v1/auth/me")).json().user;
  await system.services.recordCapitalMovement.execute({ organizationId: verified.organizationId, actorId: me.id }, { type: "CONTRIBUTION", amount: Money.fromLempiras("200000"), method: "CASH" });
  return { session, organizationId: verified.organizationId };
}

async function newClient(session: string, fullName: string, nationalId: string) {
  const created = await send(session, "POST", "/api/v1/borrowers", { fullName, nationalId, privacyConsent: true });
  expect(created.statusCode, created.body).toBe(201);
  return created.json().borrower.id as string;
}

/** María: primera cuota pagada a tiempo, la segunda con atraso y las otras dos sin pagar. */
async function mariaWithHistory(): Promise<{ id: string; loanId: string }> {
  const id = await newClient(owner, "María Fernanda López Pineda", "0801-1990-12345");
  const approved = await send(owner, "POST", "/api/v1/loans", { borrowerId: id, terms, lateFee: { type: "PERCENT_OF_OVERDUE", rateBp: 500 }, graceDays: 2 });
  const loanId = approved.json().loan.id as string;
  await send(owner, "POST", `/api/v1/loans/${loanId}/disburse`, { method: "CASH" });
  const pay = async (installment: number, receivedOn: string) => {
    const detail = (await send(owner, "GET", `/api/v1/loans/${loanId}`)).json().loan.installmentsDetail as Array<{ number: number; outstandingCents: number; principalDueCents: number; interestDueCents: number }>;
    const row = detail.find((item) => item.number === installment)!;
    const amountCents = row.principalDueCents + row.interestDueCents;
    const response = await send(owner, "POST", "/api/v1/payments", { loanId, amountCents, method: "CASH", receivedOn, idempotencyKey: `historia-${installment}` });
    expect(response.statusCode, response.body).toBe(201);
  };
  await pay(1, "2026-09-15");
  await pay(2, "2026-10-05");
  return { id, loanId };
}

beforeEach(async () => {
  system = createMemoryServices({ today: "2026-12-05" });
  app = await buildApp(system.services, { loginRateLimitPerMinute: 1000, globalRateLimitPerMinute: 10_000 });
  await system.services.createUser.execute({ organizationId: PLATFORM_ORG, role: "PLATFORM_ADMIN", fullName: "Admin", email: "admin@plataforma.test", password: PASSWORD });
  admin = await sessionOf("admin@plataforma.test", PASSWORD);
  const lender = await createLender("Créditos Uno", "uno@ejemplo.com");
  owner = lender.session;
  ownerOrganization = lender.organizationId;
  maria = await mariaWithHistory();
});

afterEach(async () => {
  await app.close();
});

const issue = (borrowerId = maria.id) => send(owner, "POST", `/api/v1/borrowers/${borrowerId}/certificates`);
const stats = { dueInstallments: 4, paidOnTime: 1, paidLate: 1, unpaidOverdue: 2, worstDaysLate: 53, paidOffLoans: 0, writtenOffLoans: 0 };

describe("emitir la constancia", () => {
  it("el prestamista emite la constancia de su cliente con los hechos de su historial y un código", async () => {
    const response = await issue();
    expect(response.statusCode, response.body).toBe(201);
    const certificate = response.json().certificate;
    expect(certificate).toMatchObject({ borrowerLabel: "María L.", lenderName: "Créditos Uno", issuedOn: "2026-12-05", expiresOn: "2027-03-05", status: "VALID" });
    expect(certificate.stats).toMatchObject({ dueInstallments: 4, paidOnTime: 1, paidLate: 1, unpaidOverdue: 2 });
    expect(certificate.code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{12}$/);
    expect((await send(owner, "GET", `/api/v1/borrowers/${maria.id}/certificates`)).json().certificates).toHaveLength(1);
    const audit = await system.harness.repositories.audit.recordsOf(ownerOrganization);
    expect(audit.some((record) => record.action === "CERTIFICATE_ISSUED" && record.entityId === maria.id)).toBe(true);
  });

  it("sin historial de pagos no hay constancia que dar", async () => {
    const nobody = await newClient(owner, "Pedro Nuevo Pérez", "0801-1991-22222");
    const response = await issue(nobody);
    expect(response.statusCode).toBe(422);
    expect(response.json().error.message).toContain("historial");
  });

  it("emitir otra anula la anterior: vale solo la última", async () => {
    const first = (await issue()).json().certificate;
    const second = (await issue()).json().certificate;
    const list = (await send(owner, "GET", `/api/v1/borrowers/${maria.id}/certificates`)).json().certificates as Array<{ id: string; status: string }>;
    expect(list.find((item) => item.id === first.id)?.status).toBe("REVOKED");
    expect(list.find((item) => item.id === second.id)?.status).toBe("VALID");
    expect((await send(null, "GET", `/api/v1/public/certificates/${first.code}`)).json().certificate.valid).toBe(false);
    expect((await send(null, "GET", `/api/v1/public/certificates/${second.code}`)).json().certificate.valid).toBe(true);
  });

  it("solo el dueño emite o anula; la constancia de un cliente de otro negocio no existe", async () => {
    await system.services.createUser.execute({ organizationId: ownerOrganization, role: "COLLECTOR", fullName: "Cobrador", email: "cobrador@uno.test", password: PASSWORD });
    const collector = await sessionOf("cobrador@uno.test", PASSWORD);
    const certificate = (await issue()).json().certificate;
    expect((await send(collector, "POST", `/api/v1/borrowers/${maria.id}/certificates`)).statusCode).toBe(403);
    expect((await send(collector, "POST", `/api/v1/certificates/${certificate.id}/revoke`)).statusCode).toBe(403);
    expect((await send(null, "POST", `/api/v1/borrowers/${maria.id}/certificates`)).statusCode).toBe(401);
    // El cobrador solo ve las constancias de los clientes de su cartera.
    expect((await send(collector, "GET", `/api/v1/borrowers/${maria.id}/certificates`)).statusCode).toBe(404);

    const other = await createLender("Créditos Dos", "dos@ejemplo.com");
    expect((await send(other.session, "POST", `/api/v1/borrowers/${maria.id}/certificates`)).statusCode).toBe(404);
    expect((await send(other.session, "POST", `/api/v1/certificates/${certificate.id}/revoke`)).statusCode).toBe(404);
  });

  it("el prestamista puede anularla, una sola vez", async () => {
    const certificate = (await issue()).json().certificate;
    const revoked = await send(owner, "POST", `/api/v1/certificates/${certificate.id}/revoke`);
    expect(revoked.json().certificate.status).toBe("REVOKED");
    expect((await send(owner, "POST", `/api/v1/certificates/${certificate.id}/revoke`)).statusCode).toBe(409);
  });
});

describe("verificar con el código", () => {
  it("cualquiera la comprueba, con minúsculas o guiones, y no ve ningún dato personal", async () => {
    const { code } = (await issue()).json().certificate;
    const dashed = `${code.slice(0, 4)}-${code.slice(4, 8)}-${code.slice(8)}`.toLowerCase();
    const response = await send(null, "GET", `/api/v1/public/certificates/${dashed}`);
    expect(response.statusCode).toBe(200);
    expect(response.json().certificate).toMatchObject({ valid: true, status: "VALID", borrowerLabel: "María L.", lenderName: "Créditos Uno", stats: expect.objectContaining(stats) });
    const text = JSON.stringify(response.json());
    for (const secret of ["0801", "maria@ejemplo.com", maria.id, ownerOrganization, "Pineda", "López", "Fernanda"]) {
      expect(text).not.toContain(secret);
    }
  });

  it("un código que no existe o no tiene su forma da 404", async () => {
    for (const code of ["AAAAAAAAAAAA", "corto-123", "00000000000O"]) {
      expect((await send(null, "GET", `/api/v1/public/certificates/${code}`)).statusCode).toBe(404);
    }
  });

  it("a los 90 días vence", async () => {
    const { code } = (await issue()).json().certificate;
    system.harness.clock.date = "2027-03-05";
    expect((await send(null, "GET", `/api/v1/public/certificates/${code}`)).json().certificate).toMatchObject({ valid: true, status: "VALID" });
    system.harness.clock.date = "2027-03-06";
    expect((await send(null, "GET", `/api/v1/public/certificates/${code}`)).json().certificate).toMatchObject({ valid: false, status: "EXPIRED" });
  });
});

describe("la controla el cliente", () => {
  async function clientSession() {
    const access = await send(owner, "POST", `/api/v1/borrowers/${maria.id}/portal-access`, { email: "maria@ejemplo.com" });
    expect(access.statusCode, access.body).toBe(201);
    return sessionOf(access.json().login, access.json().temporaryPassword, undefined);
  }

  it("la ve en su portal con su código y puede anularla; el código deja de servir", async () => {
    const certificate = (await issue()).json().certificate;
    const client = await clientSession();

    const mine = (await send(client, "GET", "/api/v1/portal/certificates")).json().certificates as Array<{ code: string; status: string }>;
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ code: certificate.code, status: "VALID" });

    const revoked = await send(client, "POST", `/api/v1/portal/certificates/${certificate.id}/revoke`);
    expect(revoked.json().certificate.status).toBe("REVOKED");
    expect((await send(null, "GET", `/api/v1/public/certificates/${certificate.code}`)).json().certificate.valid).toBe(false);
    expect((await send(client, "POST", `/api/v1/portal/certificates/${certificate.id}/revoke`)).statusCode).toBe(409);
    const audit = await system.harness.repositories.audit.recordsOf(ownerOrganization);
    expect(audit.find((record) => record.action === "CERTIFICATE_REVOKED")?.details).toEqual({ byBorrower: true });
  });

  it("un cliente no ve ni anula la constancia de otro", async () => {
    const certificate = (await issue()).json().certificate;
    const pedro = await newClient(owner, "Pedro Pérez Ríos", "0801-1991-33333");
    const access = await send(owner, "POST", `/api/v1/borrowers/${pedro}/portal-access`, { email: "pedro@ejemplo.com" });
    const pedroSession = await sessionOf(access.json().login, access.json().temporaryPassword);
    expect((await send(pedroSession, "GET", "/api/v1/portal/certificates")).json().certificates).toEqual([]);
    expect((await send(pedroSession, "POST", `/api/v1/portal/certificates/${certificate.id}/revoke`)).statusCode).toBe(404);
    expect((await send(null, "GET", `/api/v1/public/certificates/${certificate.code}`)).json().certificate.valid).toBe(true);
  });
});

describe("adjuntarla en el mercado", () => {
  const requestBody = { amountCents: 1_500_000, installments: 6, paymentFrequency: "BIWEEKLY", purpose: "Capital para mi pulpería", department: "Copán", municipality: "Santa Rita", consent: true };

  async function applicantWithRequest(phone = "99887766") {
    await app.inject({ method: "POST", url: "/api/v1/public/applicants", payload: { fullName: "Juan Pérez", phone, password: PASSWORD, acceptTerms: true } });
    const session = await sessionOf(phone, PASSWORD, "plataforma");
    const published = await send(session, "POST", "/api/v1/marketplace/requests", requestBody);
    expect(published.statusCode, published.body).toBe(201);
    return { session, requestId: published.json().id as string };
  }

  it("el solicitante adjunta su constancia; el prestamista ve los hechos y quién los emitió, nunca el nombre", async () => {
    const { code } = (await issue()).json().certificate;
    const { session, requestId } = await applicantWithRequest();

    const attached = await send(session, "PUT", `/api/v1/marketplace/requests/${requestId}/certificate`, { code: code.toLowerCase() });
    expect(attached.statusCode, attached.body).toBe(200);
    expect(attached.json().certificate).toMatchObject({ lenderName: "Créditos Uno", issuedOn: "2026-12-05" });

    const mine = (await send(session, "GET", "/api/v1/marketplace/requests/mine")).json().requests[0];
    expect(mine.certificate.stats).toMatchObject({ paidOnTime: 1, paidLate: 1 });

    const other = await createLender("Créditos Dos", "dos@ejemplo.com");
    const seen = (await send(other.session, "GET", "/api/v1/marketplace/lender/requests")).json().requests[0];
    expect(seen.certificate).toMatchObject({ lenderName: "Créditos Uno", stats: expect.objectContaining({ dueInstallments: 4 }) });
    expect(JSON.stringify(seen)).not.toContain("María");
  });

  it("si la persona la anula o vence, deja de verse; también puede quitarla", async () => {
    const certificate = (await issue()).json().certificate;
    const { session, requestId } = await applicantWithRequest();
    await send(session, "PUT", `/api/v1/marketplace/requests/${requestId}/certificate`, { code: certificate.code });
    const other = await createLender("Créditos Dos", "dos@ejemplo.com");
    const seenBy = async () => (await send(other.session, "GET", "/api/v1/marketplace/lender/requests")).json().requests[0].certificate;

    expect(await seenBy()).not.toBeNull();
    await send(owner, "POST", `/api/v1/certificates/${certificate.id}/revoke`);
    expect(await seenBy()).toBeNull();

    const fresh = (await issue()).json().certificate;
    await send(session, "PUT", `/api/v1/marketplace/requests/${requestId}/certificate`, { code: fresh.code });
    expect(await seenBy()).not.toBeNull();
    expect((await send(session, "DELETE", `/api/v1/marketplace/requests/${requestId}/certificate`)).statusCode).toBe(204);
    expect(await seenBy()).toBeNull();
  });

  it("solo con un código vigente y en una solicitud propia y abierta", async () => {
    const certificate = (await issue()).json().certificate;
    const { session, requestId } = await applicantWithRequest();
    expect((await send(session, "PUT", `/api/v1/marketplace/requests/${requestId}/certificate`, { code: "AAAAAAAAAAAA" })).statusCode).toBe(422);
    expect((await send(session, "PUT", `/api/v1/marketplace/requests/${requestId}/certificate`, { code: "corto" })).statusCode).toBe(400);
    await send(owner, "POST", `/api/v1/certificates/${certificate.id}/revoke`);
    expect((await send(session, "PUT", `/api/v1/marketplace/requests/${requestId}/certificate`, { code: certificate.code })).statusCode).toBe(422);

    const fresh = (await issue()).json().certificate;
    const intruder = await applicantWithRequest("99111111").catch(() => null);
    expect(intruder).not.toBeNull();
    expect((await send(intruder!.session, "PUT", `/api/v1/marketplace/requests/${requestId}/certificate`, { code: fresh.code })).statusCode).toBe(404);
    // Con la solicitud cerrada ya no se cambia.
    await send(session, "POST", `/api/v1/marketplace/requests/${requestId}/cancel`);
    expect((await send(session, "PUT", `/api/v1/marketplace/requests/${requestId}/certificate`, { code: fresh.code })).statusCode).toBe(409);
    // Un prestamista no adjunta constancias: eso es de quien pide crédito.
    expect((await send(owner, "PUT", `/api/v1/marketplace/requests/${requestId}/certificate`, { code: fresh.code })).statusCode).toBe(403);
  });
});
