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

async function login(loginName: string, password: string, organization?: string) {
  return app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { login: loginName, password, organization } });
}

async function sessionOf(loginName: string, password: string, organization?: string): Promise<string> {
  const response = await login(loginName, password, organization);
  expect(response.statusCode, response.body).toBe(200);
  return response.cookies.find((cookie) => cookie.name === SESSION_COOKIE)!.value;
}

async function createLender(name: string, email: string) {
  const created = await app.inject({
    method: "POST",
    url: "/api/v1/public/lender-applications",
    payload: { businessName: name, ownerName: "Dueño Prueba", email, phone: "99000000", department: "Copán", acceptTerms: true },
  });
  const verified = await send(admin, "POST", `/api/v1/platform/applications/${created.json().id}/verify`);
  const lender = verified.json().lender as { organizationId: string; temporaryPassword: string };
  const session = await sessionOf(email, lender.temporaryPassword);
  const me = (await send(session, "GET", "/api/v1/auth/me")).json().user;
  await system.services.recordCapitalMovement.execute({ organizationId: lender.organizationId, actorId: me.id }, { type: "CONTRIBUTION", amount: Money.fromLempiras("200000"), method: "CASH" });
  return { organizationId: lender.organizationId, session, ownerId: me.id as string, password: lender.temporaryPassword, email };
}

async function registerApplicant(phone = "99887766", name = "Juan Pérez") {
  const response = await app.inject({ method: "POST", url: "/api/v1/public/applicants", payload: { fullName: name, phone, password: PASSWORD, acceptTerms: true } });
  expect(response.statusCode, response.body).toBe(201);
  return { id: response.json().id as string, session: await sessionOf(phone, PASSWORD, "plataforma"), phone };
}

const requestBody = { amountCents: 1_500_000, installments: 6, paymentFrequency: "BIWEEKLY", purpose: "Capital", department: "Copán", municipality: "Santa Rita", consent: true };
const offerBody = { rateBp: 500, ratePeriod: "MONTHLY", interestMethod: "FLAT", installments: 6, paymentFrequency: "BIWEEKLY" };

beforeEach(async () => {
  system = createMemoryServices({ today: "2026-12-05", requireFunds: true });
  app = await buildApp(system.services, { loginRateLimitPerMinute: 1000, globalRateLimitPerMinute: 10_000 });
  await system.services.createUser.execute({ organizationId: PLATFORM_ORG, role: "PLATFORM_ADMIN", fullName: "Admin Plataforma", email: "admin@plataforma.test", password: PASSWORD });
  admin = await sessionOf("admin@plataforma.test", PASSWORD);
});

afterEach(async () => {
  await app.close();
});

