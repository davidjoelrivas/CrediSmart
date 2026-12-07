import { Money } from "@app/domain";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMemoryServices } from "../testing/memory-services";
import { buildApp } from "./app";
import { SESSION_COOKIE } from "./security";

const PLATFORM_ORG = "01900000-0000-7000-8000-0000000000a1";
const PASSWORD = "una-clave-larga-123";
const terms = { principalCents: 1_000_000, rateBp: 500, ratePeriod: "MONTHLY", paymentFrequency: "BIWEEKLY", installments: 4, startDate: "2026-09-01" };

let system: ReturnType<typeof createMemoryServices>;
let app: FastifyInstance;
let admin: string;
let lenderA: { session: string; organizationId: string };
let lenderB: { session: string; organizationId: string };
let loanOfA: string;

const send = (session: string | null, method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: unknown): Promise<LightMyRequestResponse> =>
  app.inject({ method, url, payload: payload as object, cookies: session ? { [SESSION_COOKIE]: session } : undefined });

const withKey = (key: string | null, url: string, headers: Record<string, string> = {}): Promise<LightMyRequestResponse> =>
  app.inject({ method: "GET", url, headers: key ? { authorization: `Bearer ${key}`, ...headers } : headers });

async function sessionOf(login: string, password: string): Promise<string> {
  const response = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { login, password } });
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

async function newLoan(session: string, fullName: string, nationalId: string): Promise<{ borrowerId: string; loanId: string }> {
  const borrower = await send(session, "POST", "/api/v1/borrowers", { fullName, nationalId, phone: "98887766", address: "Barrio Abajo", privacyConsent: true });
  expect(borrower.statusCode, borrower.body).toBe(201);
  const borrowerId = borrower.json().borrower.id as string;
  const approved = await send(session, "POST", "/api/v1/loans", { borrowerId, terms, lateFee: { type: "PERCENT_OF_OVERDUE", rateBp: 500 }, graceDays: 2 });
  expect(approved.statusCode, approved.body).toBe(201);
  const loanId = approved.json().loan.id as string;
  await send(session, "POST", `/api/v1/loans/${loanId}/disburse`, { method: "CASH" });
  return { borrowerId, loanId };
}

const createKey = async (session = lenderA.session, name = "Contabilidad") => {
  const response = await send(session, "POST", "/api/v1/api-keys", { name });
  expect(response.statusCode, response.body).toBe(201);
  return response.json() as { apiKey: { id: string; prefix: string; name: string }; secret: string };
};

beforeEach(async () => {
  system = createMemoryServices({ today: "2026-12-05" });
  app = await buildApp(system.services, { loginRateLimitPerMinute: 1000, globalRateLimitPerMinute: 10_000 });
  await system.services.createUser.execute({ organizationId: PLATFORM_ORG, role: "PLATFORM_ADMIN", fullName: "Admin", email: "admin@plataforma.test", password: PASSWORD });
  admin = await sessionOf("admin@plataforma.test", PASSWORD);
  lenderA = await createLender("Créditos Uno", "uno@ejemplo.com");
  lenderB = await createLender("Créditos Dos", "dos@ejemplo.com");
  loanOfA = (await newLoan(lenderA.session, "María Fernanda López Pineda", "0801-1990-12345")).loanId;
  await newLoan(lenderB.session, "Pedro del Otro Negocio", "0801-1985-77777");
});

afterEach(async () => {
  await app.close();
});

