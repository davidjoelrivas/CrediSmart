import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMemoryServices } from "../testing/memory-services";
import { buildApp } from "./app";
import { SESSION_COOKIE } from "./security";

const PLATFORM_ORG = "01900000-0000-7000-8000-0000000000a1";
const PASSWORD = "una-clave-larga-123";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const logo = (bytes: Buffer, filename = "logo.png") => ({ filename, dataBase64: bytes.toString("base64") });

let system: ReturnType<typeof createMemoryServices>;
let app: FastifyInstance;
let admin: string;
let lender: { organizationId: string; slug: string; session: string };

const send = (session: string | null, method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: unknown): Promise<LightMyRequestResponse> =>
  app.inject({ method, url, payload: payload as object, cookies: session ? { [SESSION_COOKIE]: session } : undefined });

async function sessionOf(login: string, password: string): Promise<string> {
  const response = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { login, password } });
  expect(response.statusCode, response.body).toBe(200);
  return response.cookies.find((cookie) => cookie.name === SESSION_COOKIE)!.value;
}

beforeEach(async () => {
  system = createMemoryServices({ today: "2026-12-05" });
  app = await buildApp(system.services, { loginRateLimitPerMinute: 1000, globalRateLimitPerMinute: 10_000 });
  await system.services.createUser.execute({ organizationId: PLATFORM_ORG, role: "PLATFORM_ADMIN", fullName: "Admin", email: "admin@plataforma.test", password: PASSWORD });
  admin = await sessionOf("admin@plataforma.test", PASSWORD);
  const created = await app.inject({ method: "POST", url: "/api/v1/public/lender-applications", payload: { businessName: "Créditos Hermanos Pérez", ownerName: "Dueño Prueba", email: "uno@ejemplo.com", phone: "99000000", department: "Copán", acceptTerms: true } });
  const verified = (await send(admin, "POST", `/api/v1/platform/applications/${created.json().id}/verify`)).json().lender as { organizationId: string; slug: string; temporaryPassword: string };
  lender = { organizationId: verified.organizationId, slug: verified.slug, session: await sessionOf("uno@ejemplo.com", verified.temporaryPassword) };
});

afterEach(async () => {
  await app.close();
});

describe("color de la marca", () => {
  it("el dueño elige su color, lo cambia y vuelve al de CrediSmart; solo uno que se lea con texto blanco", async () => {
    expect((await send(lender.session, "GET", "/api/v1/branding")).json().branding).toEqual({ color: null, hasLogo: false });
    expect((await send(lender.session, "PUT", "/api/v1/branding/color", { color: "#1A237E" })).json().branding.color).toBe("#1a237e");
    expect((await send(lender.session, "PUT", "/api/v1/branding/color", { color: "#ffff00" })).statusCode).toBe(422);
    expect((await send(lender.session, "PUT", "/api/v1/branding/color", { color: "azul" })).statusCode).toBe(422);
    expect((await send(lender.session, "GET", "/api/v1/branding")).json().branding.color).toBe("#1a237e");
    expect((await send(lender.session, "PUT", "/api/v1/branding/color", { color: null })).json().branding.color).toBeNull();
    const audit = await system.harness.repositories.audit.recordsOf(lender.organizationId);
    expect(audit.filter((entry) => entry.action === "BRANDING_COLOR_CHANGED")).toHaveLength(2);
  });
});