describe("soporte de cuentas (administrador de plataforma)", () => {
  it("busca solicitantes y dueños por nombre, teléfono, correo o negocio, y nunca muestra a otros administradores ni al personal", async () => {
    const lender = await createLender("Créditos Uno", "uno@ejemplo.com");
    await registerApplicant("99887766", "Juan Pérez");
    await system.services.createUser.execute({ organizationId: lender.organizationId, role: "COLLECTOR", fullName: "Cobrador Juan", email: "cobrador@ejemplo.com", password: PASSWORD });

    const byName = (await send(admin, "GET", "/api/v1/platform/accounts?q=juan")).json().accounts as Array<{ fullName: string; role: string }>;
    const byPhone = (await send(admin, "GET", "/api/v1/platform/accounts?q=9988-77")).json().accounts;
    const byBusiness = (await send(admin, "GET", "/api/v1/platform/accounts?q=créditos uno")).json().accounts;
    const admins = (await send(admin, "GET", "/api/v1/platform/accounts?q=Admin Plataforma")).json().accounts;

    expect(byName.map((account) => account.fullName)).toEqual(["Juan Pérez"]);
    expect(byPhone).toHaveLength(1);
    expect(byBusiness).toMatchObject([{ role: "OWNER", fullName: "Dueño Prueba", organizationName: "Créditos Uno" }]);
    expect(admins).toEqual([]);
  });

  it("exige al menos 2 letras y solo lo puede usar el administrador de plataforma", async () => {
    const lender = await createLender("Créditos Uno", "uno@ejemplo.com");
    const applicant = await registerApplicant();

    expect((await send(admin, "GET", "/api/v1/platform/accounts?q=a")).statusCode).toBe(400);
    expect((await send(null, "GET", "/api/v1/platform/accounts?q=juan")).statusCode).toBe(401);
    for (const session of [lender.session, applicant.session]) {
      expect((await send(session, "GET", "/api/v1/platform/accounts?q=juan")).statusCode).toBe(403);
      expect((await send(session, "POST", `/api/v1/platform/accounts/${applicant.id}/reset-password`)).statusCode).toBe(403);
      expect((await send(session, "POST", `/api/v1/platform/accounts/${applicant.id}/suspend`)).statusCode).toBe(403);
    }
  });

  it("restablece la contraseña de un solicitante: la vieja y sus sesiones dejan de servir, la provisional entra y queda en la bitácora sin la contraseña", async () => {
    const applicant = await registerApplicant();

    const reset = await send(admin, "POST", `/api/v1/platform/accounts/${applicant.id}/reset-password`);
    expect(reset.statusCode).toBe(200);
    const { temporaryPassword, fullName } = reset.json().reset as { temporaryPassword: string; fullName: string };

    expect(fullName).toBe("Juan Pérez");
    expect(temporaryPassword.length).toBeGreaterThanOrEqual(10);
    expect((await send(applicant.session, "GET", "/api/v1/auth/me")).statusCode).toBe(401);
    expect((await login(applicant.phone, PASSWORD, "plataforma")).statusCode).toBe(401);
    expect((await login(applicant.phone, temporaryPassword, "plataforma")).statusCode).toBe(200);
    const audit = await system.harness.repositories.audit.recordsOf(PLATFORM_ORG);
    const entry = audit.find((record) => record.action === "ACCOUNT_PASSWORD_RESET");
    expect(entry).toMatchObject({ entity: "user", entityId: applicant.id });
    expect(JSON.stringify(audit)).not.toContain(temporaryPassword);
  });

  it("desbloquea una cuenta bloqueada por intentos fallidos al restablecerla", async () => {
    const applicant = await registerApplicant();
    for (let attempt = 0; attempt < 6; attempt++) {
      await login(applicant.phone, "mala-contraseña-1", "plataforma");
    }
    expect((await login(applicant.phone, PASSWORD, "plataforma")).statusCode).toBeGreaterThanOrEqual(401);

    const reset = (await send(admin, "POST", `/api/v1/platform/accounts/${applicant.id}/reset-password`)).json().reset;

    expect((await login(applicant.phone, reset.temporaryPassword, "plataforma")).statusCode).toBe(200);
  });

  it("restablece la contraseña del dueño de un prestamista, pero nunca la de otro administrador, la del personal ni la de un cliente", async () => {
    const lender = await createLender("Créditos Uno", "uno@ejemplo.com");
    const collector = await system.services.createUser.execute({ organizationId: lender.organizationId, role: "COLLECTOR", fullName: "Cobrador", email: "cobrador@ejemplo.com", password: PASSWORD });
    const otherAdmin = await system.services.createUser.execute({ organizationId: PLATFORM_ORG, role: "PLATFORM_ADMIN", fullName: "Otro Admin", email: "otro@plataforma.test", password: PASSWORD });

    const owner = await send(admin, "POST", `/api/v1/platform/accounts/${lender.ownerId}/reset-password`);
    expect(owner.statusCode).toBe(200);
    expect((await send(lender.session, "GET", "/api/v1/auth/me")).statusCode).toBe(401);
    expect((await login(lender.email, owner.json().reset.temporaryPassword)).statusCode).toBe(200);
    for (const id of [collector.id, otherAdmin.id, admin && (await send(admin, "GET", "/api/v1/auth/me")).json().user.id, "0190aaaa-0000-7000-8000-000000000000"]) {
      expect((await send(admin, "POST", `/api/v1/platform/accounts/${id}/reset-password`)).statusCode, id).toBe(404);
    }
  });

  it("no restablece una cuenta eliminada o suspendida (está inactiva)", async () => {
    const applicant = await registerApplicant();
    await send(admin, "POST", `/api/v1/platform/accounts/${applicant.id}/suspend`);

    expect((await send(admin, "POST", `/api/v1/platform/accounts/${applicant.id}/reset-password`)).statusCode).toBe(409);
  });
});

