import { MODULE_KEYS } from "@app/contracts";
import { Money } from "@app/domain";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryServices } from "../testing/memory-services";
import { RecordingMailer } from "../testing/recording-mailer";
import { buildApp } from "./app";
import { SESSION_COOKIE } from "./security";

const PLATFORM_ORG = "01900000-0000-7000-8000-0000000000a1";
const PASSWORD = "una-clave-larga-123";
const NEW_PASSWORD = "otra-clave-nueva-456";

let system: ReturnType<typeof createMemoryServices>;
let mailer: RecordingMailer;
let app: FastifyInstance;
let admin: string;

const send = (session: string | null, method: "GET" | "POST" | "PUT", url: string, payload?: unknown): Promise<LightMyRequestResponse> =>
  app.inject({ method, url, payload: payload as object, cookies: session ? { [SESSION_COOKIE]: session } : undefined });

const login = (loginName: string, password: string, organization?: string) =>
  app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { login: loginName, password, organization } });

async function sessionOf(loginName: string, password: string, organization?: string): Promise<string> {
  const response = await login(loginName, password, organization);
  expect(response.statusCode, response.body).toBe(200);
  return response.cookies.find((cookie) => cookie.name === SESSION_COOKIE)!.value;
}

async function start(withMailer: boolean) {
  mailer = new RecordingMailer();
  system = createMemoryServices({ today: "2026-12-05", requireFunds: true, mailer: withMailer ? mailer : undefined });
  app = await buildApp(system.services, { loginRateLimitPerMinute: 1000, globalRateLimitPerMinute: 10_000 });
  await system.services.createUser.execute({ organizationId: PLATFORM_ORG, role: "PLATFORM_ADMIN", fullName: "Admin Plataforma", email: "admin@plataforma.test", password: PASSWORD });
  admin = await sessionOf("admin@plataforma.test", PASSWORD);
}

async function createLender(name: string, email: string) {
  const created = await app.inject({
    method: "POST",
    url: "/api/v1/public/lender-applications",
    payload: { businessName: name, ownerName: "Dueña Prueba", email, phone: "99000000", department: "Copán", acceptTerms: true },
  });
  const lender = (await send(admin, "POST", `/api/v1/platform/applications/${created.json().id}/verify`)).json().lender as { organizationId: string; slug: string; temporaryPassword: string };
  const session = await sessionOf(email, lender.temporaryPassword);
  const me = (await send(session, "GET", "/api/v1/auth/me")).json().user;
  await system.services.recordCapitalMovement.execute({ organizationId: lender.organizationId, actorId: me.id }, { type: "CONTRIBUTION", amount: Money.fromLempiras("200000"), method: "CASH" });
  return { session, password: lender.temporaryPassword, email, organizationId: lender.organizationId, slug: lender.slug };
}

async function registerApplicant(phone = "99887766") {
  const response = await app.inject({ method: "POST", url: "/api/v1/public/applicants", payload: { fullName: "Juan Pérez", phone, password: PASSWORD, acceptTerms: true } });
  expect(response.statusCode, response.body).toBe(201);
  return { id: response.json().id as string, session: await sessionOf(phone, PASSWORD, "plataforma") };
}

/** El enlace del correo lleva el código después de «#». */
const tokenOf = (text: string): string => /\/restablecer#([\w-]+)/.exec(text)![1]!;
const codeOf = (text: string): string => /\b(\d{6})\b/.exec(text)![1]!;

async function verifyEmail(session: string, email: string) {
  expect((await send(session, "POST", "/api/v1/account/email/code", { email })).statusCode).toBe(202);
  const verified = await send(session, "POST", "/api/v1/account/email/verify", { code: codeOf(mailer.last(email)!.text) });
  expect(verified.statusCode, verified.body).toBe(200);
}

afterEach(async () => {
  await app.close();
});

describe("sin proveedor de correo", () => {
  beforeEach(() => start(false));

  it("todo sigue igual: la web sabe que no hay correo y las funciones de correo lo dicen claro", async () => {
    expect((await send(null, "GET", "/api/v1/public/features")).json()).toEqual({ features: { email: false } });
    expect((await send(null, "POST", "/api/v1/auth/password-reset", { email: "admin@plataforma.test" })).statusCode).toBe(409);
    expect((await send(admin, "POST", "/api/v1/account/email/code", { email: "otro@ejemplo.com" })).statusCode).toBe(409);
    expect((await send(admin, "GET", "/api/v1/account/email")).json().account).toEqual({ email: "admin@plataforma.test", verified: false, notifications: true, mailEnabled: false });
  });
});

