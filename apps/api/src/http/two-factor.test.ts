import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { stepAt, totpCode } from "../modules/identity/application/totp";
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

const login = (loginName: string, password = PASSWORD) => app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { login: loginName, password } });
const cookieOf = (response: LightMyRequestResponse): string | undefined => response.cookies.find((cookie) => cookie.name === SESSION_COOKIE)?.value;

async function sessionOf(loginName: string, password = PASSWORD): Promise<string> {
  const response = await login(loginName, password);
  expect(response.statusCode, response.body).toBe(200);
  const session = cookieOf(response);
  expect(session, "la sesión debía crearse").toBeTruthy();
  return session!;
}

/** El código que mostraría la app autenticadora en este momento. */
const appCode = (secret: string): string => totpCode(secret, stepAt(system.instants.now()));
/** Pasa al siguiente periodo de 30 segundos: un código ya usado no se repite. */
const nextStep = (): void => system.instants.advanceMinutes(1);

async function start() {
  system = createMemoryServices({ today: "2026-12-05", twoFactorEnforced: true });
  app = await buildApp(system.services, { loginRateLimitPerMinute: 1000, globalRateLimitPerMinute: 10_000 });
  admin = "";
  await system.services.createUser.execute({ organizationId: PLATFORM_ORG, role: "PLATFORM_ADMIN", fullName: "Admin Plataforma", email: "admin@plataforma.test", password: PASSWORD });
}

/** Activa la verificación en dos pasos de una sesión; devuelve el secreto de la app y los códigos de respaldo. */
async function enable(session: string): Promise<{ secret: string; backupCodes: string[] }> {
  const setup = await send(session, "POST", "/api/v1/account/two-factor/setup");
  expect(setup.statusCode, setup.body).toBe(200);
  const secret = setup.json().setup.secret as string;
  const confirmed = await send(session, "POST", "/api/v1/account/two-factor/confirm", { code: appCode(secret) });
  expect(confirmed.statusCode, confirmed.body).toBe(200);
  nextStep();
  return { secret, backupCodes: confirmed.json().backupCodes as string[] };
}

/** Inicia sesión en dos pasos: contraseña, reto y código. */
async function loginWithCode(person: { email: string; password: string }, code: string) {
  const first = await login(person.email, person.password);
  expect(first.json().twoFactorRequired, first.body).toBe(true);
  return app.inject({ method: "POST", url: "/api/v1/auth/login/two-factor", payload: { challenge: first.json().challenge, code } });
}

async function createOwner(email = "duena@prestamos.test") {
  // El administrador de plataforma también debe activarla antes de poder verificar prestamistas.
  if (!admin) {
    admin = await sessionOf("admin@plataforma.test");
    await enable(admin);
  }
  const created = await app.inject({
    method: "POST",
    url: "/api/v1/public/lender-applications",
    payload: { businessName: "Prestamos Prueba", ownerName: "Dueña Prueba", email, phone: "99000000", department: "Copán", acceptTerms: true },
  });
  const verified = await send(admin, "POST", `/api/v1/platform/applications/${created.json().id}/verify`);
  expect(verified.statusCode, verified.body).toBe(200);
  const lender = verified.json().lender as { organizationId: string; temporaryPassword: string };
  // El plan de prueba permite un solo usuario: se le da uno con equipo.
  await send(admin, "POST", `/api/v1/platform/organizations/${lender.organizationId}/plan`, { plan: "BASICO" });
  return { session: await sessionOf(email, lender.temporaryPassword), password: lender.temporaryPassword, organizationId: lender.organizationId, email };
}

afterEach(async () => {
  await app.close();
});
beforeEach(start);

