import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DuplicateUserError } from "../modules/identity/application/ports";
import { createMemoryServices } from "../testing/memory-services";
import { buildApp } from "./app";

const PLATFORM_ORG = "01900000-0000-7000-8000-0000000000a1";
const PASSWORD = "una-clave-larga-123";
const SHARED_PHONE = "99887766";

let system: ReturnType<typeof createMemoryServices>;
let app: FastifyInstance;
const lenders: Record<"uno" | "dos", { organizationId: string; slug: string; clientId: string }> = {} as never;

const login = (body: object): Promise<LightMyRequestResponse> => app.inject({ method: "POST", url: "/api/v1/auth/login", payload: body });

async function createLender(name: string, email: string, dni: string) {
  const created = await app.inject({
    method: "POST",
    url: "/api/v1/public/lender-applications",
    payload: { businessName: name, ownerName: "Dueño", email: `${email}@ejemplo.com`, phone: "99000000", department: "Copán", acceptTerms: true },
  });
  const admin = await login({ login: "admin@plataforma.test", password: PASSWORD });
  const cookie = admin.cookies.find((item) => item.name === "cs_session")!.value;
  const verified = await app.inject({ method: "POST", url: `/api/v1/platform/applications/${created.json().id}/verify`, cookies: { cs_session: cookie } });
  const lender = verified.json().lender as { organizationId: string; slug: string };
  const borrower = await system.services.createBorrower.execute(
    { organizationId: lender.organizationId, actorId: "u-test" },
    { fullName: `Cliente de ${name}`, nationalId: dni, phone: SHARED_PHONE, privacyConsent: true },
  );
  const client = await system.services.createUser.execute({ organizationId: lender.organizationId, role: "CLIENT", fullName: `Cliente de ${name}`, phone: SHARED_PHONE, password: PASSWORD, borrowerId: borrower.id });
  return { organizationId: lender.organizationId, slug: lender.slug, clientId: client.id };
}

beforeEach(async () => {
  system = createMemoryServices({ today: "2026-12-04" });
  app = await buildApp(system.services, { loginRateLimitPerMinute: 1000, globalRateLimitPerMinute: 10_000 });
  await system.services.createUser.execute({ organizationId: PLATFORM_ORG, role: "PLATFORM_ADMIN", fullName: "Admin", email: "admin@plataforma.test", password: PASSWORD });
  lenders.uno = await createLender("Prestamista Uno", "uno", "0801-1990-11111");
  lenders.dos = await createLender("Prestamista Dos", "dos", "0801-1990-22222");
});

afterEach(async () => {
  await app.close();
});

const idOf = (response: LightMyRequestResponse) => response.json().user.id as string;

describe("un mismo teléfono como cliente de dos prestamistas", () => {
  it("las dos cuentas existen a la vez, cada una en su negocio", () => {
    expect(lenders.uno.clientId).not.toBe(lenders.dos.clientId);
    expect(system.users.records.get(lenders.uno.clientId)!.organizationId).toBe(lenders.uno.organizationId);
    expect(system.users.records.get(lenders.dos.clientId)!.organizationId).toBe(lenders.dos.organizationId);
  });

  it("entrando por la dirección de cada prestamista, cada cliente llega a SU cuenta", async () => {
    const first = await login({ login: SHARED_PHONE, password: PASSWORD, organization: lenders.uno.slug });
    const second = await login({ login: SHARED_PHONE, password: PASSWORD, organization: lenders.dos.slug });

    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);
    expect(idOf(first)).toBe(lenders.uno.clientId);
    expect(idOf(second)).toBe(lenders.dos.clientId);
  });

  it("sin indicar el prestamista, un teléfono que está en dos negocios no se adivina: se rechaza", async () => {
    const response = await login({ login: SHARED_PHONE, password: PASSWORD });

    expect(response.statusCode).toBe(401);
    expect(response.json().error.message).toBe("Credenciales incorrectas");
  });

  it("una dirección que no existe se rechaza igual que una contraseña incorrecta", async () => {
    const unknown = await login({ login: SHARED_PHONE, password: PASSWORD, organization: "no-existe" });
    const wrongPassword = await login({ login: SHARED_PHONE, password: "otra-clave-larga-1", organization: lenders.uno.slug });

    expect(unknown.statusCode).toBe(401);
    expect(wrongPassword.statusCode).toBe(401);
    expect(unknown.json().error.message).toBe(wrongPassword.json().error.message);
  });

  it("la dirección de un prestamista no deja entrar a alguien que no es de ese negocio", async () => {
    const outsider = await system.services.createUser.execute({ organizationId: lenders.uno.organizationId, role: "COLLECTOR", fullName: "Cobrador Uno", phone: "99111111", password: PASSWORD });

    const inOwn = await login({ login: "99111111", password: PASSWORD, organization: lenders.uno.slug });
    const inOther = await login({ login: "99111111", password: PASSWORD, organization: lenders.dos.slug });

    expect(inOwn.statusCode).toBe(200);
    expect(idOf(inOwn)).toBe(outsider.id);
    expect(inOther.statusCode).toBe(401);
  });

  it("un teléfono que está en un solo negocio sigue entrando sin dirección (compatibilidad con lo de antes)", async () => {
    const solo = await system.services.createUser.execute({ organizationId: lenders.uno.organizationId, role: "COLLECTOR", fullName: "Solo Uno", phone: "99222222", password: PASSWORD });

    const response = await login({ login: "99222222", password: PASSWORD });

    expect(response.statusCode).toBe(200);
    expect(idOf(response)).toBe(solo.id);
  });

  it("dentro de un mismo prestamista el teléfono sigue sin poder repetirse", async () => {
    await expect(
      system.services.createUser.execute({ organizationId: lenders.uno.organizationId, role: "COLLECTOR", fullName: "Otro", phone: SHARED_PHONE, password: PASSWORD }),
    ).rejects.toBeInstanceOf(DuplicateUserError);
  });

  it("el correo sigue siendo único en toda la plataforma", async () => {
    await system.services.createUser.execute({ organizationId: lenders.uno.organizationId, role: "COLLECTOR", fullName: "Con correo", email: "compartido@ejemplo.com", password: PASSWORD });

    await expect(
      system.services.createUser.execute({ organizationId: lenders.dos.organizationId, role: "COLLECTOR", fullName: "Mismo correo", email: "compartido@ejemplo.com", password: PASSWORD }),
    ).rejects.toBeInstanceOf(DuplicateUserError);
  });
});
