import { Money } from "@app/domain";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMemoryServices } from "../testing/memory-services";
import { buildApp } from "./app";
import { SESSION_COOKIE } from "./security";

const PLATFORM_ORG = "01900000-0000-7000-8000-0000000000a1";
const PASSWORD = "una-clave-larga-123";
/** L 10,000 al 5 % mensual, 4 cuotas quincenales desde el 1 de diciembre. */
const terms = { principalCents: 1_000_000, rateBp: 500, ratePeriod: "MONTHLY", paymentFrequency: "BIWEEKLY", installments: 4, startDate: "2026-12-01" };

let system: ReturnType<typeof createMemoryServices>;
let app: FastifyInstance;
let admin: string;

interface Business {
  organizationId: string;
  session: string;
}
let empresa: Business;

const send = (session: string | null, method: "GET" | "POST" | "PATCH", url: string, payload?: unknown): Promise<LightMyRequestResponse> =>
  app.inject({ method, url, payload: payload as object, cookies: session ? { [SESSION_COOKIE]: session } : undefined });

async function sessionOf(login: string, password: string): Promise<string> {
  const response = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { login, password } });
  expect(response.statusCode, response.body).toBe(200);
  return response.cookies.find((cookie) => cookie.name === SESSION_COOKIE)!.value;
}

async function createBusiness(name: string, email: string, businessType: string): Promise<Business> {
  const created = await app.inject({
    method: "POST",
    url: "/api/v1/public/lender-applications",
    payload: { businessName: name, ownerName: "Dueña", email, phone: "99000000", department: "Copán", acceptTerms: true, businessType },
  });
  expect(created.statusCode, created.body).toBe(201);
  const lender = (await send(admin, "POST", `/api/v1/platform/applications/${created.json().id}/verify`)).json().lender as { organizationId: string; temporaryPassword: string };
  const session = await sessionOf(email, lender.temporaryPassword);
  const me = (await send(session, "GET", "/api/v1/auth/me")).json().user;
  await system.services.recordCapitalMovement.execute({ organizationId: lender.organizationId, actorId: me.id }, { type: "CONTRIBUTION", amount: Money.fromLempiras("100000"), method: "CASH" });
  return { organizationId: lender.organizationId, session };
}

async function collaborator(session: string, fullName: string, nationalId: string, employeeCode?: string): Promise<LightMyRequestResponse> {
  return send(session, "POST", "/api/v1/borrowers", { fullName, nationalId, phone: "99887766", privacyConsent: true, employeeCode });
}

async function creditFor(session: string, borrowerId: string): Promise<string> {
  const approved = await send(session, "POST", "/api/v1/loans", { borrowerId, terms });
  expect(approved.statusCode, approved.body).toBe(201);
  const loanId = approved.json().loan.id as string;
  expect((await send(session, "POST", `/api/v1/loans/${loanId}/disburse`, { method: "CASH" })).statusCode).toBe(200);
  return loanId;
}

beforeEach(async () => {
  system = createMemoryServices({ today: "2026-12-01" });
  app = await buildApp(system.services, { loginRateLimitPerMinute: 1000, globalRateLimitPerMinute: 10_000 });
  await system.services.createUser.execute({ organizationId: PLATFORM_ORG, role: "PLATFORM_ADMIN", fullName: "Admin", email: "admin@plataforma.test", password: PASSWORD });
  admin = await sessionOf("admin@plataforma.test", PASSWORD);
  empresa = await createBusiness("Cooperativa de Empleados", "rrhh@cooperativa.test", "EMPLOYER");
});

afterEach(async () => {
  await app.close();
});

describe("código de empleado", () => {
  it("se guarda al registrar al colaborador, se cambia y no se repite en el mismo negocio (sin importar mayúsculas)", async () => {
    const created = await collaborator(empresa.session, "Ana Pérez", "0801-1990-11111", " EMP-001 ");
    expect(created.statusCode, created.body).toBe(201);
    expect(created.json().borrower.employeeCode).toBe("EMP-001");

    expect((await collaborator(empresa.session, "Luis Gómez", "0801-1990-22222", "emp-001")).statusCode).toBe(409);
    expect((await collaborator(empresa.session, "Luis Gómez", "0801-1990-22222", "EMP=1")).statusCode).toBe(422);
    const luis = (await collaborator(empresa.session, "Luis Gómez", "0801-1990-22222")).json().borrower;
    expect(luis.employeeCode).toBeNull();

    const changed = await send(empresa.session, "PATCH", `/api/v1/borrowers/${luis.id}`, { employeeCode: "EMP-002" });
    expect(changed.statusCode, changed.body).toBe(200);
    expect(changed.json().borrower.employeeCode).toBe("EMP-002");
    expect((await send(empresa.session, "PATCH", `/api/v1/borrowers/${luis.id}`, { employeeCode: "EMP-001" })).statusCode).toBe(409);
    expect((await send(empresa.session, "PATCH", `/api/v1/borrowers/${luis.id}`, { employeeCode: null })).json().borrower.employeeCode).toBeNull();

    // Otro negocio sí puede usar el mismo código.
    const otra = await createBusiness("Maquila del Valle", "rrhh@maquila.test", "EMPLOYER");
    expect((await collaborator(otra.session, "Rosa Díaz", "0801-1990-33333", "EMP-001")).statusCode).toBe(201);
  });
});

