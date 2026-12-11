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

interface Business {
  organizationId: string;
  slug: string;
  session: string;
}
let negocio: Business;

const send = (session: string | null, method: "GET" | "POST" | "PUT", url: string, payload?: unknown, headers?: Record<string, string>): Promise<LightMyRequestResponse> =>
  app.inject({ method, url, payload: payload as object, headers, cookies: session ? { [SESSION_COOKIE]: session } : undefined });

async function sessionOf(login: string, password: string): Promise<string> {
  const response = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { login, password } });
  expect(response.statusCode, response.body).toBe(200);
  return response.cookies.find((cookie) => cookie.name === SESSION_COOKIE)!.value;
}

async function createBusiness(name: string, email: string, businessType?: string): Promise<Business> {
  const created = await app.inject({
    method: "POST",
    url: "/api/v1/public/lender-applications",
    payload: { businessName: name, ownerName: "Dueña", email, phone: "99000000", department: "Copán", acceptTerms: true, ...(businessType ? { businessType } : {}) },
  });
  expect(created.statusCode, created.body).toBe(201);
  const verified = await send(admin, "POST", `/api/v1/platform/applications/${created.json().id}/verify`);
  const lender = verified.json().lender as { organizationId: string; slug: string; temporaryPassword: string };
  return { organizationId: lender.organizationId, slug: lender.slug, session: await sessionOf(email, lender.temporaryPassword) };
}

const me = async (session: string) => (await send(session, "GET", "/api/v1/auth/me")).json().user;
const setModules = (organizationId: string, enabled: string[]) => send(admin, "PUT", `/api/v1/platform/organizations/${organizationId}/modules`, { enabled });
const ALL = ["TEAM", "ACCOUNTING", "PRESCREENING", "MARKETPLACE", "BRANDING", "API"];

beforeEach(async () => {
  system = createMemoryServices({ today: "2026-12-10" });
  app = await buildApp(system.services, { loginRateLimitPerMinute: 1000, globalRateLimitPerMinute: 10_000 });
  await system.services.createUser.execute({ organizationId: PLATFORM_ORG, role: "PLATFORM_ADMIN", fullName: "Admin", email: "admin@plataforma.test", password: PASSWORD });
  admin = await sessionOf("admin@plataforma.test", PASSWORD);
  negocio = await createBusiness("Juan Créditos", "juan@ejemplo.com");
});

afterEach(async () => {
  await app.close();
});

describe("tipo de negocio", () => {
  it("quien pide acceso elige el tipo; al verificarlo, su sesión trae su negocio con ese tipo y sus módulos encendidos (la planilla es solo de las empresas)", async () => {
    const comercial = await createBusiness("Muebles La Económica", "muebles@ejemplo.com", "COMMERCE");
    const user = await me(comercial.session);

    expect(user.business).toMatchObject({ name: "Muebles La Económica", businessType: "COMMERCE", displayName: null, slug: comercial.slug });
    const off = Object.entries(user.business.modules as Record<string, boolean>).filter(([, on]) => !on).map(([key]) => key);
    expect(off).toEqual(["PAYROLL"]);
    const listed = (await send(admin, "GET", "/api/v1/platform/organizations")).json().organizations as Array<{ id: string; businessType: string }>;
    expect(listed.find((item) => item.id === comercial.organizationId)?.businessType).toBe("COMMERCE");
  });

  it("sin tipo, el negocio es prestamista; la plataforma lo cambia y queda en la bitácora", async () => {
    expect((await me(negocio.session)).business.businessType).toBe("LENDER");

    const changed = await send(admin, "PUT", `/api/v1/platform/organizations/${negocio.organizationId}/business-type`, { businessType: "EMPLOYER" });

    expect(changed.statusCode, changed.body).toBe(200);
    expect((await me(negocio.session)).business.businessType).toBe("EMPLOYER");
    const audit = await system.harness.repositories.audit.recordsOf(PLATFORM_ORG);
    expect(audit.find((record) => record.action === "LENDER_BUSINESS_TYPE_CHANGED")).toMatchObject({ entityId: negocio.organizationId, details: { from: "LENDER", to: "EMPLOYER" } });
  });

  it("la plataforma y quien pide crédito no tienen perfil de negocio", async () => {
    expect((await me(admin)).business).toBeNull();
  });
});