describe("activar la verificación en dos pasos", () => {
  it("se configura con la app: secreto, primer código y diez códigos de respaldo que se muestran una vez", async () => {
    const owner = await createOwner();
    expect((await send(owner.session, "GET", "/api/v1/account/two-factor")).json().twoFactor).toEqual({ enabled: false, required: false, backupCodesLeft: 0 });

    const setup = (await send(owner.session, "POST", "/api/v1/account/two-factor/setup")).json().setup;
    expect(setup.secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(setup.otpauthUri).toContain(`secret=${setup.secret}`);
    expect(setup.otpauthUri).toContain(encodeURIComponent(owner.email));

    const wrong = await send(owner.session, "POST", "/api/v1/account/two-factor/confirm", { code: "000000" });
    expect(wrong.statusCode).toBe(422);
    expect((await send(owner.session, "GET", "/api/v1/account/two-factor")).json().twoFactor.enabled).toBe(false);

    const confirmed = await send(owner.session, "POST", "/api/v1/account/two-factor/confirm", { code: appCode(setup.secret) });
    expect(confirmed.statusCode, confirmed.body).toBe(200);
    expect(confirmed.json().backupCodes).toHaveLength(10);
    expect(new Set(confirmed.json().backupCodes).size).toBe(10);
    expect((await send(owner.session, "GET", "/api/v1/account/two-factor")).json().twoFactor).toEqual({ enabled: true, required: false, backupCodesLeft: 10 });

    const audit = await system.harness.repositories.audit.recordsOf(owner.organizationId);
    expect(audit.some((record) => record.action === "TWO_FACTOR_ENABLED")).toBe(true);
  });

  it("no se puede confirmar sin haber pedido la configuración, ni configurarla dos veces", async () => {
    const owner = await createOwner();
    expect((await send(owner.session, "POST", "/api/v1/account/two-factor/confirm", { code: "123456" })).statusCode).toBe(422);
    const { secret } = await enable(owner.session);
    expect((await send(owner.session, "POST", "/api/v1/account/two-factor/setup")).statusCode).toBe(409);
    expect((await send(owner.session, "POST", "/api/v1/account/two-factor/confirm", { code: appCode(secret) })).statusCode).toBe(409);
  });

  it("pedir la configuración otra vez antes de confirmar cambia el secreto: el anterior ya no sirve", async () => {
    const owner = await createOwner();
    const first = (await send(owner.session, "POST", "/api/v1/account/two-factor/setup")).json().setup.secret as string;
    const second = (await send(owner.session, "POST", "/api/v1/account/two-factor/setup")).json().setup.secret as string;
    expect(second).not.toBe(first);
    expect((await send(owner.session, "POST", "/api/v1/account/two-factor/confirm", { code: appCode(first) })).statusCode).toBe(422);
    expect((await send(owner.session, "POST", "/api/v1/account/two-factor/confirm", { code: appCode(second) })).statusCode).toBe(200);
  });

  it("al activarla se cierran las demás sesiones abiertas", async () => {
    const owner = await createOwner();
    const other = await sessionOf(owner.email, owner.password);
    await enable(owner.session);
    expect((await send(owner.session, "GET", "/api/v1/auth/me")).statusCode).toBe(200);
    expect((await send(other, "GET", "/api/v1/auth/me")).statusCode).toBe(401);
  });
});

describe("iniciar sesión con dos pasos", () => {
  it("la contraseña sola no da sesión: devuelve un reto, y el código de la app lo convierte en sesión", async () => {
    const owner = await createOwner();
    const { secret } = await enable(owner.session);

    const first = await login(owner.email, owner.password);
    expect(first.statusCode).toBe(200);
    expect(first.json()).toMatchObject({ twoFactorRequired: true });
    expect(first.json().user).toBeUndefined();
    expect(cookieOf(first)).toBeUndefined();

    const done = await app.inject({ method: "POST", url: "/api/v1/auth/login/two-factor", payload: { challenge: first.json().challenge, code: appCode(secret) } });
    expect(done.statusCode, done.body).toBe(200);
    expect(done.json().user.fullName).toBe("Dueña Prueba");
    expect((await send(cookieOf(done)!, "GET", "/api/v1/auth/me")).statusCode).toBe(200);
  });

  it("un código equivocado no da sesión; un reto sirve una sola vez", async () => {
    const owner = await createOwner();
    const { secret } = await enable(owner.session);
    const challenge = (await login(owner.email, owner.password)).json().challenge as string;
    const complete = (code: string) => app.inject({ method: "POST", url: "/api/v1/auth/login/two-factor", payload: { challenge, code } });

    expect((await complete("000000")).statusCode).toBe(401);
    expect((await complete(appCode(secret))).statusCode).toBe(200);
    nextStep();
    expect((await complete(appCode(secret))).statusCode).toBe(401);
  });

  it("el mismo código de la app no sirve dos veces, aunque el reto sea otro", async () => {
    const owner = await createOwner();
    const { secret } = await enable(owner.session);
    const code = appCode(secret);
    expect((await loginWithCode(owner, code)).statusCode).toBe(200);
    expect((await loginWithCode(owner, code)).statusCode).toBe(401);
    nextStep();
    expect((await loginWithCode(owner, appCode(secret))).statusCode).toBe(200);
  });

  it("acepta el código del periodo anterior (reloj del teléfono algo atrasado), pero no uno viejo", async () => {
    const owner = await createOwner();
    const { secret } = await enable(owner.session);
    const late = totpCode(secret, stepAt(system.instants.now()) - 1);
    expect((await loginWithCode(owner, late)).statusCode).toBe(200);
    nextStep();
    const tooOld = totpCode(secret, stepAt(system.instants.now()) - 3);
    expect((await loginWithCode(owner, tooOld)).statusCode).toBe(401);
  });

  it("los códigos de respaldo sirven una sola vez cada uno, con o sin guion, y quedan en la bitácora", async () => {
    const owner = await createOwner();
    const { backupCodes } = await enable(owner.session);
    const written = backupCodes[0]!.replace("-", "").toLowerCase();

    expect((await loginWithCode(owner, written)).statusCode).toBe(200);
    expect((await loginWithCode(owner, backupCodes[0]!)).statusCode).toBe(401);
    expect((await loginWithCode(owner, backupCodes[1]!)).statusCode).toBe(200);

    const session = await sessionOfWithCode(owner, backupCodes[2]!);
    expect((await send(session, "GET", "/api/v1/account/two-factor")).json().twoFactor.backupCodesLeft).toBe(7);
    const used = (await system.harness.repositories.audit.recordsOf(owner.organizationId)).filter((record) => record.action === "TWO_FACTOR_BACKUP_CODE_USED");
    expect(used).toHaveLength(3);
    expect(used[0]!.details).toEqual({ codesLeft: 9 });
  });

  it("los intentos equivocados bloquean la cuenta como los de la contraseña", async () => {
    const owner = await createOwner();
    const { secret } = await enable(owner.session);
    const challenge = (await login(owner.email, owner.password)).json().challenge as string;
    const complete = (code: string) => app.inject({ method: "POST", url: "/api/v1/auth/login/two-factor", payload: { challenge, code } });

    for (let attempt = 0; attempt < 4; attempt += 1) {
      expect((await complete("111111")).statusCode).toBe(401);
    }
    expect((await complete("111111")).statusCode).toBe(423);
    // Ni el código correcto ni una contraseña nueva abren la cuenta mientras esté bloqueada.
    expect((await complete(appCode(secret))).statusCode).toBe(401);
    expect((await login(owner.email, owner.password)).statusCode).toBe(423);
  });

  it("un reto vencido o inventado no sirve", async () => {
    const owner = await createOwner();
    const { secret } = await enable(owner.session);
    const challenge = (await login(owner.email, owner.password)).json().challenge as string;
    system.instants.advanceMinutes(6);
    const expired = await app.inject({ method: "POST", url: "/api/v1/auth/login/two-factor", payload: { challenge, code: appCode(secret) } });
    expect(expired.statusCode).toBe(401);
    const invented = await app.inject({ method: "POST", url: "/api/v1/auth/login/two-factor", payload: { challenge: "x".repeat(43), code: appCode(secret) } });
    expect(invented.statusCode).toBe(401);
  });

  it("una cuenta sin dos pasos sigue entrando solo con la contraseña", async () => {
    const owner = await createOwner();
    expect(owner.session).toBeTruthy();
    expect((await sessionOf(owner.email, owner.password)).length).toBeGreaterThan(10);
  });
});

async function sessionOfWithCode(person: { email: string; password: string }, code: string): Promise<string> {
  const response = await loginWithCode(person, code);
  expect(response.statusCode, response.body).toBe(200);
  return cookieOf(response)!;
}

describe("desactivarla y renovar los códigos de respaldo", () => {
  it("desactivarla pide la contraseña y un código; con ellos vuelve a entrar solo con la contraseña", async () => {
    const owner = await createOwner();
    const { secret } = await enable(owner.session);

    expect((await send(owner.session, "POST", "/api/v1/account/two-factor/disable", { password: "equivocada-12345", code: appCode(secret) })).statusCode).toBe(422);
    expect((await send(owner.session, "POST", "/api/v1/account/two-factor/disable", { password: owner.password, code: "000000" })).statusCode).toBe(422);
    expect((await send(owner.session, "GET", "/api/v1/account/two-factor")).json().twoFactor.enabled).toBe(true);

    expect((await send(owner.session, "POST", "/api/v1/account/two-factor/disable", { password: owner.password, code: appCode(secret) })).statusCode).toBe(200);
    expect((await send(owner.session, "GET", "/api/v1/account/two-factor")).json().twoFactor.enabled).toBe(false);
    expect((await sessionOf(owner.email, owner.password)).length).toBeGreaterThan(10);
    const audit = await system.harness.repositories.audit.recordsOf(owner.organizationId);
    expect(audit.some((record) => record.action === "TWO_FACTOR_DISABLED")).toBe(true);
  });

  it("se puede desactivar con un código de respaldo, y desactivar sin tenerla activa da conflicto", async () => {
    const owner = await createOwner();
    expect((await send(owner.session, "POST", "/api/v1/account/two-factor/disable", { password: owner.password, code: "123456" })).statusCode).toBe(409);
    const { backupCodes } = await enable(owner.session);
    expect((await send(owner.session, "POST", "/api/v1/account/two-factor/disable", { password: owner.password, code: backupCodes[0] })).statusCode).toBe(200);
  });

  it("los códigos de respaldo nuevos reemplazan a los anteriores, y piden un código de la app (no uno de respaldo)", async () => {
    const owner = await createOwner();
    const { secret, backupCodes } = await enable(owner.session);

    expect((await send(owner.session, "POST", "/api/v1/account/two-factor/backup-codes", { code: backupCodes[0] })).statusCode).toBe(422);
    const renewed = await send(owner.session, "POST", "/api/v1/account/two-factor/backup-codes", { code: appCode(secret) });
    expect(renewed.statusCode, renewed.body).toBe(200);
    expect(renewed.json().backupCodes).toHaveLength(10);

    expect((await loginWithCode(owner, backupCodes[1]!)).statusCode).toBe(401);
    expect((await loginWithCode(owner, renewed.json().backupCodes[0])).statusCode).toBe(200);
  });
});

describe("obligatoria para el administrador de plataforma", () => {
  it("sin activarla solo puede ver su perfil y configurarla; todo lo demás se bloquea hasta que lo haga", async () => {
    admin = await sessionOf("admin@plataforma.test");
    const blocked = await send(admin, "GET", "/api/v1/platform/applications");
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().error.code).toBe("TWO_FACTOR_SETUP_REQUIRED");
    expect((await send(admin, "GET", "/api/v1/notifications")).json().error.code).toBe("TWO_FACTOR_SETUP_REQUIRED");

    expect((await send(admin, "GET", "/api/v1/auth/me")).statusCode).toBe(200);
    expect((await send(admin, "GET", "/api/v1/account/two-factor")).json().twoFactor).toEqual({ enabled: false, required: true, backupCodesLeft: 0 });

    await enable(admin);
    expect((await send(admin, "GET", "/api/v1/platform/applications")).statusCode).toBe(200);
  });

  it("no puede desactivarla, y los demás roles no están obligados", async () => {
    admin = await sessionOf("admin@plataforma.test");
    const { secret } = await enable(admin);
    const refused = await send(admin, "POST", "/api/v1/account/two-factor/disable", { password: PASSWORD, code: appCode(secret) });
    expect(refused.statusCode).toBe(409);
    expect(refused.json().error.message).toContain("obligatoria");

    const owner = await createOwner();
    expect((await send(owner.session, "GET", "/api/v1/account/two-factor")).json().twoFactor.required).toBe(false);
    expect((await send(owner.session, "GET", "/api/v1/dashboard")).statusCode).not.toBe(403);
  });

  it("cuando alguien le quita la verificación, tiene que configurarla de nuevo para seguir", async () => {
    const owner = await createOwner();
    const adminId = (await send(admin, "GET", "/api/v1/auth/me")).json().user.id as string;
    // Otro administrador (creado por la plataforma) le quita la suya.
    await system.services.createUser.execute({ organizationId: PLATFORM_ORG, role: "PLATFORM_ADMIN", fullName: "Segundo Admin", email: "admin2@plataforma.test", password: PASSWORD });
    const second = await sessionOf("admin2@plataforma.test");
    await enable(second);
    const reset = await send(second, "POST", `/api/v1/platform/accounts/${adminId}/two-factor/reset`);
    expect(reset.statusCode, reset.body).toBe(200);

    // Sus sesiones se cerraron y, al volver a entrar, ya no tiene dos pasos: todo bloqueado menos configurarla.
    expect((await send(admin, "GET", "/api/v1/auth/me")).statusCode).toBe(401);
    const again = await sessionOf("admin@plataforma.test");
    expect((await send(again, "GET", "/api/v1/platform/applications")).json().error.code).toBe("TWO_FACTOR_SETUP_REQUIRED");
    expect(owner.session).toBeTruthy();
  });
});