describe("recuperar la contraseña por correo", () => {
  beforeEach(() => start(true));

  it("envía un enlace de un solo uso; con él se elige una contraseña nueva, se cierran las sesiones y queda en la bitácora", async () => {
    const lender = await createLender("Créditos Uno", "duena@ejemplo.com");
    expect((await send(null, "GET", "/api/v1/public/features")).json()).toEqual({ features: { email: true } });

    const requested = await send(null, "POST", "/api/v1/auth/password-reset", { email: "  Duena@Ejemplo.com " });
    expect(requested.statusCode).toBe(202);
    const mail = mailer.last("duena@ejemplo.com")!;
    expect(mail.subject).toContain("contraseña");
    expect(mail.html).toContain("http://localhost:3000/restablecer#");
    const token = tokenOf(mail.text);

    // Una contraseña rechazada no gasta el enlace.
    expect((await send(null, "POST", "/api/v1/auth/password-reset/confirm", { token, newPassword: "1234567890" })).statusCode).toBe(422);
    const confirmed = await send(null, "POST", "/api/v1/auth/password-reset/confirm", { token, newPassword: NEW_PASSWORD });
    expect(confirmed.statusCode, confirmed.body).toBe(200);

    expect((await send(lender.session, "GET", "/api/v1/auth/me")).statusCode).toBe(401);
    expect((await login("duena@ejemplo.com", lender.password)).statusCode).toBe(401);
    const session = await sessionOf("duena@ejemplo.com", NEW_PASSWORD);
    expect((await send(null, "POST", "/api/v1/auth/password-reset/confirm", { token, newPassword: "y-otra-clave-789" })).statusCode).toBe(422);

    // El enlace llegó a ese correo: queda comprobado. Y se avisa del cambio.
    expect((await send(session, "GET", "/api/v1/account/email")).json().account).toMatchObject({ verified: true, notifications: true, mailEnabled: true });
    expect(mailer.last("duena@ejemplo.com")!.subject).toBe("Tu contraseña de CrediSmart cambió");
    const me = (await system.users.findByLogin({ email: "duena@ejemplo.com" }))!;
    const audit = await system.harness.repositories.audit.recordsOf(me.organizationId);
    expect(audit.find((record) => record.action === "PASSWORD_RESET_BY_EMAIL")).toMatchObject({ entity: "user", entityId: me.id });
    expect(JSON.stringify(audit)).not.toContain(token);
  });

  it("responde igual si el correo no existe, y no envía nada", async () => {
    const response = await send(null, "POST", "/api/v1/auth/password-reset", { email: "nadie@ejemplo.com" });
    expect(response.statusCode).toBe(202);
    expect(response.json()).toEqual({ ok: true });
    expect(mailer.sent).toEqual([]);
  });

  it("el enlace vence a los 30 minutos y un enlace nuevo deja sin efecto el anterior", async () => {
    await send(null, "POST", "/api/v1/auth/password-reset", { email: "admin@plataforma.test" });
    const first = tokenOf(mailer.last("admin@plataforma.test")!.text);
    await send(null, "POST", "/api/v1/auth/password-reset", { email: "admin@plataforma.test" });
    const second = tokenOf(mailer.last("admin@plataforma.test")!.text);

    expect((await send(null, "POST", "/api/v1/auth/password-reset/confirm", { token: first, newPassword: NEW_PASSWORD })).statusCode).toBe(422);
    system.instants.advanceMinutes(31);
    const expired = await send(null, "POST", "/api/v1/auth/password-reset/confirm", { token: second, newPassword: NEW_PASSWORD });
    expect(expired.statusCode).toBe(422);
    expect(expired.json().error.message).toContain("venció");
  });

  it("una cuenta desactivada no recibe enlace", async () => {
    const applicant = await registerApplicant();
    await verifyEmail(applicant.session, "juan@ejemplo.com");
    await send(admin, "POST", `/api/v1/platform/accounts/${applicant.id}/suspend`);
    const before = mailer.sent.length;

    expect((await send(null, "POST", "/api/v1/auth/password-reset", { email: "juan@ejemplo.com" })).statusCode).toBe(202);
    expect(mailer.sent).toHaveLength(before);
  });
});

