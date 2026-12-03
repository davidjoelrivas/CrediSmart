import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMemoryServices } from "../testing/memory-services";
import { buildApp } from "./app";
import { SESSION_COOKIE } from "./security";

const PLATFORM_ORG = "01900000-0000-7000-8000-0000000000a1";
const OTHER_ORG = "01900000-0000-7000-8000-000000000002";
const PASSWORD = "una-clave-larga-123";

const application = {
  businessName: "Créditos Hermanos Pérez",
  ownerName: "Carlos Pérez",
  email: "carlos@ejemplo.com",
  phone: "99887766",
  rtn: "0801-1985-123456",
  department: "Copán",
  municipality: "Santa Rita",
  portfolioSize: "1 a 10 préstamos",
  acceptTerms: true,
};

let system: ReturnType<typeof createMemoryServices>;
let app: FastifyInstance;

async function loginAs(login: string, password = PASSWORD): Promise<LightMyRequestResponse> {
  return app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { login, password } });
}

async function sessionOf(login: string, password = PASSWORD): Promise<string> {
  const response = await loginAs(login, password);
  expect(response.statusCode, response.body).toBe(200);
  return response.cookies.find((cookie) => cookie.name === SESSION_COOKIE)!.value;
}

const call = (session: string, method: "GET" | "POST", url: string, payload?: unknown) =>
  app.inject({ method, url, payload: payload as object, cookies: { [SESSION_COOKIE]: session } });

beforeEach(async () => {
  system = createMemoryServices({ today: "2026-12-03" });
  app = await buildApp(system.services, { loginRateLimitPerMinute: 1000, globalRateLimitPerMinute: 10_000 });
  await system.services.createUser.execute({ organizationId: PLATFORM_ORG, role: "PLATFORM_ADMIN", fullName: "Admin Plataforma", email: "admin@plataforma.test", password: PASSWORD });
  await system.services.createUser.execute({ organizationId: OTHER_ORG, role: "OWNER", fullName: "Dueño Existente", email: "dueno@otro.test", password: PASSWORD });
});

afterEach(async () => {
  await app.close();
});

const submit = (payload: object = application) => app.inject({ method: "POST", url: "/api/v1/public/lender-applications", payload });

describe("solicitar acceso como prestamista (público)", () => {
  it("guarda la solicitud sin necesitar sesión", async () => {
    const response = await submit();

    expect(response.statusCode).toBe(201);
    const admin = await sessionOf("admin@plataforma.test");
    const list = (await call(admin, "GET", "/api/v1/platform/applications")).json().applications;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ businessName: "Créditos Hermanos Pérez", email: "carlos@ejemplo.com", phone: "99887766", rtn: "08011985123456", status: "REQUESTED", department: "Copán" });
  });

  it("exige aceptar las condiciones y un correo y RTN válidos (reglas de negocio: 422)", async () => {
    expect((await submit({ ...application, acceptTerms: false })).statusCode).toBe(422);
    expect((await submit({ ...application, email: "no-es-correo" })).statusCode).toBe(422);
    expect((await submit({ ...application, rtn: "123" })).statusCode).toBe(422);
  });

  it("rechaza campos mal formados (400)", async () => {
    expect((await submit({ ...application, phone: "123" })).statusCode).toBe(400);
    expect((await submit({ ...application, department: "Narnia" })).statusCode).toBe(400);
    expect((await submit({ ...application, businessName: "A" })).statusCode).toBe(400);
  });

  it("limita cuántas solicitudes puede mandar una misma dirección por minuto", async () => {
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 7; attempt++) {
      statuses.push((await submit({ ...application, email: `persona${attempt}@ejemplo.com` })).statusCode);
    }

    expect(statuses.slice(0, 5)).toEqual([201, 201, 201, 201, 201]);
    expect(statuses[6]).toBe(429);
  });

  it("no acepta dos solicitudes abiertas con el mismo correo", async () => {
    expect((await submit()).statusCode).toBe(201);
    const second = await submit({ ...application, businessName: "Otro nombre" });

    expect(second.statusCode).toBe(409);
    expect(second.json().error.message).toContain("Ya recibimos");
  });

  it("el campo trampa de los programas automáticos responde bien pero no guarda nada", async () => {
    const response = await submit({ ...application, website: "http://spam.example" });

    expect(response.statusCode).toBe(201);
    const admin = await sessionOf("admin@plataforma.test");
    expect((await call(admin, "GET", "/api/v1/platform/applications")).json().applications).toHaveLength(0);
  });
});