describe("quitarla a quien perdió su teléfono", () => {
  async function ownerWithCollector() {
    const owner = await createOwner();
    const created = await send(owner.session, "POST", "/api/v1/users", { role: "COLLECTOR", fullName: "Carlos Cobrador", email: "carlos@prestamos.test", password: PASSWORD });
    expect(created.statusCode, created.body).toBe(201);
    const collectorId = created.json().user.id as string;
    const collector = await sessionOf("carlos@prestamos.test");
    const { secret } = await enable(collector);
    return { owner, collector, collectorId, secret };
  }

  it("el dueño se la quita a alguien de su equipo: se cierran sus sesiones, entra solo con contraseña y queda en la bitácora", async () => {
    const { owner, collector, collectorId } = await ownerWithCollector();

    const listed = (await send(owner.session, "GET", "/api/v1/users")).json().users as Array<{ id: string; twoFactor: boolean }>;
    expect(listed.find((user) => user.id === collectorId)?.twoFactor).toBe(true);

    const reset = await send(owner.session, "POST", `/api/v1/users/${collectorId}/two-factor/reset`);
    expect(reset.statusCode, reset.body).toBe(200);
    expect((await send(collector, "GET", "/api/v1/auth/me")).statusCode).toBe(401);
    expect((await sessionOf("carlos@prestamos.test")).length).toBeGreaterThan(10);

    const after = (await send(owner.session, "GET", "/api/v1/users")).json().users as Array<{ id: string; twoFactor: boolean }>;
    expect(after.find((user) => user.id === collectorId)?.twoFactor).toBe(false);
    const record = (await system.harness.repositories.audit.recordsOf(owner.organizationId)).find((entry) => entry.action === "TWO_FACTOR_RESET");
    expect(record?.entityId).toBe(collectorId);
    expect(record?.details).toEqual({ role: "COLLECTOR", by: "OWNER" });
  });

  it("no aplica a uno mismo, ni a quien no la tiene, ni a personas de otro negocio", async () => {
    const { owner, collectorId } = await ownerWithCollector();
    const ownerId = (await send(owner.session, "GET", "/api/v1/auth/me")).json().user.id as string;
    expect((await send(owner.session, "POST", `/api/v1/users/${ownerId}/two-factor/reset`)).statusCode).toBe(422);
    expect((await send(owner.session, "POST", `/api/v1/users/${collectorId}/two-factor/reset`)).statusCode).toBe(200);
    expect((await send(owner.session, "POST", `/api/v1/users/${collectorId}/two-factor/reset`)).statusCode).toBe(409);

    const outsider = await app.inject({
      method: "POST",
      url: "/api/v1/public/lender-applications",
      payload: { businessName: "Otro Negocio", ownerName: "Otra Dueña", email: "otra@negocio.test", phone: "99111111", department: "Cortés", acceptTerms: true },
    });
    const otherLender = (await send(admin, "POST", `/api/v1/platform/applications/${outsider.json().id}/verify`)).json().lender as { temporaryPassword: string };
    const otherSession = await sessionOf("otra@negocio.test", otherLender.temporaryPassword);
    expect((await send(otherSession, "POST", `/api/v1/users/${collectorId}/two-factor/reset`)).statusCode).toBe(404);
  });

  it("un cobrador no puede quitársela a nadie", async () => {
    const { collector, collectorId } = await ownerWithCollector();
    expect((await send(collector, "POST", `/api/v1/users/${collectorId}/two-factor/reset`)).statusCode).toBe(403);
  });

  it("la plataforma se la quita a un dueño que perdió su teléfono y lo ve en la búsqueda de cuentas", async () => {
    const owner = await createOwner();
    await enable(owner.session);
    const found = (await send(admin, "GET", "/api/v1/platform/accounts?q=Dueña")).json().accounts as Array<{ id: string; twoFactor: boolean }>;
    expect(found).toHaveLength(1);
    expect(found[0]!.twoFactor).toBe(true);

    expect((await send(admin, "POST", `/api/v1/platform/accounts/${found[0]!.id}/two-factor/reset`)).statusCode).toBe(200);
    expect(((await send(admin, "GET", "/api/v1/platform/accounts?q=Dueña")).json().accounts as Array<{ twoFactor: boolean }>)[0]!.twoFactor).toBe(false);
    expect((await send(owner.session, "GET", "/api/v1/auth/me")).statusCode).toBe(401);
    expect((await sessionOf(owner.email, owner.password)).length).toBeGreaterThan(10);
    const record = (await system.harness.repositories.audit.recordsOf(PLATFORM_ORG)).find((entry) => entry.action === "TWO_FACTOR_RESET");
    expect(record?.details).toEqual({ role: "OWNER", by: "PLATFORM" });
  });
});