describe("el correo de mi cuenta y los avisos por correo", () => {
  beforeEach(() => start(true));

  it("un solicitante agrega su correo con un código; desde entonces puede entrar con él y recuperar su contraseña", async () => {
    const applicant = await registerApplicant();
    expect((await send(applicant.session, "GET", "/api/v1/account/email")).json().account).toEqual({ email: null, verified: false, notifications: true, mailEnabled: true });

    expect((await send(applicant.session, "POST", "/api/v1/account/email/code", { email: "Juan@Ejemplo.com" })).statusCode).toBe(202);
    const code = codeOf(mailer.last("juan@ejemplo.com")!.text);
    const wrong = code === "000000" ? "111111" : "000000";
    expect((await send(applicant.session, "POST", "/api/v1/account/email/verify", { code: wrong })).statusCode).toBe(422);
    const verified = await send(applicant.session, "POST", "/api/v1/account/email/verify", { code });

    expect(verified.statusCode, verified.body).toBe(200);
    expect(verified.json().account).toMatchObject({ email: "juan@ejemplo.com", verified: true });
    expect((await login("juan@ejemplo.com", PASSWORD)).statusCode).toBe(200);
    expect((await send(null, "POST", "/api/v1/auth/password-reset", { email: "juan@ejemplo.com" })).statusCode).toBe(202);
    expect(mailer.last("juan@ejemplo.com")!.text).toContain("/restablecer#");
  });

  it("el código vence, admite 5 intentos y no sirve para un correo que ya usa otra cuenta", async () => {
    const applicant = await registerApplicant();
    await send(applicant.session, "POST", "/api/v1/account/email/code", { email: "juan@ejemplo.com" });
    const code = codeOf(mailer.last("juan@ejemplo.com")!.text);
    const wrong = code === "000000" ? "111111" : "000000";
    for (let attempt = 0; attempt < 5; attempt++) {
      await send(applicant.session, "POST", "/api/v1/account/email/verify", { code: wrong });
    }
    const blocked = await send(applicant.session, "POST", "/api/v1/account/email/verify", { code });
    expect(blocked.statusCode).toBe(422);
    expect(blocked.json().error.message).toContain("Demasiados intentos");

    await send(applicant.session, "POST", "/api/v1/account/email/code", { email: "juan@ejemplo.com" });
    system.instants.advanceMinutes(16);
    expect((await send(applicant.session, "POST", "/api/v1/account/email/verify", { code: codeOf(mailer.last("juan@ejemplo.com")!.text) })).statusCode).toBe(422);

    expect((await send(applicant.session, "POST", "/api/v1/account/email/code", { email: "admin@plataforma.test" })).statusCode).toBe(409);
    expect((await send(applicant.session, "POST", "/api/v1/account/email/code", { email: "no-es-correo" })).statusCode).toBe(422);
  });

  it("si el proveedor no acepta el correo, se dice", async () => {
    const applicant = await registerApplicant();
    mailer.failing = true;
    const response = await send(applicant.session, "POST", "/api/v1/account/email/code", { email: "juan@ejemplo.com" });
    expect(response.statusCode).toBe(409);
    expect(response.json().error.message).toContain("No se pudo enviar");
  });

  it("cada aviso de la campana llega también por correo a quien lo comprobó, y se puede apagar", async () => {
    const lender = await createLender("Créditos Uno", "duena@ejemplo.com");
    const applicant = await registerApplicant();
    await verifyEmail(applicant.session, "juan@ejemplo.com");
    // La dueña no comprobó su correo: no recibe copias (solo la campana).
    const published = await send(applicant.session, "POST", "/api/v1/marketplace/requests", {
      amountCents: 1_500_000,
      installments: 6,
      paymentFrequency: "BIWEEKLY",
      purpose: "Capital <b>de trabajo</b>",
      department: "Copán",
      municipality: "Santa Rita",
      consent: true,
    });
    expect(published.statusCode, published.body).toBe(201);
    expect(mailer.to("duena@ejemplo.com")).toEqual([]);

    await send(lender.session, "POST", `/api/v1/marketplace/lender/requests/${published.json().id}/offers`, { rateBp: 500, ratePeriod: "MONTHLY", interestMethod: "FLAT", installments: 6, paymentFrequency: "BIWEEKLY" });
    const copy = mailer.last("juan@ejemplo.com")!;
    expect(copy.subject).toMatch(/oferta/i);
    expect(copy.html).toContain("http://localhost:3000/mercado");
    expect(copy.text).toContain("Puedes apagarlos");

    const off = await send(applicant.session, "PUT", "/api/v1/account/email/notifications", { enabled: false });
    expect(off.json().account.notifications).toBe(false);
    const before = mailer.sent.length;
    await send(lender.session, "POST", `/api/v1/marketplace/lender/offers/${(await send(lender.session, "GET", "/api/v1/marketplace/lender/requests")).json().requests[0].myOffer.id}/withdraw`);
    await send(lender.session, "POST", `/api/v1/marketplace/lender/requests/${published.json().id}/offers`, { rateBp: 450, ratePeriod: "MONTHLY", interestMethod: "FLAT", installments: 6, paymentFrequency: "BIWEEKLY" });
    expect(mailer.sent).toHaveLength(before);
  });

  it("no se encienden los avisos por correo sin un correo comprobado", async () => {
    const applicant = await registerApplicant();
    expect((await send(applicant.session, "PUT", "/api/v1/account/email/notifications", { enabled: true })).statusCode).toBe(422);
    expect((await send(null, "GET", "/api/v1/account/email")).statusCode).toBe(401);
  });
});