describe("planilla de deducciones", () => {
  it("la empresa ve la planilla, descarga el CSV, la aplica una sola vez y queda en el historial", async () => {
    const ana = (await collaborator(empresa.session, "Ana Pérez", "0801-1990-11111", "EMP-002")).json().borrower.id as string;
    const luis = (await collaborator(empresa.session, "Luis Gómez", "0801-1990-22222", "EMP-001")).json().borrower.id as string;
    await creditFor(empresa.session, ana);
    await creditFor(empresa.session, luis);
    const loan = (await send(empresa.session, "GET", `/api/v1/loans?borrowerId=${ana}`)).json();
    const payDate = (await send(empresa.session, "GET", `/api/v1/loans/${loan.loans[0].id}`)).json().loan.installmentsDetail[0].dueDate as string;

    const preview = await send(empresa.session, "GET", `/api/v1/payroll?payDate=${payDate}`);
    expect(preview.statusCode, preview.body).toBe(200);
    expect(preview.json().payroll.rows.map((row: { employeeCode: string; amountCents: number }) => [row.employeeCode, row.amountCents])).toEqual([
      ["EMP-001", 275_000],
      ["EMP-002", 275_000],
    ]);
    expect(preview.json().payroll.canApply).toBe(false);
    // Antes del día de pago no se aplica.
    expect((await send(empresa.session, "POST", "/api/v1/payroll/apply", { payDate })).statusCode).toBe(422);

    const csv = await send(empresa.session, "GET", `/api/v1/payroll/deductions.csv?payDate=${payDate}`);
    expect(csv.statusCode).toBe(200);
    expect(csv.headers["content-type"]).toContain("text/csv");
    expect(csv.headers["content-disposition"]).toBe(`attachment; filename="planilla-${payDate}.csv"`);
    expect(csv.body).toContain("EMP-001,Luis Gómez");

    system.harness.clock.date = payDate;
    const applied = await send(empresa.session, "POST", "/api/v1/payroll/apply", { payDate });
    expect(applied.statusCode, applied.body).toBe(200);
    expect(applied.json().result).toEqual({ payDate, applied: 2, appliedCents: 550_000, alreadyApplied: 0 });
    expect((await send(empresa.session, "POST", "/api/v1/payroll/apply", { payDate })).json().result).toMatchObject({ applied: 0, alreadyApplied: 2 });

    const runs = (await send(empresa.session, "GET", "/api/v1/payroll/runs")).json().runs;
    expect(runs).toEqual([expect.objectContaining({ payDate, count: 2, totalCents: 550_000 })]);
  });

  it("valida la fecha y pide permiso: sin sesión 401, con fecha inválida 400", async () => {
    expect((await send(null, "GET", "/api/v1/payroll?payDate=2026-12-15")).statusCode).toBe(401);
    expect((await send(empresa.session, "GET", "/api/v1/payroll?payDate=15/12/2026")).statusCode).toBe(400);
    expect((await send(empresa.session, "GET", "/api/v1/payroll")).statusCode).toBe(400);
  });

  it("los prestamistas y las casas comerciales la tienen apagada (403); las empresas, encendida", async () => {
    const prestamista = await createBusiness("Préstamos Rápidos", "dueno@prestamos.test", "LENDER");
    const comercial = await createBusiness("Comercial La Económica", "ventas@laeconomica.test", "COMMERCE");

    for (const business of [prestamista, comercial]) {
      expect((await send(business.session, "GET", "/api/v1/payroll?payDate=2026-12-15")).statusCode).toBe(403);
      expect((await send(business.session, "POST", "/api/v1/payroll/apply", { payDate: "2026-12-01" })).statusCode).toBe(403);
    }
    const modulesOf = async (business: Business) => (await send(business.session, "GET", "/api/v1/business")).json().business.modules;
    expect((await modulesOf(empresa)).PAYROLL).toBe(true);
    expect((await modulesOf(prestamista)).PAYROLL).toBe(false);
    expect((await modulesOf(comercial)).PAYROLL).toBe(false);
  });
});

describe("contrato con deducción por planilla", () => {
  it("el contrato de una empresa lleva la cláusula con el código de empleado; el de un prestamista, no", async () => {
    const ana = (await collaborator(empresa.session, "Ana Pérez", "0801-1990-11111", "EMP-002")).json().borrower.id as string;
    const loanId = await creditFor(empresa.session, ana);
    const data = await system.services.contractQueries.forLoan({ organizationId: empresa.organizationId, actorId: "x" }, loanId);
    expect(data.payrollDeduction).toEqual({ employeeCode: "EMP-002" });
    const pdf = await send(empresa.session, "GET", `/api/v1/loans/${loanId}/contract.pdf`);
    expect(pdf.statusCode).toBe(200);
    expect(pdf.rawPayload.subarray(0, 4).toString()).toBe("%PDF");

    const prestamista = await createBusiness("Préstamos Rápidos", "dueno@prestamos.test", "LENDER");
    const cliente = (await collaborator(prestamista.session, "Luis Gómez", "0801-1990-22222")).json().borrower.id as string;
    const other = await creditFor(prestamista.session, cliente);
    expect((await system.services.contractQueries.forLoan({ organizationId: prestamista.organizationId, actorId: "x" }, other)).payrollDeduction).toBeNull();
  });
});