describe("crear y revocar claves", () => {
  it("la clave se muestra completa una sola vez; la lista solo trae el nombre y el comienzo", async () => {
    const { apiKey, secret } = await createKey();
    expect(secret).toMatch(/^cs_live_[A-Za-z0-9_-]{32}$/);
    expect(apiKey).toMatchObject({ name: "Contabilidad", prefix: secret.slice(0, 12), lastUsedOn: null, revokedOn: null });
    const listed = await send(lenderA.session, "GET", "/api/v1/api-keys");
    expect(listed.json().apiKeys).toHaveLength(1);
    expect(listed.body).not.toContain(secret);
    expect(JSON.stringify(listed.json())).not.toMatch(/hash/i);
  });

  it("lo que se guarda es solo un resumen: ni en la base ni en la bitácora queda la clave", async () => {
    const { secret } = await createKey();
    const audit = await system.harness.repositories.audit.recordsOf(lenderA.organizationId);
    expect(JSON.stringify(audit)).not.toContain(secret);
    expect(audit.filter((record) => record.action === "API_KEY_CREATED")).toHaveLength(1);
    const stored = await system.apiKeyRepository.list(lenderA.organizationId);
    expect(JSON.stringify(stored)).not.toContain(secret);
    expect(stored[0]!.hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("pide un nombre y limita a 5 claves activas; revocar una libera el cupo", async () => {
    expect((await send(lenderA.session, "POST", "/api/v1/api-keys", { name: "x" })).statusCode).toBe(400);
    expect((await send(lenderA.session, "POST", "/api/v1/api-keys", {})).statusCode).toBe(400);
    const keys = [];
    for (let index = 1; index <= 5; index += 1) keys.push(await createKey(lenderA.session, `Sistema ${index}`));
    const sixth = await send(lenderA.session, "POST", "/api/v1/api-keys", { name: "Sistema 6" });
    expect(sixth.statusCode).toBe(409);
    expect(sixth.json().error.message).toContain("5 claves");
    expect((await send(lenderA.session, "DELETE", `/api/v1/api-keys/${keys[0]!.apiKey.id}`)).statusCode).toBe(200);
    expect((await send(lenderA.session, "POST", "/api/v1/api-keys", { name: "Sistema 6" })).statusCode).toBe(201);
  });

  it("revocar deja de servir la clave al instante y queda en la bitácora; revocar otra vez no falla", async () => {
    const { apiKey, secret } = await createKey();
    expect((await withKey(secret, "/api/v1/integration/summary")).statusCode).toBe(200);
    const revoked = await send(lenderA.session, "DELETE", `/api/v1/api-keys/${apiKey.id}`);
    expect(revoked.statusCode).toBe(200);
    expect(revoked.json().apiKey.revokedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect((await withKey(secret, "/api/v1/integration/summary")).statusCode).toBe(401);
    expect((await send(lenderA.session, "DELETE", `/api/v1/api-keys/${apiKey.id}`)).statusCode).toBe(200);
    const audit = await system.harness.repositories.audit.recordsOf(lenderA.organizationId);
    expect(audit.filter((record) => record.action === "API_KEY_REVOKED")).toHaveLength(1);
  });

  it("una clave de otro negocio no se ve ni se revoca (404), y solo el dueño las administra", async () => {
    const { apiKey } = await createKey();
    expect((await send(lenderB.session, "GET", "/api/v1/api-keys")).json().apiKeys).toEqual([]);
    expect((await send(lenderB.session, "DELETE", `/api/v1/api-keys/${apiKey.id}`)).statusCode).toBe(404);
    await system.services.createUser.execute({ organizationId: lenderA.organizationId, role: "COLLECTOR", fullName: "Cobrador", email: "cobrador@uno.test", password: PASSWORD });
    const collector = await sessionOf("cobrador@uno.test", PASSWORD);
    expect((await send(collector, "GET", "/api/v1/api-keys")).statusCode).toBe(403);
    expect((await send(collector, "POST", "/api/v1/api-keys", { name: "Mía" })).statusCode).toBe(403);
    expect((await send(null, "GET", "/api/v1/api-keys")).statusCode).toBe(401);
  });
});

describe("lo que lee un sistema conectado", () => {
  it("lista los préstamos del negocio, con detalle y pagos, y solo los suyos", async () => {
    const { secret } = await createKey();
    const loans = await withKey(secret, "/api/v1/integration/loans");
    expect(loans.statusCode, loans.body).toBe(200);
    expect(loans.json().loans).toHaveLength(1);
    expect(loans.json().loans[0]).toMatchObject({ id: loanOfA, borrowerName: "María Fernanda López Pineda" });
    expect(loans.json().page).toEqual({ total: 1, limit: 25, offset: 0 });
    const detail = await withKey(secret, `/api/v1/integration/loans/${loanOfA}`);
    expect(detail.json().loan.installmentsDetail).toHaveLength(4);
    expect(detail.json().loan.payments).toEqual([]);
  });

  it("un préstamo de otro negocio responde 404, como si no existiera", async () => {
    const { secret } = await createKey(lenderB.session);
    expect((await withKey(secret, `/api/v1/integration/loans/${loanOfA}`)).statusCode).toBe(404);
    expect((await withKey(secret, "/api/v1/integration/loans")).json().loans.map((loan: { borrowerName: string }) => loan.borrowerName)).toEqual(["Pedro del Otro Negocio"]);
  });

  it("los clientes salen con lo mínimo: DNI enmascarado, sin teléfono ni dirección", async () => {
    const { secret } = await createKey();
    const response = await withKey(secret, "/api/v1/integration/borrowers?q=Mar%C3%ADa");
    expect(response.statusCode, response.body).toBe(200);
    const [borrower] = response.json().borrowers;
    expect(Object.keys(borrower).sort()).toEqual(["createdOn", "fullName", "id", "nationalIdMasked", "status"]);
    expect(borrower.nationalIdMasked).toBe("****-****-12345");
    expect(response.body).not.toContain("0801-1990");
    expect(response.body).not.toContain("98887766");
    expect(response.body).not.toContain("Barrio Abajo");
  });

  it("entrega el resumen del negocio y la contabilidad de un periodo", async () => {
    const { secret } = await createKey();
    const summary = await withKey(secret, "/api/v1/integration/summary");
    expect(summary.json()).toMatchObject({ asOf: "2026-12-05", loans: { active: 1 } });
    const accounting = await withKey(secret, "/api/v1/integration/accounting?from=2026-09-01&to=2026-12-05");
    expect(accounting.statusCode, accounting.body).toBe(200);
    expect(accounting.json().balanced).toBe(true);
    expect((await withKey(secret, "/api/v1/integration/accounting?from=ayer")).statusCode).toBe(400);
  });

  it("anota el último uso de la clave", async () => {
    const { apiKey, secret } = await createKey();
    expect((await send(lenderA.session, "GET", "/api/v1/api-keys")).json().apiKeys[0].lastUsedOn).toBeNull();
    await withKey(secret, "/api/v1/integration/summary");
    const listed = (await send(lenderA.session, "GET", "/api/v1/api-keys")).json().apiKeys as Array<{ id: string; lastUsedOn: string | null }>;
    expect(listed.find((key) => key.id === apiKey.id)!.lastUsedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("quién entra", () => {
  it("sin clave, con una inventada, mal escrita o con otro esquema responde 401 con el mismo mensaje", async () => {
    const { secret } = await createKey();
    const invented = `cs_live_${"a".repeat(32)}`;
    const attempts = [
      await withKey(null, "/api/v1/integration/summary"),
      await withKey(invented, "/api/v1/integration/summary"),
      await withKey("cs_live_corta", "/api/v1/integration/summary"),
      await app.inject({ method: "GET", url: "/api/v1/integration/summary", headers: { authorization: `Basic ${secret}` } }),
      await app.inject({ method: "GET", url: "/api/v1/integration/summary", headers: { "x-api-key": secret } }),
    ];
    for (const attempt of attempts) {
      expect(attempt.statusCode).toBe(401);
    }
    expect(new Set(attempts.map((attempt) => attempt.json().error.message)).size).toBe(1);
  });

  it("la sesión de la aplicación no abre las rutas de integración, ni la clave abre las de la aplicación", async () => {
    const { secret } = await createKey();
    expect((await send(lenderA.session, "GET", "/api/v1/integration/summary")).statusCode).toBe(401);
    for (const url of ["/api/v1/loans", "/api/v1/borrowers", "/api/v1/dashboard", "/api/v1/api-keys", "/api/v1/auth/me"]) {
      expect((await withKey(secret, url)).statusCode, url).toBe(401);
    }
  });

  it("las claves son de solo lectura: no hay ruta de integración que modifique nada", async () => {
    const { secret } = await createKey();
    const routes = app.routeInventory.filter((route) => route.url.startsWith("/api/v1/integration/") && route.method !== "HEAD");
    expect(routes.length).toBeGreaterThan(0);
    expect(routes.every((route) => route.method === "GET")).toBe(true);
    const response = await app.inject({ method: "POST", url: "/api/v1/loans", headers: { authorization: `Bearer ${secret}` }, payload: { borrowerId: "x" } });
    expect(response.statusCode).toBe(401);
  });

  it("si la plataforma suspende el negocio, su clave deja de servir", async () => {
    const { secret } = await createKey();
    expect((await withKey(secret, "/api/v1/integration/summary")).statusCode).toBe(200);
    const suspended = await send(admin, "POST", `/api/v1/platform/organizations/${lenderA.organizationId}/suspend`);
    expect(suspended.statusCode, suspended.body).toBe(200);
    expect((await withKey(secret, "/api/v1/integration/summary")).statusCode).toBe(401);
  });

  it("cada clave tiene su propio límite de peticiones: una que se pasa no afecta a la otra", async () => {
    const first = await createKey(lenderA.session, "Primera");
    const second = await createKey(lenderA.session, "Segunda");
    let statuses: number[] = [];
    for (let index = 0; index < 62; index += 1) {
      statuses.push((await withKey(first.secret, "/api/v1/integration/summary")).statusCode);
    }
    expect(statuses.slice(0, 60).every((status) => status === 200)).toBe(true);
    expect(statuses.slice(60)).toEqual([429, 429]);
    expect((await withKey(second.secret, "/api/v1/integration/summary")).statusCode).toBe(200);
    statuses = [];
  });
});

describe("la documentación", () => {
  it("las rutas de integración se describen con la clave (Bearer), no con la sesión", async () => {
    const spec = (await app.inject({ method: "GET", url: "/api/v1/openapi.json" })).json();
    const operation = spec.paths["/api/v1/integration/loans"].get;
    expect(operation.security).toEqual([{ apiKey: [] }]);
    expect(operation.description).toContain("clave de API");
    expect(spec.components.securitySchemes.apiKey).toMatchObject({ type: "http", scheme: "bearer" });
    expect(spec.paths["/api/v1/api-keys"].post.security).toEqual([{ session: [] }]);
  });
});