describe("logo", () => {
  it("se sube, se ve, se cambia y se quita", async () => {
    const uploaded = await send(lender.session, "PUT", "/api/v1/branding/logo", logo(PNG));
    expect(uploaded.statusCode, uploaded.body).toBe(200);
    expect(uploaded.json().branding.hasLogo).toBe(true);
    const shown = await send(lender.session, "GET", "/api/v1/branding/logo");
    expect(shown.headers["content-type"]).toBe("image/png");
    expect(shown.rawPayload.equals(PNG)).toBe(true);
    expect((await send(lender.session, "DELETE", "/api/v1/branding/logo")).json().branding.hasLogo).toBe(false);
    expect((await send(lender.session, "GET", "/api/v1/branding/logo")).statusCode).toBe(404);
  });

  it("solo PNG o JPG livianos: un PDF, un texto o una imagen enorme se rechazan y nada cambia", async () => {
    const pdf = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n");
    expect((await send(lender.session, "PUT", "/api/v1/branding/logo", logo(pdf, "logo.pdf"))).statusCode).toBe(422);
    expect((await send(lender.session, "PUT", "/api/v1/branding/logo", logo(Buffer.from("<svg onload=alert(1)>"), "logo.svg"))).statusCode).toBe(422);
    const huge = Buffer.concat([PNG, Buffer.alloc(270 * 1024)]);
    const response = await send(lender.session, "PUT", "/api/v1/branding/logo", logo(huge));
    expect(response.statusCode).toBe(422);
    expect(response.json().error.message).toContain("256 KB");
    expect((await send(lender.session, "GET", "/api/v1/branding")).json().branding.hasLogo).toBe(false);
  });
});

describe("quién puede", () => {
  it("solo el dueño del negocio cambia la marca; un cobrador o la plataforma, no, y sin sesión tampoco", async () => {
    await system.services.createUser.execute({ organizationId: lender.organizationId, role: "COLLECTOR", fullName: "Cobrador", email: "cobrador@uno.test", password: PASSWORD });
    const collector = await sessionOf("cobrador@uno.test", PASSWORD);
    for (const session of [collector, admin, null]) {
      expect((await send(session, "PUT", "/api/v1/branding/color", { color: "#1a237e" })).statusCode).toBe(session ? 403 : 401);
      expect((await send(session, "PUT", "/api/v1/branding/logo", logo(PNG))).statusCode).toBe(session ? 403 : 401);
    }
    expect((await send(lender.session, "GET", "/api/v1/branding")).json().branding).toEqual({ color: null, hasLogo: false });
  });
});

describe("la dirección pública del prestamista", () => {
  it("muestra su nombre, su color y su logo a cualquiera, sin datos privados", async () => {
    const before = await send(null, "GET", `/api/v1/public/lenders/${lender.slug}/brand`);
    expect(before.json().brand).toEqual({ name: "Créditos Hermanos Pérez", color: null, hasLogo: false });
    expect((await send(null, "GET", `/api/v1/public/lenders/${lender.slug}/logo`)).statusCode).toBe(404);

    await send(lender.session, "PUT", "/api/v1/branding/color", { color: "#1a237e" });
    await send(lender.session, "PUT", "/api/v1/branding/logo", logo(PNG));
    const after = await send(null, "GET", `/api/v1/public/lenders/${lender.slug}/brand`);
    expect(after.json().brand).toEqual({ name: "Créditos Hermanos Pérez", color: "#1a237e", hasLogo: true });
    expect(JSON.stringify(after.json())).not.toContain(lender.organizationId);
    const image = await send(null, "GET", `/api/v1/public/lenders/${lender.slug}/logo`);
    expect(image.statusCode).toBe(200);
    expect(image.headers["x-content-type-options"]).toBe("nosniff");
    expect(image.rawPayload.equals(PNG)).toBe(true);
    expect((await send(null, "GET", "/api/v1/public/lenders/no-existe/brand")).statusCode).toBe(404);
  });

  it("la marca de un prestamista no se mezcla con la de otro", async () => {
    await send(lender.session, "PUT", "/api/v1/branding/color", { color: "#1a237e" });
    const created = await app.inject({ method: "POST", url: "/api/v1/public/lender-applications", payload: { businessName: "Otro Prestamista", ownerName: "Otra", email: "dos@ejemplo.com", phone: "99111111", department: "Cortés", acceptTerms: true } });
    const other = (await send(admin, "POST", `/api/v1/platform/applications/${created.json().id}/verify`)).json().lender as { slug: string };
    expect((await send(null, "GET", `/api/v1/public/lenders/${other.slug}/brand`)).json().brand.color).toBeNull();
  });
});