describe("el administrador de plataforma", () => {
  it("solo él puede ver las solicitudes: nadie más, ni sin sesión", async () => {
    await submit();
    const owner = await sessionOf("dueno@otro.test");

    expect((await app.inject({ method: "GET", url: "/api/v1/platform/applications" })).statusCode).toBe(401);
    expect((await call(owner, "GET", "/api/v1/platform/applications")).statusCode).toBe(403);
    expect((await call(owner, "GET", "/api/v1/platform/organizations")).statusCode).toBe(403);
  });

  it("NO tiene acceso a la cartera ni a los clientes de ningún prestamista", async () => {
    const admin = await sessionOf("admin@plataforma.test");

    for (const url of ["/api/v1/borrowers", "/api/v1/loans", "/api/v1/dashboard", "/api/v1/accounting/report", "/api/v1/users"]) {
      const response = await call(admin, "GET", url);
      expect(response.statusCode, url).toBe(403);
    }
  });

  it("verifica a un prestamista: crea su negocio y la cuenta de su dueño, que entra con la clave provisional", async () => {
    const created = (await submit()).json();
    const admin = await sessionOf("admin@plataforma.test");

    const verified = await call(admin, "POST", `/api/v1/platform/applications/${created.id}/verify`);

    expect(verified.statusCode, verified.body).toBe(200);
    const lender = verified.json().lender;
    expect(lender.slug).toBe("creditos-hermanos-perez");
    expect(lender.ownerEmail).toBe("carlos@ejemplo.com");
    expect(lender.temporaryPassword.length).toBeGreaterThanOrEqual(10);

    const owner = await sessionOf("carlos@ejemplo.com", lender.temporaryPassword);
    const me = (await call(owner, "GET", "/api/v1/auth/me")).json().user;
    expect(me.role).toBe("OWNER");
    expect((await call(owner, "GET", "/api/v1/dashboard")).statusCode).toBe(200);
    // El nuevo dueño no entra al panel de plataforma.
    expect((await call(owner, "GET", "/api/v1/platform/applications")).statusCode).toBe(403);

    const decided = (await call(admin, "GET", `/api/v1/platform/applications/${created.id}`)).json().application;
    expect(decided).toMatchObject({ status: "VERIFIED", organizationId: lender.organizationId });
    const organizations = (await call(admin, "GET", "/api/v1/platform/organizations")).json().organizations;
    expect(organizations).toEqual([expect.objectContaining({ name: "Créditos Hermanos Pérez", verificationStatus: "VERIFIED", department: "Copán", borrowers: 0, activeLoans: 0 })]);
    // La lista de prestamistas trae conteos, nunca datos de personas.
    expect(JSON.stringify(organizations)).not.toContain("carlos@ejemplo.com");
  });

  it("no verifica dos veces la misma solicitud ni usa un correo que ya tiene cuenta", async () => {
    const first = (await submit()).json();
    const second = (await submit({ ...application, email: "dueno@otro.test", businessName: "Otro negocio" })).json();
    const admin = await sessionOf("admin@plataforma.test");

    expect((await call(admin, "POST", `/api/v1/platform/applications/${first.id}/verify`)).statusCode).toBe(200);
    expect((await call(admin, "POST", `/api/v1/platform/applications/${first.id}/verify`)).statusCode).toBe(409);
    const duplicate = await call(admin, "POST", `/api/v1/platform/applications/${second.id}/verify`);
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json().error.message).toContain("ya tiene una cuenta");
  });

  it("evita que dos prestamistas con el mismo nombre compartan dirección", async () => {
    const admin = await sessionOf("admin@plataforma.test");
    const one = (await submit()).json();
    const two = (await submit({ ...application, email: "otra@ejemplo.com" })).json();

    const first = (await call(admin, "POST", `/api/v1/platform/applications/${one.id}/verify`)).json().lender;
    const second = (await call(admin, "POST", `/api/v1/platform/applications/${two.id}/verify`)).json().lender;

    expect(first.slug).toBe("creditos-hermanos-perez");
    expect(second.slug).toBe("creditos-hermanos-perez-2");
  });

  it("rechaza con un motivo y después ya no se puede verificar", async () => {
    const created = (await submit()).json();
    const admin = await sessionOf("admin@plataforma.test");

    expect((await call(admin, "POST", `/api/v1/platform/applications/${created.id}/reject`, { note: "" })).statusCode).toBe(400);
    const rejected = await call(admin, "POST", `/api/v1/platform/applications/${created.id}/reject`, { note: "No presentó su permiso municipal" });

    expect(rejected.statusCode).toBe(200);
    expect(rejected.json().application).toMatchObject({ status: "REJECTED", reviewNote: "No presentó su permiso municipal" });
    expect((await call(admin, "POST", `/api/v1/platform/applications/${created.id}/verify`)).statusCode).toBe(409);
    // Después de un rechazo, la persona puede volver a solicitar.
    expect((await submit()).statusCode).toBe(201);
  });

  it("suspende y reactiva a un prestamista: suspendido no puede entrar ni seguir usando su sesión", async () => {
    const created = (await submit()).json();
    const admin = await sessionOf("admin@plataforma.test");
    const lender = (await call(admin, "POST", `/api/v1/platform/applications/${created.id}/verify`)).json().lender;
    const owner = await sessionOf("carlos@ejemplo.com", lender.temporaryPassword);

    expect((await call(admin, "POST", `/api/v1/platform/organizations/${lender.organizationId}/suspend`)).statusCode).toBe(200);

    expect((await call(owner, "GET", "/api/v1/dashboard")).statusCode).toBe(401);
    expect((await loginAs("carlos@ejemplo.com", lender.temporaryPassword)).statusCode).toBe(403);

    expect((await call(admin, "POST", `/api/v1/platform/organizations/${lender.organizationId}/reactivate`)).statusCode).toBe(200);
    const again = await sessionOf("carlos@ejemplo.com", lender.temporaryPassword);
    expect((await call(again, "GET", "/api/v1/dashboard")).statusCode).toBe(200);
  });

  it("no puede suspender un negocio que no es un prestamista (ni uno que no existe)", async () => {
    const admin = await sessionOf("admin@plataforma.test");

    expect((await call(admin, "POST", "/api/v1/platform/organizations/01900000-0000-7000-8000-0000000000ff/suspend")).statusCode).toBe(404);
  });
});