describe("módulos: lo apagado da 403, no solo se esconde", () => {
  it("apagar contabilidad quita sus permisos de la sesión y la API responde 403", async () => {
    expect((await me(negocio.session)).permissions).toContain("accounting:read");
    expect((await send(negocio.session, "GET", "/api/v1/accounting/report")).statusCode).not.toBe(403);

    const result = await setModules(negocio.organizationId, ALL.filter((key) => key !== "ACCOUNTING"));

    expect(result.json().modules).toMatchObject({ ACCOUNTING: false, TEAM: true });
    const user = await me(negocio.session);
    expect(user.permissions).not.toContain("accounting:read");
    expect(user.permissions).not.toContain("reconciliation:read");
    expect(user.business.modules.ACCOUNTING).toBe(false);
    expect((await send(negocio.session, "GET", "/api/v1/accounting/report")).statusCode).toBe(403);
    // El núcleo sigue igual.
    expect((await send(negocio.session, "GET", "/api/v1/borrowers")).statusCode).toBe(200);
  });

  it("sin el módulo de equipo, el dueño no administra personas y el cobrador no puede hacer nada", async () => {
    await send(admin, "POST", `/api/v1/platform/organizations/${negocio.organizationId}/plan`, { plan: null });
    const created = await send(negocio.session, "POST", "/api/v1/users", { role: "COLLECTOR", fullName: "Cobrador", email: "cobrador@ejemplo.com", password: PASSWORD });
    expect(created.statusCode, created.body).toBe(201);
    const collector = await sessionOf("cobrador@ejemplo.com", PASSWORD);
    expect((await send(collector, "GET", "/api/v1/borrowers")).statusCode).toBe(200);

    await setModules(negocio.organizationId, ALL.filter((key) => key !== "TEAM"));

    expect((await send(collector, "GET", "/api/v1/borrowers")).statusCode).toBe(403);
    expect((await me(collector)).permissions).toEqual([]);
    expect((await send(negocio.session, "GET", "/api/v1/users")).statusCode).toBe(403);
  });

  it("sin el módulo de API, las claves dejan de funcionar y vuelven si se enciende", async () => {
    const key = await send(negocio.session, "POST", "/api/v1/api-keys", { name: "Contabilidad" });
    expect(key.statusCode, key.body).toBe(201);
    const read = () => send(null, "GET", "/api/v1/integration/loans", undefined, { authorization: `Bearer ${key.json().secret}` });
    expect((await read()).statusCode).toBe(200);

    await setModules(negocio.organizationId, ALL.filter((key) => key !== "API"));
    expect((await read()).statusCode).toBe(401);
    expect((await send(negocio.session, "GET", "/api/v1/api-keys")).statusCode).toBe(403);

    await setModules(negocio.organizationId, ALL);
    expect((await read()).statusCode).toBe(200);
  });

  it("con marca propia: nombre comercial en la sesión y en la entrada pública; sin ella, todo vuelve a los colores de CrediSmart", async () => {
    const named = await send(negocio.session, "PUT", "/api/v1/business/display-name", { displayName: "Juan Créditos Express" });
    expect(named.statusCode, named.body).toBe(200);
    await send(negocio.session, "PUT", "/api/v1/branding/color", { color: "#aa3300" });
    expect((await me(negocio.session)).business).toMatchObject({ displayName: "Juan Créditos Express", color: "#aa3300" });
    expect((await send(null, "GET", `/api/v1/public/lenders/${negocio.slug}/brand`)).json().brand).toMatchObject({ name: "Juan Créditos Express", color: "#aa3300" });

    await setModules(negocio.organizationId, ALL.filter((key) => key !== "BRANDING"));

    expect((await me(negocio.session)).business).toMatchObject({ displayName: null, color: null, hasLogo: false });
    expect((await send(null, "GET", `/api/v1/public/lenders/${negocio.slug}/brand`)).json().brand).toMatchObject({ name: "Juan Créditos", color: null, hasLogo: false });
    expect((await send(negocio.session, "PUT", "/api/v1/business/display-name", { displayName: "Otro" })).statusCode).toBe(403);
  });

  it("el dueño pide un módulo apagado: le llega un aviso a la plataforma; pedir uno encendido es un conflicto", async () => {
    expect((await send(negocio.session, "POST", "/api/v1/business/modules/request", { module: "MARKETPLACE" })).statusCode).toBe(409);
    await setModules(negocio.organizationId, ALL.filter((key) => key !== "MARKETPLACE"));

    const asked = await send(negocio.session, "POST", "/api/v1/business/modules/request", { module: "MARKETPLACE" });

    expect(asked.statusCode, asked.body).toBe(200);
    const notifications = (await send(admin, "GET", "/api/v1/notifications")).json().notifications as Array<{ kind: string; title: string }>;
    expect(notifications.find((item) => item.kind === "MODULE_REQUESTED")?.title).toBe("Juan Créditos pide el módulo «Mercado de solicitudes»");
  });

  it("solo la plataforma enciende o apaga módulos", async () => {
    expect((await send(negocio.session, "PUT", `/api/v1/platform/organizations/${negocio.organizationId}/modules`, { enabled: ALL })).statusCode).toBe(403);
  });
});

describe("precios de los módulos", () => {
  it("sin precio fijado salen «a confirmar» (null); la plataforma los fija y cualquiera los ve", async () => {
    const before = (await send(null, "GET", "/api/v1/public/module-prices")).json().prices;
    expect(before).toMatchObject({ CORE: null, TEAM: null });

    const set = await send(admin, "PUT", "/api/v1/platform/module-prices/CORE", { priceCents: 1500 });
    expect(set.statusCode, set.body).toBe(200);
    await send(admin, "PUT", "/api/v1/platform/module-prices/TEAM", { priceCents: 1000 });

    expect((await send(null, "GET", "/api/v1/public/module-prices")).json().prices).toMatchObject({ CORE: 1500, TEAM: 1000, API: null });
    expect((await send(negocio.session, "PUT", "/api/v1/platform/module-prices/CORE", { priceCents: 1 })).statusCode).toBe(403);
    expect((await send(admin, "PUT", "/api/v1/platform/module-prices/INVENTADO", { priceCents: 1 })).statusCode).toBe(400);
  });
});