describe("moderar a un solicitante", () => {
  it("al suspenderlo no puede entrar, sus sesiones se cierran y su solicitud abierta deja de verse; al reactivarlo vuelve a entrar", async () => {
    const lender = await createLender("Créditos Uno", "uno@ejemplo.com");
    const applicant = await registerApplicant();
    await send(applicant.session, "POST", "/api/v1/marketplace/requests", requestBody);
    expect((await send(lender.session, "GET", "/api/v1/marketplace/lender/requests")).json().requests).toHaveLength(1);

    expect((await send(admin, "POST", `/api/v1/platform/accounts/${applicant.id}/suspend`)).statusCode).toBe(200);

    expect((await send(applicant.session, "GET", "/api/v1/auth/me")).statusCode).toBe(401);
    expect((await login(applicant.phone, PASSWORD, "plataforma")).statusCode).toBe(401);
    expect((await send(lender.session, "GET", "/api/v1/marketplace/lender/requests")).json().requests).toEqual([]);
    const listed = (await send(admin, "GET", "/api/v1/platform/accounts?q=juan")).json().accounts;
    expect(listed[0]).toMatchObject({ status: "DISABLED" });

    expect((await send(admin, "POST", `/api/v1/platform/accounts/${applicant.id}/reactivate`)).statusCode).toBe(200);
    expect((await login(applicant.phone, PASSWORD, "plataforma")).statusCode).toBe(200);
    const audit = await system.harness.repositories.audit.recordsOf(PLATFORM_ORG);
    expect(audit.map((record) => record.action)).toEqual(expect.arrayContaining(["APPLICANT_SUSPENDED", "APPLICANT_REACTIVATED"]));
  });

  it("solo aplica a solicitantes: no se suspende a un dueño por esta vía", async () => {
    const lender = await createLender("Créditos Uno", "uno@ejemplo.com");

    expect((await send(admin, "POST", `/api/v1/platform/accounts/${lender.ownerId}/suspend`)).statusCode).toBe(404);
  });
});