describe("los correos a la clientela de un negocio salen a nombre del negocio", () => {
  beforeEach(() => start(true));

  /** Un cliente del negocio con acceso al portal y su correo. */
  async function clientOf(lender: Awaited<ReturnType<typeof createLender>>, email: string) {
    const created = await send(lender.session, "POST", "/api/v1/borrowers", { fullName: "Rosa Martínez", nationalId: "0401-1990-00123", phone: "9911-2233", privacyConsent: true });
    expect(created.statusCode, created.body).toBe(201);
    const access = (await send(lender.session, "POST", `/api/v1/borrowers/${created.json().borrower.id}/portal-access`, { email })).json() as { login: string; temporaryPassword: string };
    return sessionOf(access.login, access.temporaryPassword, lender.slug);
  }

  it("el cliente recibe sus correos de «Juan Créditos (vía CrediSmart)»; el personal, de CrediSmart", async () => {
    const lender = await createLender("Inversiones Mejía S. de R.L.", "duena@ejemplo.com");
    expect((await send(lender.session, "PUT", "/api/v1/business/display-name", { displayName: "Juan Créditos" })).statusCode).toBe(200);
    const client = await clientOf(lender, "rosa@ejemplo.com");

    expect((await send(client, "POST", "/api/v1/account/email/code", { email: "rosa@ejemplo.com" })).statusCode).toBe(202);
    const code = mailer.last("rosa@ejemplo.com")!;
    expect(code.senderName).toBe("Juan Créditos");
    expect(code.subject).toMatch(/^Tu código de Juan Créditos: \d{6}$/);
    expect(code.html).toContain("Juan Créditos <span");
    expect(code.html).toContain("Con tecnología de CrediSmart");
    expect(code.text).toContain("Juan Créditos · Con tecnología de CrediSmart");

    expect((await send(null, "POST", "/api/v1/auth/password-reset", { email: "rosa@ejemplo.com" })).statusCode).toBe(202);
    await vi.waitFor(() => expect(mailer.last("rosa@ejemplo.com")!.subject).toBe("Elige una contraseña nueva para Juan Créditos"));
    expect(mailer.last("rosa@ejemplo.com")!.senderName).toBe("Juan Créditos");

    // La dueña es clienta de CrediSmart, no de su propio negocio: a ella le escribe CrediSmart.
    await send(null, "POST", "/api/v1/auth/password-reset", { email: "duena@ejemplo.com" });
    await vi.waitFor(() => expect(mailer.last("duena@ejemplo.com")).toBeDefined());
    expect(mailer.last("duena@ejemplo.com")!).toMatchObject({ senderName: null, subject: "Elige una contraseña nueva para CrediSmart" });
  });

  it("sin el módulo de marca propia, el correo lleva el nombre legal del negocio", async () => {
    const lender = await createLender("Inversiones Mejía S. de R.L.", "duena@ejemplo.com");
    await send(lender.session, "PUT", "/api/v1/business/display-name", { displayName: "Juan Créditos" });
    const client = await clientOf(lender, "rosa@ejemplo.com");
    const withoutBranding = MODULE_KEYS.filter((module) => module !== "BRANDING");
    expect((await send(admin, "PUT", `/api/v1/platform/organizations/${lender.organizationId}/modules`, { enabled: withoutBranding })).statusCode).toBe(200);

    await send(client, "POST", "/api/v1/account/email/code", { email: "rosa@ejemplo.com" });
    expect(mailer.last("rosa@ejemplo.com")!.senderName).toBe("Inversiones Mejía S. de R.L.");
  });
});