describe("mis datos: copia y eliminación (solicitante)", () => {
  it("descarga su copia: perfil, solicitudes con las ofertas recibidas y avisos, y nadie más puede pedirla", async () => {
    const lender = await createLender("Créditos Uno", "uno@ejemplo.com");
    const applicant = await registerApplicant();
    const requestId = (await send(applicant.session, "POST", "/api/v1/marketplace/requests", requestBody)).json().id;
    await send(lender.session, "POST", `/api/v1/marketplace/lender/requests/${requestId}/offers`, offerBody);

    const exported = await send(applicant.session, "GET", "/api/v1/marketplace/account/export");

    expect(exported.statusCode).toBe(200);
    const copy = exported.json();
    expect(copy.profile).toMatchObject({ id: applicant.id, fullName: "Juan Pérez", phone: "99887766" });
    expect(copy.requests).toHaveLength(1);
    expect(copy.requests[0].offers).toHaveLength(1);
    expect(copy.notifications.length).toBeGreaterThan(0);
    expect(JSON.stringify(copy)).not.toMatch(/password|hash/i);
    expect((await send(lender.session, "GET", "/api/v1/marketplace/account/export")).statusCode).toBe(403);
    expect((await send(null, "GET", "/api/v1/marketplace/account/export")).statusCode).toBe(401);
  });

  it("para eliminar su cuenta exige la contraseña; con una equivocada no se borra nada", async () => {
    const applicant = await registerApplicant();

    const wrong = await send(applicant.session, "POST", "/api/v1/marketplace/account/delete", { password: "equivocada-1234" });

    expect(wrong.statusCode).toBe(422);
    expect(wrong.json().error.message).toContain("contraseña");
    expect((await send(applicant.session, "GET", "/api/v1/auth/me")).statusCode).toBe(200);
    expect((await send(applicant.session, "POST", "/api/v1/marketplace/account/delete", {})).statusCode).toBe(400);
  });

  it("al eliminar su cuenta: se cancela su solicitud, se borran su nombre, teléfono y avisos, no puede volver a entrar y el teléfono queda libre", async () => {
    const lender = await createLender("Créditos Uno", "uno@ejemplo.com");
    const applicant = await registerApplicant();
    await send(applicant.session, "POST", "/api/v1/marketplace/requests", requestBody);

    const deleted = await send(applicant.session, "POST", "/api/v1/marketplace/account/delete", { password: PASSWORD });

    expect(deleted.statusCode).toBe(200);
    expect(deleted.cookies.find((cookie) => cookie.name === SESSION_COOKIE)?.value ?? "").toBe("");
    expect((await send(applicant.session, "GET", "/api/v1/auth/me")).statusCode).toBe(401);
    expect((await login(applicant.phone, PASSWORD, "plataforma")).statusCode).toBe(401);
    expect((await send(lender.session, "GET", "/api/v1/marketplace/lender/requests")).json().requests).toEqual([]);
    const record = system.users.records.get(applicant.id)!;
    expect(record).toMatchObject({ fullName: "Cuenta eliminada", phone: null, status: "DISABLED" });
    expect(record.email).toMatch(/@cuenta-eliminada\.invalid$/);
    expect([...system.market.notifications.values()].some((item) => item.userId === applicant.id)).toBe(false);
    expect((await send(admin, "GET", "/api/v1/platform/accounts?q=Juan")).json().accounts).toEqual([]);
    const again = await app.inject({ method: "POST", url: "/api/v1/public/applicants", payload: { fullName: "Juan Nuevo", phone: applicant.phone, password: PASSWORD, acceptTerms: true } });
    expect(again.statusCode).toBe(201);
    const audit = await system.harness.repositories.audit.recordsOf(PLATFORM_ORG);
    expect(audit.some((entry) => entry.action === "APPLICANT_ACCOUNT_DELETED" && entry.entityId === applicant.id)).toBe(true);
  });

  it("lo que ya entregó a un prestamista al elegir su oferta sigue siendo del prestamista", async () => {
    const lender = await createLender("Créditos Uno", "uno@ejemplo.com");
    const applicant = await registerApplicant();
    const requestId = (await send(applicant.session, "POST", "/api/v1/marketplace/requests", requestBody)).json().id;
    const offer = (await send(lender.session, "POST", `/api/v1/marketplace/lender/requests/${requestId}/offers`, offerBody)).json().offer;
    const accepted = await send(applicant.session, "POST", `/api/v1/marketplace/offers/${offer.id}/accept`, { nationalId: "0801-1990-12345", address: "Barrio El Centro", consentShare: true });
    expect(accepted.statusCode, accepted.body).toBe(200);

    await send(applicant.session, "POST", "/api/v1/marketplace/account/delete", { password: PASSWORD });

    const borrowers = (await send(lender.session, "GET", "/api/v1/borrowers")).json();
    expect(JSON.stringify(borrowers)).toContain("Juan Pérez");
  });
});
