import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMemoryServices } from "../testing/memory-services";
import { buildApp } from "./app";
import { SESSION_COOKIE } from "./security";

const ORGANIZATION = "01900000-0000-7000-8000-000000000001";
const PASSWORD = "una-clave-larga-123";

const terms = {
  principalCents: 1_000_000,
  rateBp: 500,
  ratePeriod: "MONTHLY",
  paymentFrequency: "BIWEEKLY",
  installments: 4,
  startDate: "2026-12-01",
};

let system: ReturnType<typeof createMemoryServices>;
let app: FastifyInstance;

beforeEach(async () => {
  system = createMemoryServices({ today: "2026-12-01" });
  app = await buildApp(system.services, { loginRateLimitPerMinute: 1000, globalRateLimitPerMinute: 10_000 });
  for (const [role, email] of [
    ["OWNER", "dueno@ejemplo.com"],
    ["COLLECTOR", "cobrador@ejemplo.com"],
    ["ACCOUNTANT", "contador@ejemplo.com"],
  ] as const) {
    await system.services.createUser.execute({
      organizationId: ORGANIZATION,
      role,
      fullName: `Usuario ${role}`,
      email,
      password: PASSWORD,
    });
  }
});

afterEach(async () => {
  await app.close();
});

function cookieOf(response: LightMyRequestResponse): string {
  const cookie = response.cookies.find((item) => item.name === SESSION_COOKIE);
  return `${SESSION_COOKIE}=${cookie!.value}`;
}

async function loginAs(email: string): Promise<string> {
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/auth/login",
    payload: { login: email, password: PASSWORD },
  });
  expect(response.statusCode).toBe(200);
  return cookieOf(response);
}

const asOwner = () => loginAs("dueno@ejemplo.com");

async function call(
  cookie: string,
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
  url: string,
  payload?: unknown,
): Promise<LightMyRequestResponse> {
  return app.inject({ method, url, payload: payload as object | undefined, headers: { cookie } });
}

async function createBorrower(cookie: string, nationalId = "0801-1990-12345") {
  const response = await call(cookie, "POST", "/api/v1/borrowers", {
    fullName: "María Fernanda López",
    nationalId,
    phone: "9988-7766",
    privacyConsent: true,
  });
  expect(response.statusCode).toBe(201);
  const borrower = response.json().borrower as { id: string };
  // Estas pruebas de roles dan por hecho que el cobrador tiene a este cliente en su cartera (lo que la cartera restringe se prueba en portfolio.test.ts).
  const collector = (await system.users.findByLogin({ email: "cobrador@ejemplo.com" }))!;
  await system.services.assignPortfolio.execute({ organizationId: ORGANIZATION, actorId: collector.id }, { borrowerIds: [borrower.id], collectorId: collector.id }).catch(() => undefined); // (si el cliente es de otro negocio, no hay nada que asignar)
  return borrower;
}

async function activeLoan(cookie: string, nationalId?: string) {
  const borrower = await createBorrower(cookie, nationalId);
  const approved = await call(cookie, "POST", "/api/v1/loans", {
    borrowerId: borrower.id,
    terms,
    lateFee: { type: "PERCENT_OF_OVERDUE", rateBp: 500 },
    graceDays: 2,
  });
  expect(approved.statusCode).toBe(201);
  const loanId = approved.json().loan.id as string;
  const disbursed = await call(cookie, "POST", `/api/v1/loans/${loanId}/disburse`, { method: "CASH" });
  expect(disbursed.statusCode).toBe(200);
  return { borrower, loanId };
}

describe("sesión", () => {
  it("la cookie de sesión es HttpOnly y la respuesta no trae secretos", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { login: "dueno@ejemplo.com", password: PASSWORD },
    });

    const cookie = response.cookies.find((item) => item.name === SESSION_COOKIE)!;
    expect(cookie.httpOnly).toBe(true);
    expect(cookie.sameSite).toBe("Lax");
    expect(response.body).not.toContain("passwordHash");
    expect(response.json().user).toMatchObject({ role: "OWNER", fullName: "Usuario OWNER" });
    expect(response.headers["cache-control"]).toBe("no-store");
  });

  it("rechaza credenciales incorrectas con 401 y el mismo mensaje", async () => {
    const wrong = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { login: "dueno@ejemplo.com", password: "incorrecta" },
    });
    const unknown = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { login: "nadie@ejemplo.com", password: "incorrecta" },
    });

    expect(wrong.statusCode).toBe(401);
    expect(unknown.statusCode).toBe(401);
    expect(wrong.json().error.message).toBe(unknown.json().error.message);
  });

  it("bloquea la cuenta tras cinco intentos con 423", async () => {
    let last: LightMyRequestResponse | undefined;
    for (let attempt = 0; attempt < 5; attempt++) {
      last = await app.inject({
        method: "POST",
        url: "/api/v1/auth/login",
        payload: { login: "dueno@ejemplo.com", password: "incorrecta" },
      });
    }

    expect(last!.statusCode).toBe(423);
    expect(last!.json().error.code).toBe("ACCOUNT_LOCKED");
  });

  it("/auth/me devuelve al usuario y sus permisos; sin sesión da 401", async () => {
    const cookie = await asOwner();

    const me = await call(cookie, "GET", "/api/v1/auth/me");
    const anonymous = await app.inject({ method: "GET", url: "/api/v1/auth/me" });

    expect(me.json().user.permissions).toContain("loans:approve");
    expect(anonymous.statusCode).toBe(401);
  });

  it("cerrar sesión invalida la cookie", async () => {
    const cookie = await asOwner();

    await app.inject({ method: "POST", url: "/api/v1/auth/logout", headers: { cookie } });

    expect((await call(cookie, "GET", "/api/v1/auth/me")).statusCode).toBe(401);
  });

  it("el límite de intentos por IP responde 429", async () => {
    const limited = await buildApp(system.services, { loginRateLimitPerMinute: 3 });
    const attempts: number[] = [];
    for (let attempt = 0; attempt < 5; attempt++) {
      const response = await limited.inject({
        method: "POST",
        url: "/api/v1/auth/login",
        payload: { login: "nadie@ejemplo.com", password: "x" },
      });
      attempts.push(response.statusCode);
    }
    await limited.close();

    expect(attempts.slice(0, 3)).toEqual([401, 401, 401]);
    expect(attempts[4]).toBe(429);
  });
});

describe("seguridad de la API", () => {
  it("toda ruta de negocio exige sesión", async () => {
    for (const [method, url] of [
      ["GET", "/api/v1/dashboard"],
      ["GET", "/api/v1/borrowers"],
      ["GET", "/api/v1/loans"],
      ["POST", "/api/v1/payments"],
      ["GET", "/api/v1/audit"],
    ] as const) {
      const response = await app.inject({ method, url });
      expect(response.statusCode, `${method} ${url}`).toBe(401);
    }
  });

  it("rechaza solicitudes de escritura que vienen de otro sitio (CSRF)", async () => {
    const cookie = await asOwner();

    const foreign = await app.inject({
      method: "POST",
      url: "/api/v1/borrowers",
      headers: { cookie, origin: "https://sitio-malicioso.example", "sec-fetch-site": "cross-site" },
      payload: { fullName: "Alguien", nationalId: "0801199012345", privacyConsent: true },
    });
    const own = await app.inject({
      method: "POST",
      url: "/api/v1/borrowers",
      headers: { cookie, origin: "http://localhost:3000", host: "localhost:3000" },
      payload: { fullName: "Alguien Más", nationalId: "0801199012346", privacyConsent: true },
    });

    expect(foreign.statusCode).toBe(403);
    expect(own.statusCode).toBe(201);
  });

  it("envía cabeceras de seguridad", async () => {
    const response = await app.inject({ method: "GET", url: "/api/v1/health" });

    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expect(response.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(response.headers["x-powered-by"]).toBeUndefined();
  });

  it("solo se ejecutan scripts de este sitio: WebAssembly sí (el lector de comprobantes), eval() y scripts en línea no", async () => {
    const policy = String((await app.inject({ method: "GET", url: "/api/v1/health" })).headers["content-security-policy"]);
    const directive = (name: string) => policy.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name} `)) ?? "";
    expect(directive("script-src")).toBe("script-src 'self' 'wasm-unsafe-eval'");
    expect(directive("worker-src")).toBe("worker-src 'self'");
    expect(policy).not.toContain("'unsafe-eval'");
    expect(directive("script-src")).not.toContain("'unsafe-inline'");
    expect(directive("connect-src")).toBe("connect-src 'self'");
  });

  it("errores internos no filtran detalles", async () => {
    system.services.getDashboard.execute = async () => {
      throw new Error("select * from secreto: password=abc123");
    };
    const cookie = await asOwner();

    const response = await call(cookie, "GET", "/api/v1/dashboard");

    expect(response.statusCode).toBe(500);
    expect(response.body).not.toContain("secreto");
    expect(response.json().error.code).toBe("INTERNAL");
  });
});

describe("roles", () => {
  it("el cobrador cobra y registra clientes, pero no aprueba, desembolsa ni revierte", async () => {
    const owner = await asOwner();
    const { borrower, loanId } = await activeLoan(owner);
    const collector = await loginAs("cobrador@ejemplo.com");

    const approve = await call(collector, "POST", "/api/v1/loans", { borrowerId: borrower.id, terms });
    const disburse = await call(collector, "POST", `/api/v1/loans/${loanId}/disburse`, { method: "CASH" });
    const pay = await call(collector, "POST", "/api/v1/payments", {
      loanId,
      amountCents: 100_000,
      method: "CASH",
      idempotencyKey: "cobro-cobrador-1",
    });
    const reverse = await call(collector, "POST", `/api/v1/payments/${pay.json().paymentId}/reverse`, {
      reason: "Me equivoqué al registrar",
    });
    const newBorrower = await call(collector, "POST", "/api/v1/borrowers", {
      fullName: "Otro Cliente",
      nationalId: "0501198500077",
      privacyConsent: true,
    });

    expect(approve.statusCode).toBe(403);
    expect(disburse.statusCode).toBe(403);
    expect(pay.statusCode).toBe(201);
    expect(reverse.statusCode).toBe(403);
    expect(newBorrower.statusCode).toBe(201);
  });

  it("el contador consulta pero no puede escribir", async () => {
    const owner = await asOwner();
    const { loanId } = await activeLoan(owner);
    const accountant = await loginAs("contador@ejemplo.com");

    expect((await call(accountant, "GET", "/api/v1/dashboard")).statusCode).toBe(200);
    expect((await call(accountant, "GET", `/api/v1/loans/${loanId}`)).statusCode).toBe(200);
    expect((await call(accountant, "GET", "/api/v1/audit")).statusCode).toBe(200);
    expect(
      (await call(accountant, "POST", "/api/v1/payments", { loanId, amountCents: 1000, method: "CASH", idempotencyKey: "cobro-contador-1" })).statusCode,
    ).toBe(403);
    expect((await call(accountant, "GET", "/api/v1/users")).statusCode).toBe(403);
  });

  it("el dueño crea usuarios y la contraseña débil se rechaza", async () => {
    const owner = await asOwner();

    const created = await call(owner, "POST", "/api/v1/users", {
      role: "COLLECTOR",
      fullName: "Nuevo Cobrador",
      phone: "3300-1122",
      password: "otra-clave-larga-9",
    });
    const weak = await call(owner, "POST", "/api/v1/users", {
      role: "COLLECTOR",
      fullName: "Cobrador Débil",
      phone: "3300-1123",
      password: "aaaaaaaaaaaa",
    });
    const list = await call(owner, "GET", "/api/v1/users");

    expect(created.statusCode).toBe(201);
    expect(weak.statusCode).toBe(422);
    expect(list.json().users).toHaveLength(4);
    expect(created.body).not.toContain("password");
  });
});

describe("flujo completo de un préstamo", () => {
  it("simula, aprueba, desembolsa, cobra, emite recibo y actualiza el tablero", async () => {
    const owner = await asOwner();

    const simulation = await call(owner, "POST", "/api/v1/loans/simulate", { terms });
    expect(simulation.statusCode).toBe(200);
    expect(simulation.json().schedule).toHaveLength(4);
    expect(simulation.json().totalToPayCents).toBe(1_100_000);

    const { loanId } = await activeLoan(owner);
    const payment = await call(owner, "POST", "/api/v1/payments", {
      loanId,
      amountCents: 275_000,
      method: "TRANSFER",
      reference: "BAC-12345",
      idempotencyKey: "cobro-001-abcdef",
    });
    expect(payment.statusCode).toBe(201);
    expect(payment.json().receipt.folio).toBe(1);

    const detail = (await call(owner, "GET", `/api/v1/loans/${loanId}`)).json().loan;
    expect(detail.status).toBe("ACTIVE");
    expect(detail.installmentsDetail[0].status).toBe("PAID");
    expect(detail.payments[0]).toMatchObject({ receiptFolio: "REC-000001", amountCents: 275_000 });
    expect(detail.lateFee.description).toContain("5 % del monto vencido");

    const dashboard = (await call(owner, "GET", "/api/v1/dashboard")).json();
    expect(dashboard.loans.active).toBe(1);
    expect(dashboard.income.collectedThisMonthCents).toBe(275_000);
    expect(dashboard.recentPayments[0].borrowerName).toBe("María Fernanda López");
  });

  it("repetir el mismo cobro no lo duplica (idempotencia)", async () => {
    const owner = await asOwner();
    const { loanId } = await activeLoan(owner);
    const body = { loanId, amountCents: 100_000, method: "CASH", idempotencyKey: "cobro-repetido-1" };

    const first = await call(owner, "POST", "/api/v1/payments", body);
    const second = await call(owner, "POST", "/api/v1/payments", body);

    expect(first.statusCode).toBe(201);
    expect(second.statusCode).toBe(200);
    expect(second.json()).toMatchObject({ replayed: true, paymentId: first.json().paymentId });
  });

  it("el recibo sale en PDF y el QR se verifica sin iniciar sesión", async () => {
    const owner = await asOwner();
    const { loanId } = await activeLoan(owner);
    const payment = (
      await call(owner, "POST", "/api/v1/payments", { loanId, amountCents: 100_000, method: "CASH", idempotencyKey: "cobro-pdf-0001" })
    ).json();

    const pdf = await call(owner, "GET", `/api/v1/payments/${payment.paymentId}/receipt.pdf`);
    expect(pdf.statusCode).toBe(200);
    expect(pdf.headers["content-type"]).toBe("application/pdf");
    expect(pdf.rawPayload.subarray(0, 5).toString()).toBe("%PDF-");

    const verified = await app.inject({
      method: "GET",
      url: `/api/v1/public/receipts/${payment.receipt.verificationCode}`,
    });
    expect(verified.statusCode).toBe(200);
    expect(verified.json()).toMatchObject({ valid: true, amountCents: 100_000, borrowerHint: "María L." });
    expect(verified.body).not.toContain("0801");

    const fake = await app.inject({ method: "GET", url: "/api/v1/public/receipts/CODIGO-FALSO-1" });
    expect(fake.statusCode).toBe(404);
  });

  it("genera el contrato y pagaré en PDF, solo para el dueño, y lo deja en la bitácora", async () => {
    const owner = await asOwner();
    const { loanId } = await activeLoan(owner);
    const collector = await loginAs("cobrador@ejemplo.com");

    const pdf = await call(owner, "GET", `/api/v1/loans/${loanId}/contract.pdf`);
    const denied = await call(collector, "GET", `/api/v1/loans/${loanId}/contract.pdf`);
    const audit = (await call(owner, "GET", "/api/v1/audit")).json();

    expect(pdf.statusCode).toBe(200);
    expect(pdf.headers["content-type"]).toBe("application/pdf");
    expect(pdf.rawPayload.subarray(0, 5).toString()).toBe("%PDF-");
    expect(denied.statusCode).toBe(403);
    expect(audit.records.map((record: { action: string }) => record.action)).toContain("CONTRACT_GENERATED");
  });

  it("revertir un pago anula su recibo", async () => {
    const owner = await asOwner();
    const { loanId } = await activeLoan(owner);
    const payment = (
      await call(owner, "POST", "/api/v1/payments", { loanId, amountCents: 100_000, method: "CASH", idempotencyKey: "cobro-rev-0001" })
    ).json();

    const reversed = await call(owner, "POST", `/api/v1/payments/${payment.paymentId}/reverse`, {
      reason: "Se registró dos veces",
    });
    const verified = await app.inject({
      method: "GET",
      url: `/api/v1/public/receipts/${payment.receipt.verificationCode}`,
    });

    expect(reversed.statusCode).toBe(200);
    expect(verified.json()).toMatchObject({ valid: false, voided: true });
  });

  it("un cobro mayor a la deuda se rechaza con un mensaje claro", async () => {
    const owner = await asOwner();
    const { loanId } = await activeLoan(owner);

    const response = await call(owner, "POST", "/api/v1/payments", {
      loanId,
      amountCents: 99_999_900,
      method: "CASH",
      idempotencyKey: "cobro-grande-01",
    });

    expect(response.statusCode).toBe(409);
    expect(response.json().error.message).toContain("supera lo que se debe");
  });

  it("el cálculo de mora se puede lanzar a mano y es idempotente", async () => {
    const owner = await asOwner();
    await activeLoan(owner);
    system.harness.clock.date = "2026-12-20";

    const first = (await call(owner, "POST", "/api/v1/late-fees/accrue")).json();
    const second = (await call(owner, "POST", "/api/v1/late-fees/accrue")).json();

    expect(first).toMatchObject({ loansUpdated: 1, installmentsUpdated: 1 });
    expect(second.loansUpdated).toBe(0);
  });

  it("la bitácora registra lo ocurrido", async () => {
    const owner = await asOwner();
    await activeLoan(owner);

    const audit = (await call(owner, "GET", "/api/v1/audit")).json();

    expect(audit.chainValid).toBe(true);
    expect(audit.records.map((record: { action: string }) => record.action)).toEqual(
      expect.arrayContaining(["BORROWER_CREATED", "LOAN_APPROVED", "LOAN_DISBURSED"]),
    );
  });
});

describe("validación y errores", () => {
  it("rechaza datos mal formados con 400 y dice qué campo", async () => {
    const owner = await asOwner();

    const response = await call(owner, "POST", "/api/v1/loans/simulate", { terms: { ...terms, principalCents: 10.5 } });

    expect(response.statusCode).toBe(400);
    expect(response.json().error.details[0].field).toBe("terms.principalCents");
  });

  it("un id que no es UUID da 400 y uno inexistente da 404", async () => {
    const owner = await asOwner();

    expect((await call(owner, "GET", "/api/v1/loans/no-es-uuid")).statusCode).toBe(400);
    expect((await call(owner, "GET", "/api/v1/loans/01900000-0000-7000-8000-0000000000ff")).statusCode).toBe(404);
  });

  it("no permite repetir un DNI", async () => {
    const owner = await asOwner();
    await createBorrower(owner);

    const duplicate = await call(owner, "POST", "/api/v1/borrowers", {
      fullName: "Otra Persona",
      nationalId: "0801199012345",
      privacyConsent: true,
    });

    expect(duplicate.statusCode).toBe(409);
  });

  it("la lista de clientes nunca muestra el DNI completo", async () => {
    const owner = await asOwner();
    await createBorrower(owner);

    const response = await call(owner, "GET", "/api/v1/borrowers?q=mar%C3%ADa");

    expect(response.json().borrowers).toHaveLength(1);
    expect(response.body).toContain("****-****-12345");
    expect(response.body).not.toContain("0801199012345");
  });

  it("las rutas desconocidas dan 404 en JSON", async () => {
    const response = await app.inject({ method: "GET", url: "/api/v1/nada" });

    expect(response.statusCode).toBe(404);
    expect(response.json().error.code).toBe("NOT_FOUND");
  });

  it("la salud del sistema responde ok", async () => {
    const response = await app.inject({ method: "GET", url: "/api/v1/health" });

    expect(response.json()).toEqual({ status: "ok" });
  });
});

describe("portal del cliente", () => {
  it("un cliente solo ve sus propios préstamos", async () => {
    const owner = await asOwner();
    const { borrower, loanId } = await activeLoan(owner);
    const other = await createBorrower(owner, "0501-1985-00077");
    const otherLoan = (
      await call(owner, "POST", "/api/v1/loans", { borrowerId: other.id, terms })
    ).json().loan.id as string;
    await system.services.createUser.execute({
      organizationId: ORGANIZATION,
      role: "CLIENT",
      fullName: "María Fernanda López",
      phone: "9988-7766",
      password: PASSWORD,
      borrowerId: borrower.id,
    });
    const client = await loginAs("99887766");

    const list = await call(client, "GET", "/api/v1/portal/loans");
    const own = await call(client, "GET", `/api/v1/portal/loans/${loanId}`);
    const foreign = await call(client, "GET", `/api/v1/portal/loans/${otherLoan}`);
    const staffArea = await call(client, "GET", "/api/v1/loans");

    expect(list.json().loans).toHaveLength(1);
    expect(own.statusCode).toBe(200);
    expect(foreign.statusCode).toBe(404);
    expect(staffArea.statusCode).toBe(403);
  });
});

describe("precalificación", () => {
  const goodAnswers = { tieneIngresoFijo: true, montoSolicitado: 8000, deudaAtrasada: false, mesesEnTrabajo: 24, tieneReferencia: true };
  const apply = (answers: object, extra: object = {}) =>
    app.inject({
      method: "POST",
      url: "/api/v1/public/apply/mi-negocio",
      payload: { applicantName: "Juan Carlos Pérez", phone: "9911-2233", answers, privacyConsent: true, ...extra },
    });

  beforeEach(() => {
    system.harness.database.slugs.set("mi-negocio", ORGANIZATION);
  });

  it("el formulario público muestra las preguntas y nunca las reglas ni el puntaje", async () => {
    const response = await app.inject({ method: "GET", url: "/api/v1/public/apply/mi-negocio" });

    expect(response.statusCode).toBe(200);
    expect(response.json().questions).toHaveLength(5);
    expect(response.body).not.toContain("KNOCKOUT");
    expect(response.body).not.toContain("points");
    expect((await app.inject({ method: "GET", url: "/api/v1/public/apply/no-existe" })).statusCode).toBe(404);
  });

  it("recibe una solicitud sin sesión y el solicitante no ve su resultado", async () => {
    const response = await apply(goodAnswers);

    expect(response.statusCode).toBe(201);
    expect(response.json()).toEqual({ received: true });
  });

  it("la bandeja muestra el resultado explicado y la respuesta de cada pregunta", async () => {
    await apply(goodAnswers);
    await apply({ ...goodAnswers, deudaAtrasada: true });
    const owner = await asOwner();

    const list = (await call(owner, "GET", "/api/v1/prescreening")).json().submissions;
    const detail = (await call(owner, "GET", `/api/v1/prescreening/${list[1].id}`)).json().submission;

    expect(list).toHaveLength(2);
    expect(list[0].outcome).toBe("NOT_APPLIES");
    expect(detail).toMatchObject({ outcome: "APPLIES", score: 6, phone: "99112233", status: "NEW" });
    expect(detail.answers[0]).toMatchObject({ question: expect.stringContaining("ingreso fijo"), answer: "Sí" });
    expect(list[0].reasons[0].reason).toBe("Tiene una deuda atrasada");
  });

  it("rechaza respuestas incompletas, sin consentimiento o con teléfono inválido", async () => {
    expect((await apply({ tieneIngresoFijo: true })).statusCode).toBe(422);
    expect((await apply(goodAnswers, { privacyConsent: false })).statusCode).toBe(422);
    expect((await apply(goodAnswers, { phone: "123" })).statusCode).toBe(400);
    expect((await apply(goodAnswers, { phone: "1234-56789" })).statusCode).toBe(422);
    expect((await apply({ ...goodAnswers, tieneIngresoFijo: "sí" })).statusCode).toBe(422);
  });

  it("decidir en contra del resultado exige nota, y una solicitud se decide una sola vez", async () => {
    await apply({ ...goodAnswers, deudaAtrasada: true });
    const owner = await asOwner();
    const [submission] = (await call(owner, "GET", "/api/v1/prescreening")).json().submissions;

    const noNote = await call(owner, "POST", `/api/v1/prescreening/${submission.id}/decision`, { decision: "CONTINUE" });
    const withNote = await call(owner, "POST", `/api/v1/prescreening/${submission.id}/decision`, {
      decision: "CONTINUE",
      note: "Ya me puso al día, lo conozco",
    });
    const again = await call(owner, "POST", `/api/v1/prescreening/${submission.id}/decision`, { decision: "DISCARD" });

    expect(noNote.statusCode).toBe(422);
    expect(withNote.json().submission).toMatchObject({ status: "DECIDED", decision: "CONTINUE", contradictsOutcome: true });
    expect(again.statusCode).toBe(409);
    const audit = (await call(owner, "GET", "/api/v1/audit")).json().records.map((record: { action: string }) => record.action);
    expect(audit).toEqual(expect.arrayContaining(["PRESCREENING_RECEIVED", "PRESCREENING_DECIDED"]));
  });

  it("la entrevista tiene su lista de verificación: se guarda, se rechazan puntos inventados y el contador no entra", async () => {
    await apply(goodAnswers);
    const collector = await loginAs("cobrador@ejemplo.com");
    const [submission] = (await call(collector, "GET", "/api/v1/prescreening")).json().submissions;
    const url = `/api/v1/prescreening/${submission.id}/checklist`;

    const empty = (await call(collector, "GET", url)).json().checklist;
    const saved = await call(collector, "PUT", url, { checked: ["IDENTITY", "REFERENCES", "IDENTITY"] });
    const invented = await call(collector, "PUT", url, { checked: ["TIENE_CARRO"] });
    const missing = await call(collector, "GET", "/api/v1/prescreening/0198f9a0-0000-7000-8000-000000000000/checklist");
    const accountant = await call(await loginAs("contador@ejemplo.com"), "GET", url);

    expect(empty).toMatchObject({ checkedCount: 0, totalCount: 7, updatedOn: null });
    expect(saved.json().checklist.checkedCount).toBe(2);
    expect(saved.json().checklist.items.filter((item: { checked: boolean }) => item.checked).map((item: { key: string }) => item.key)).toEqual(["IDENTITY", "REFERENCES"]);
    expect(invented.statusCode).toBe(400);
    expect(missing.statusCode).toBe(404);
    expect(accountant.statusCode).toBe(403);
    const reread = (await call(collector, "GET", url)).json().checklist;
    expect(reread.checkedCount).toBe(2);
  });

  it("el cobrador puede ver la bandeja pero la decisión es solo del dueño", async () => {
    await apply(goodAnswers);
    const collector = await loginAs("cobrador@ejemplo.com");
    const [submission] = (await call(collector, "GET", "/api/v1/prescreening")).json().submissions;

    const decide = await call(collector, "POST", `/api/v1/prescreening/${submission.id}/decision`, { decision: "CONTINUE" });
    const accountant = await call(await loginAs("contador@ejemplo.com"), "GET", "/api/v1/prescreening");

    expect(decide.statusCode).toBe(403);
    expect(accountant.statusCode).toBe(403);
  });

  it("el dueño personaliza las preguntas y sube la versión; las reglas inválidas se rechazan", async () => {
    const owner = await asOwner();
    const current = (await call(owner, "GET", "/api/v1/prescreening/form")).json().form;
    expect(current).toMatchObject({ slug: "mi-negocio", version: 1, isDefault: true });

    const saved = await call(owner, "PUT", "/api/v1/prescreening/form", {
      questions: [{ key: "ingresos", text: "¿Tiene ingresos?", type: "YES_NO" }],
      rules: [{ kind: "SCORED", questionKey: "ingresos", when: { op: "EQUALS", value: true }, points: 5, reason: "Tiene ingresos" }],
      thresholds: { appliesMin: 5, reviewMin: 1 },
    });
    const invalid = await call(owner, "PUT", "/api/v1/prescreening/form", {
      questions: [{ key: "ingresos", text: "¿Tiene ingresos?", type: "YES_NO" }],
      rules: [{ kind: "SCORED", questionKey: "noExiste", when: { op: "EQUALS", value: true }, points: 5, reason: "x y z" }],
      thresholds: { appliesMin: 5, reviewMin: 1 },
    });
    const publicForm = (await app.inject({ method: "GET", url: "/api/v1/public/apply/mi-negocio" })).json();

    expect(saved.json().form).toMatchObject({ version: 2, isDefault: false });
    expect(invalid.statusCode).toBe(422);
    expect(publicForm.questions).toHaveLength(1);
  });
});

describe("precalificación registrada por el prestamista", () => {
  it("el cobrador registra una solicitud que llegó por chat y queda a nombre de quien la registró", async () => {
    const collector = await loginAs("cobrador@ejemplo.com");

    const response = await call(collector, "POST", "/api/v1/prescreening", {
      applicantName: "Rosa Elena Castellanos",
      phone: "9900-1122",
      answers: { tieneIngresoFijo: true, montoSolicitado: 5000, deudaAtrasada: false, mesesEnTrabajo: 14, tieneReferencia: false },
      privacyConsent: true,
    });
    const owner = await asOwner();
    const list = (await call(owner, "GET", "/api/v1/prescreening")).json().submissions;
    const audit = (await call(owner, "GET", "/api/v1/audit")).json().records;

    expect(response.statusCode).toBe(201);
    expect(list[0]).toMatchObject({ applicantName: "Rosa Elena Castellanos", outcome: "APPLIES" });
    expect(audit.find((record: { action: string }) => record.action === "PRESCREENING_RECEIVED").actorId).not.toBe("formulario-publico");
    expect((await app.inject({ method: "POST", url: "/api/v1/prescreening", payload: {} })).statusCode).toBe(401);
  });
});

describe("aislamiento entre organizaciones (acceso indebido)", () => {
  const OTHER_ORGANIZATION = "01900000-0000-7000-8000-000000000002";

  async function otherOwner(): Promise<string> {
    await system.services.createUser.execute({
      organizationId: OTHER_ORGANIZATION,
      role: "OWNER",
      fullName: "Dueño de otra organización",
      email: "otro@ejemplo.com",
      password: PASSWORD,
    });
    return loginAs("otro@ejemplo.com");
  }

  it("una organización no puede ver, cambiar ni descargar nada de otra", async () => {
    const owner = await asOwner();
    const { borrower, loanId } = await activeLoan(owner);
    const payment = (
      await call(owner, "POST", "/api/v1/payments", { loanId, amountCents: 100_000, method: "CASH", idempotencyKey: "aislamiento-0001" })
    ).json();
    const intruder = await otherOwner();

    const attempts = await Promise.all([
      call(intruder, "GET", `/api/v1/loans/${loanId}`),
      call(intruder, "GET", `/api/v1/borrowers/${borrower.id}`),
      call(intruder, "PATCH", `/api/v1/borrowers/${borrower.id}`, { status: "BLOCKED" }),
      call(intruder, "GET", `/api/v1/loans/${loanId}/contract.pdf`),
      call(intruder, "POST", `/api/v1/loans/${loanId}/disburse`, { method: "CASH" }),
      call(intruder, "POST", "/api/v1/payments", { loanId, amountCents: 1000, method: "CASH", idempotencyKey: "intruso-0000001" }),
      call(intruder, "GET", `/api/v1/payments/${payment.paymentId}/receipt`),
      call(intruder, "GET", `/api/v1/payments/${payment.paymentId}/receipt.pdf`),
      call(intruder, "POST", `/api/v1/payments/${payment.paymentId}/reverse`, { reason: "Intento de anular un pago ajeno" }),
    ]);

    expect(attempts.map((response) => response.statusCode)).toEqual(Array(attempts.length).fill(404));
    // Nada cambió en la organización víctima.
    const detail = (await call(owner, "GET", `/api/v1/loans/${loanId}`)).json().loan;
    expect(detail.status).toBe("ACTIVE");
    expect(detail.payments).toHaveLength(1);
    expect((await call(owner, "GET", `/api/v1/borrowers/${borrower.id}`)).json().borrower.status).toBe("ACTIVE");
  });

  it("los listados, el tablero y la bitácora de la otra organización salen vacíos", async () => {
    const owner = await asOwner();
    await activeLoan(owner);
    const intruder = await otherOwner();

    expect((await call(intruder, "GET", "/api/v1/loans")).json().loans).toEqual([]);
    expect((await call(intruder, "GET", "/api/v1/borrowers")).json().borrowers).toEqual([]);
    const dashboard = (await call(intruder, "GET", "/api/v1/dashboard")).json();
    expect(dashboard.loans.total).toBe(0);
    expect(dashboard.capital.portfolioCents).toBe(0);
    expect((await call(intruder, "GET", "/api/v1/audit")).json().records).toEqual([]);
    expect((await call(intruder, "GET", "/api/v1/users")).json().users).toHaveLength(1);
  });

  it("no se puede aprobar un préstamo a un cliente de otra organización ni ver su solicitud de precalificación", async () => {
    const owner = await asOwner();
    const { borrower } = await activeLoan(owner);
    system.harness.database.slugs.set("mi-negocio", ORGANIZATION);
    await app.inject({
      method: "POST",
      url: "/api/v1/public/apply/mi-negocio",
      payload: {
        applicantName: "Juan Carlos Pérez",
        phone: "9911-2233",
        answers: { tieneIngresoFijo: true, montoSolicitado: 8000, deudaAtrasada: false, mesesEnTrabajo: 24, tieneReferencia: true },
        privacyConsent: true,
      },
    });
    const [submission] = (await call(owner, "GET", "/api/v1/prescreening")).json().submissions;
    const intruder = await otherOwner();

    const loan = await call(intruder, "POST", "/api/v1/loans", { borrowerId: borrower.id, terms });
    const detail = await call(intruder, "GET", `/api/v1/prescreening/${submission.id}`);
    const decide = await call(intruder, "POST", `/api/v1/prescreening/${submission.id}/decision`, { decision: "DISCARD" });

    // El préstamo se rechaza (cliente inexistente para esa organización) y la solicitud ajena "no existe".
    expect([404, 409, 422]).toContain(loan.statusCode);
    expect(detail.statusCode).toBe(404);
    expect(decide.statusCode).toBe(404);
  });

  it("una sesión no sirve para otra persona: el rol y la organización salen de la base, no de lo que envía el cliente", async () => {
    const owner = await asOwner();
    const intruder = await otherOwner();

    const me = (await call(intruder, "GET", "/api/v1/auth/me")).json().user;
    const forged = await app.inject({
      method: "GET",
      url: "/api/v1/loans",
      headers: { cookie: `${SESSION_COOKIE}=token-inventado`, "x-organization-id": ORGANIZATION },
    });

    expect(me.fullName).toBe("Dueño de otra organización");
    expect(forged.statusCode).toBe(401);
    expect((await call(owner, "GET", "/api/v1/auth/me")).json().user.fullName).toBe("Usuario OWNER");
  });
});

describe("carga de cartera existente", () => {
  const importRow = (overrides: object = {}) => ({
    line: 2,
    fullName: "María Fernanda López",
    nationalId: "0801-1990-12345",
    phone: "9988-7766",
    principalCents: 1_000_000,
    rateBp: 500,
    ratePeriod: "MONTHLY",
    paymentFrequency: "BIWEEKLY",
    installments: 4,
    interestMethod: "FLAT",
    startDate: "2026-11-01",
    payments: [{ date: "2026-11-15", amountCents: 275_000 }],
    ...overrides,
  });

  it("el dueño revisa el archivo y luego lo importa; el préstamo aparece con su saldo", async () => {
    const owner = await asOwner();

    const preview = await call(owner, "POST", "/api/v1/import/portfolio", { rows: [importRow()], dryRun: true });
    const done = await call(owner, "POST", "/api/v1/import/portfolio", { rows: [importRow()], dryRun: false });
    const loans = (await call(owner, "GET", "/api/v1/loans")).json().loans;
    const dashboard = (await call(owner, "GET", "/api/v1/dashboard")).json();

    expect(preview.json()).toMatchObject({ dryRun: true, imported: false });
    expect(done.json()).toMatchObject({ imported: true, totals: { loans: 1, outstandingPrincipalCents: 750_000 } });
    expect(loans).toHaveLength(1);
    expect(loans[0]).toMatchObject({ code: "PR-0001", status: "ACTIVE", outstandingCents: 825_000 });
    expect(dashboard.capital.portfolioCents).toBe(750_000);
  });

  it("si hay errores responde 422 con el detalle de cada fila y no guarda nada", async () => {
    const owner = await asOwner();

    const response = await call(owner, "POST", "/api/v1/import/portfolio", {
      rows: [importRow(), importRow({ line: 3, nationalId: "0501-1985-00077", startDate: "2030-01-01" })],
      dryRun: false,
    });

    expect(response.statusCode).toBe(422);
    expect(response.json().error.code).toBe("IMPORT_ERRORS");
    expect(response.json().error.details.rows.map((row: { ok: boolean }) => row.ok)).toEqual([true, false]);
    expect((await call(owner, "GET", "/api/v1/loans")).json().loans).toEqual([]);
  });

  it("solo el dueño puede importar", async () => {
    const collector = await loginAs("cobrador@ejemplo.com");

    const response = await call(collector, "POST", "/api/v1/import/portfolio", { rows: [importRow()], dryRun: true });

    expect(response.statusCode).toBe(403);
  });
});

describe("contabilidad y capital", () => {
  it("el dueño registra capital y el contador consulta los reportes; el cobrador no ve nada", async () => {
    const owner = await asOwner();
    const accountant = await loginAs("contador@ejemplo.com");
    const collector = await loginAs("cobrador@ejemplo.com");

    const contribution = await call(owner, "POST", "/api/v1/capital", { type: "CONTRIBUTION", amountCents: 5_000_000, method: "CASH", note: "Capital inicial" });
    const overdraw = await call(owner, "POST", "/api/v1/capital", { type: "WITHDRAWAL", amountCents: 9_000_000, method: "CASH" });
    const report = await call(accountant, "GET", "/api/v1/accounting/report");

    expect(contribution.statusCode).toBe(201);
    expect(contribution.json().balanceCents).toBe(5_000_000);
    expect(overdraw.statusCode).toBe(409);
    expect(report.statusCode).toBe(200);
    expect(report.json()).toMatchObject({ balanced: true, balanceSheet: { cashCents: 5_000_000, totalAssetsCents: 5_000_000, totalEquityCents: 5_000_000 } });
    expect((await call(collector, "GET", "/api/v1/accounting/report")).statusCode).toBe(403);
    expect((await call(accountant, "POST", "/api/v1/capital", { type: "CONTRIBUTION", amountCents: 100, method: "CASH" })).statusCode).toBe(403);
    expect((await call(owner, "GET", "/api/v1/accounting/report?from=ayer")).statusCode).toBe(400);
  });
});

describe("liquidación anticipada", () => {
  it("cotiza para el cobrador, pero liquidar es solo del dueño; el recibo sale en el cobro", async () => {
    const owner = await asOwner();
    const collector = await loginAs("cobrador@ejemplo.com");
    const { loanId } = await activeLoan(owner);
    system.harness.clock.date = "2026-12-08";

    const quote = await call(collector, "GET", `/api/v1/loans/${loanId}/settlement`);
    const key = "liquidacion-http-0001";
    const body = { method: "TRANSFER", reference: "BAC-777", expectedTotalCents: quote.json().totalCents, idempotencyKey: key };
    const denied = await call(collector, "POST", `/api/v1/loans/${loanId}/settle`, body);
    const settled = await call(owner, "POST", `/api/v1/loans/${loanId}/settle`, body);
    const again = await call(owner, "POST", `/api/v1/loans/${loanId}/settle`, body);

    expect(quote.statusCode).toBe(200);
    expect(quote.json()).toMatchObject({ principalCents: 1_000_000, accruedInterestCents: 12_500, totalCents: 1_012_500, waivedInterestCents: 87_500 });
    expect(denied.statusCode).toBe(403);
    expect(settled.statusCode).toBe(201);
    expect(settled.json()).toMatchObject({ loanStatus: "PAID_OFF", replayed: false });
    expect(again.statusCode).toBe(200);
    expect(again.json().paymentId).toBe(settled.json().paymentId);
    const detail = (await call(owner, "GET", `/api/v1/loans/${loanId}`)).json().loan;
    expect(detail.status).toBe("PAID_OFF");
    expect(detail.payments[0]).toMatchObject({ reference: "Liquidación anticipada", receiptFolio: "REC-000001" });
  });

  it("si el monto mostrado ya no es el real responde 409 y no cobra", async () => {
    const owner = await asOwner();
    const { loanId } = await activeLoan(owner);
    system.harness.clock.date = "2026-12-08";

    const response = await call(owner, "POST", `/api/v1/loans/${loanId}/settle`, { method: "CASH", expectedTotalCents: 999_999, idempotencyKey: "liquidacion-http-0002" });

    expect(response.statusCode).toBe(409);
    expect(response.json().error.message).toMatch(/La liquidación cambió/);
    expect((await call(owner, "GET", `/api/v1/loans/${loanId}`)).json().loan.status).toBe("ACTIVE");
  });
});

describe("pagos reportados por el cliente", () => {
  async function clientWithLoan() {
    const owner = await asOwner();
    const { borrower, loanId } = await activeLoan(owner);
    await system.services.createUser.execute({
      organizationId: ORGANIZATION,
      role: "CLIENT",
      fullName: "María Fernanda López",
      phone: "9988-7766",
      password: PASSWORD,
      borrowerId: borrower.id,
    });
    return { owner, loanId, client: await loginAs("99887766") };
  }

  it("el cliente reporta, el personal aprueba y se crea el pago real con su recibo", async () => {
    const { owner, loanId, client } = await clientWithLoan();
    system.harness.clock.date = "2026-12-16";

    const reported = await call(client, "POST", "/api/v1/portal/payment-reports", { loanId, amountCents: 275_000, method: "TRANSFER", reference: "BAC-1", paidOn: "2026-12-15" });
    const pendingBefore = (await call(owner, "GET", "/api/v1/payment-reports?status=PENDING")).json().reports;
    const approved = await call(owner, "POST", `/api/v1/payment-reports/${reported.json().report.id}/decision`, { decision: "APPROVE" });
    const mine = (await call(client, "GET", "/api/v1/portal/payment-reports")).json().reports;
    const loan = (await call(owner, "GET", `/api/v1/loans/${loanId}`)).json().loan;

    expect(reported.statusCode).toBe(201);
    expect(pendingBefore).toHaveLength(1);
    expect(approved.json().report.status).toBe("APPROVED");
    expect(mine[0]).toMatchObject({ status: "APPROVED", amountCents: 275_000 });
    expect(loan.payments[0]).toMatchObject({ amountCents: 275_000, receiptFolio: "REC-000001" });
  });

  it("el cliente no puede reportar sobre préstamos ajenos ni usar las rutas del personal", async () => {
    const { owner, loanId, client } = await clientWithLoan();
    const other = await createBorrower(owner, "0501-1985-00077");
    const otherLoan = (await call(owner, "POST", "/api/v1/loans", { borrowerId: other.id, terms })).json().loan.id as string;
    system.harness.clock.date = "2026-12-16";

    const foreign = await call(client, "POST", "/api/v1/portal/payment-reports", { loanId: otherLoan, amountCents: 1000, method: "CASH", paidOn: "2026-12-15" });
    const staffList = await call(client, "GET", "/api/v1/payment-reports");
    const selfApprove = await call(client, "POST", `/api/v1/payment-reports/${loanId}/decision`, { decision: "APPROVE" });

    expect(foreign.statusCode).toBe(404);
    expect(staffList.statusCode).toBe(403);
    expect(selfApprove.statusCode).toBe(403);
  });

  it("rechazar sin motivo da 422 y con motivo el cliente lo ve", async () => {
    const { owner, loanId, client } = await clientWithLoan();
    system.harness.clock.date = "2026-12-16";
    const reported = (await call(client, "POST", "/api/v1/portal/payment-reports", { loanId, amountCents: 275_000, method: "CASH", paidOn: "2026-12-15" })).json().report;

    const noReason = await call(owner, "POST", `/api/v1/payment-reports/${reported.id}/decision`, { decision: "REJECT" });
    await call(owner, "POST", `/api/v1/payment-reports/${reported.id}/decision`, { decision: "REJECT", note: "No recibí ese dinero" });

    expect(noReason.statusCode).toBe(422);
    expect((await call(client, "GET", "/api/v1/portal/payment-reports")).json().reports[0]).toMatchObject({ status: "REJECTED", decisionNote: "No recibí ese dinero" });
  });
});

describe("cuentas: cambio de contraseña y acceso al portal", () => {
  it("cambiar la contraseña exige la actual, rechaza claves débiles y cierra las otras sesiones", async () => {
    const first = await asOwner();
    const second = await asOwner();
    const change = (currentPassword: string, newPassword: string) =>
      call(first, "POST", "/api/v1/auth/change-password", { currentPassword, newPassword });

    expect((await change("incorrecta", "una-clave-nueva-456")).statusCode).toBe(422);
    expect((await change(PASSWORD, PASSWORD)).statusCode).toBe(422);
    expect((await change(PASSWORD, "aaaaaaaaaaaa")).statusCode).toBe(422);
    expect((await call(first, "POST", "/api/v1/auth/change-password", { currentPassword: PASSWORD, newPassword: "corta" })).statusCode).toBe(400);
    const ok = await change(PASSWORD, "una-clave-nueva-456");

    expect(ok.statusCode).toBe(200);
    expect((await call(first, "GET", "/api/v1/auth/me")).statusCode).toBe(200);
    expect((await call(second, "GET", "/api/v1/auth/me")).statusCode).toBe(401);
    const oldLogin = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { login: "dueno@ejemplo.com", password: PASSWORD } });
    const newLogin = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { login: "dueno@ejemplo.com", password: "una-clave-nueva-456" } });
    expect(oldLogin.statusCode).toBe(401);
    expect(newLogin.statusCode).toBe(200);
  });

  it("el dueño da acceso al portal; el cliente entra con su teléfono y la clave provisional, y solo una vez", async () => {
    const owner = await asOwner();
    const { borrower, loanId } = await activeLoan(owner);

    const access = await call(owner, "POST", `/api/v1/borrowers/${borrower.id}/portal-access`, {});
    const again = await call(owner, "POST", `/api/v1/borrowers/${borrower.id}/portal-access`, {});
    const login = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { login: access.json().login, password: access.json().temporaryPassword } });
    const client = cookieOf(login);
    const loans = (await call(client, "GET", "/api/v1/portal/loans")).json().loans;

    expect(access.statusCode).toBe(201);
    expect(access.json().login).toBe("99887766");
    expect(access.json().temporaryPassword.length).toBeGreaterThanOrEqual(10);
    expect(again.statusCode).toBe(409);
    expect(login.json().user.role).toBe("CLIENT");
    expect(loans.map((loan: { id: string }) => loan.id)).toEqual([loanId]);
    // La clave provisional se puede cambiar, como cualquier otra.
    const changed = await call(client, "POST", "/api/v1/auth/change-password", { currentPassword: access.json().temporaryPassword, newPassword: "mi-clave-propia-789" });
    expect(changed.statusCode).toBe(200);
  });

  it("sin teléfono hace falta un correo; el cobrador no puede dar accesos; otra organización no ve al cliente", async () => {
    const owner = await asOwner();
    const noPhone = (await call(owner, "POST", "/api/v1/borrowers", { fullName: "Sin Teléfono Alguno", nationalId: "0501-1985-00077", privacyConsent: true })).json().borrower;
    const collector = await loginAs("cobrador@ejemplo.com");

    const refused = await call(owner, "POST", `/api/v1/borrowers/${noPhone.id}/portal-access`, {});
    const withEmail = await call(owner, "POST", `/api/v1/borrowers/${noPhone.id}/portal-access`, { email: "cliente@ejemplo.com" });
    await system.services.createUser.execute({ organizationId: "01900000-0000-7000-8000-000000000002", role: "OWNER", fullName: "Otro", email: "otro@ejemplo.com", password: PASSWORD });
    const foreign = await call(await loginAs("otro@ejemplo.com"), "POST", `/api/v1/borrowers/${noPhone.id}/portal-access`, {});

    expect(refused.statusCode).toBe(422);
    expect(withEmail.statusCode).toBe(201);
    expect(withEmail.json().login).toBe("cliente@ejemplo.com");
    expect((await call(collector, "POST", `/api/v1/borrowers/${noPhone.id}/portal-access`, {})).statusCode).toBe(403);
    expect(foreign.statusCode).toBe(404);
  });
});

describe("prórroga de cuotas", () => {
  it("el dueño da la prórroga con motivo; el cobrador no puede", async () => {
    const owner = await asOwner();
    const collector = await loginAs("cobrador@ejemplo.com");
    const { loanId } = await activeLoan(owner);
    const body = { fromInstallment: 1, days: 14, waiveLateFees: false, reason: "Emergencia familiar" };

    const denied = await call(collector, "POST", `/api/v1/loans/${loanId}/extend`, body);
    const noReason = await call(owner, "POST", `/api/v1/loans/${loanId}/extend`, { ...body, reason: "no" });
    const ok = await call(owner, "POST", `/api/v1/loans/${loanId}/extend`, body);

    expect(denied.statusCode).toBe(403);
    expect(noReason.statusCode).toBe(400);
    expect(ok.statusCode).toBe(200);
    expect(ok.json().loan.installmentsDetail[0].dueDate).toBe("2026-12-29");
    const audit = (await call(owner, "GET", "/api/v1/audit")).json().records.map((record: { action: string }) => record.action);
    expect(audit).toContain("LOAN_EXTENDED");
  });
});

describe("contactos de cobranza y promesas de pago", () => {
  it("el cobrador registra un contacto con promesa; el contador lo ve pero no puede registrar", async () => {
    const owner = await asOwner();
    const collector = await loginAs("cobrador@ejemplo.com");
    const accountant = await loginAs("contador@ejemplo.com");
    const { loanId } = await activeLoan(owner);
    system.harness.clock.date = "2026-12-20";

    const created = await call(collector, "POST", `/api/v1/loans/${loanId}/contacts`, {
      channel: "CALL",
      outcome: "PROMISED",
      note: "Dice que paga el viernes",
      promisedOn: "2026-12-24",
      promisedAmountCents: 275_000,
    });
    const denied = await call(accountant, "POST", `/api/v1/loans/${loanId}/contacts`, { channel: "CALL", outcome: "NO_ANSWER" });
    const history = await call(accountant, "GET", `/api/v1/loans/${loanId}/contacts`);
    const recent = await call(owner, "GET", "/api/v1/contacts");

    expect(created.statusCode).toBe(201);
    expect(created.json().contact).toMatchObject({ channel: "CALL", outcome: "PROMISED", promisedOn: "2026-12-24", promiseStatus: "PENDING" });
    expect(denied.statusCode).toBe(403);
    expect(history.json().contacts).toHaveLength(1);
    expect(recent.json().contacts[0]).toMatchObject({ loanCode: "PR-0001" });
  });

  it("rechaza una promesa sin fecha (422) o con el monto en cero (400)", async () => {
    const owner = await asOwner();
    const { loanId } = await activeLoan(owner);

    const noDate = await call(owner, "POST", `/api/v1/loans/${loanId}/contacts`, { channel: "CALL", outcome: "PROMISED", promisedAmountCents: 1000 });
    const zero = await call(owner, "POST", `/api/v1/loans/${loanId}/contacts`, { channel: "CALL", outcome: "PROMISED", promisedOn: "2026-12-24", promisedAmountCents: 0 });
    const invalidChannel = await call(owner, "POST", `/api/v1/loans/${loanId}/contacts`, { channel: "PALOMA", outcome: "SPOKE" });

    expect(noDate.statusCode).toBe(422);
    expect(zero.statusCode).toBe(400);
    expect(invalidChannel.statusCode).toBe(400);
  });
});

describe("exportación de datos", () => {
  it("el dueño y el contador descargan CSV; el cobrador no", async () => {
    const owner = await asOwner();
    const collector = await loginAs("cobrador@ejemplo.com");
    const accountant = await loginAs("contador@ejemplo.com");
    await activeLoan(owner);

    const loans = await call(owner, "GET", "/api/v1/export/prestamos");
    const clients = await call(accountant, "GET", "/api/v1/export/clientes");
    const denied = await call(collector, "GET", "/api/v1/export/clientes");
    const unknown = await call(owner, "GET", "/api/v1/export/todo");

    expect(loans.statusCode).toBe(200);
    expect(loans.headers["content-type"]).toContain("text/csv");
    expect(loans.headers["content-disposition"]).toContain("CrediSmart-prestamos-2026-12-01.csv");
    expect(loans.headers["cache-control"]).toBe("no-store");
    expect(loans.body).toContain("PR-0001");
    expect(clients.body).toContain("****-****-12345");
    expect(clients.body).not.toContain("0801199012345");
    expect(denied.statusCode).toBe(403);
    expect(unknown.statusCode).toBe(400);
  });

  it("exige sesión", async () => {
    const response = await app.inject({ method: "GET", url: "/api/v1/export/clientes" });

    expect(response.statusCode).toBe(401);
  });
});

describe("portal del cliente: cuentas, recibos y contrato", () => {
  async function clientOf(owner: string, borrowerId: string, email?: string) {
    const access = await call(owner, "POST", `/api/v1/borrowers/${borrowerId}/portal-access`, email ? { email } : {});
    const login = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { login: access.json().login, password: access.json().temporaryPassword } });
    return cookieOf(login);
  }

  it("el dueño administra las cuentas de cobro y el cliente ve solo las activas", async () => {
    const owner = await asOwner();
    const collector = await loginAs("cobrador@ejemplo.com");
    const { borrower } = await activeLoan(owner);
    const client = await clientOf(owner, borrower.id);
    const body = { bankName: "Banco Atlántida", holderName: "Mauricio Mejía", accountNumber: "1234-5678", accountType: "SAVINGS" };

    const created = await call(owner, "POST", "/api/v1/payment-accounts", body);
    const duplicate = await call(owner, "POST", "/api/v1/payment-accounts", body);
    const second = await call(owner, "POST", "/api/v1/payment-accounts", { ...body, bankName: "Tigo Money", accountNumber: "9988-7766", accountType: "WALLET" });
    const invalid = await call(owner, "POST", "/api/v1/payment-accounts", { ...body, accountType: "OTRA" });

    expect(created.statusCode).toBe(201);
    expect(duplicate.statusCode).toBe(409);
    expect(second.statusCode).toBe(201);
    expect(invalid.statusCode).toBe(400);
    expect((await call(collector, "POST", "/api/v1/payment-accounts", body)).statusCode).toBe(403);
    expect((await call(client, "POST", "/api/v1/payment-accounts", body)).statusCode).toBe(403);
    expect((await call(client, "GET", "/api/v1/payment-accounts")).statusCode).toBe(403);
    expect((await call(client, "GET", "/api/v1/portal/payment-accounts")).json().accounts).toHaveLength(2);

    const removed = await call(owner, "DELETE", `/api/v1/payment-accounts/${created.json().account.id}`);
    expect(removed.statusCode).toBe(204);
    expect((await call(client, "GET", "/api/v1/portal/payment-accounts")).json().accounts.map((account: { bankName: string }) => account.bankName)).toEqual(["Tigo Money"]);
    const all = (await call(owner, "GET", "/api/v1/payment-accounts")).json().accounts;
    expect(all).toHaveLength(2);
    expect(all.find((account: { id: string }) => account.id === created.json().account.id).active).toBe(false);
    const actions = (await call(owner, "GET", "/api/v1/audit")).json().records.map((record: { action: string }) => record.action);
    expect(actions).toEqual(expect.arrayContaining(["PAYMENT_ACCOUNT_ADDED", "PAYMENT_ACCOUNT_DEACTIVATED"]));
  });

  it("el cliente descarga su recibo y su contrato; el de otro cliente no existe para él", async () => {
    const owner = await asOwner();
    const { borrower, loanId } = await activeLoan(owner);
    const payment = await call(owner, "POST", "/api/v1/payments", { loanId, amountCents: 275_000, method: "CASH", idempotencyKey: "cobro-portal-0001" });
    const paymentId = payment.json().paymentId as string;
    const client = await clientOf(owner, borrower.id);
    const other = (await call(owner, "POST", "/api/v1/borrowers", { fullName: "Otro Cliente Distinto", nationalId: "0501-1985-00088", privacyConsent: true })).json().borrower;
    const stranger = await clientOf(owner, other.id, "otro.cliente@ejemplo.com");

    const receipt = await call(client, "GET", `/api/v1/portal/payments/${paymentId}/receipt.pdf`);
    const contract = await call(client, "GET", `/api/v1/portal/loans/${loanId}/contract.pdf`);

    expect(receipt.statusCode).toBe(200);
    expect(receipt.headers["content-type"]).toBe("application/pdf");
    expect(contract.statusCode).toBe(200);
    expect(contract.headers["content-type"]).toBe("application/pdf");
    expect((await call(stranger, "GET", `/api/v1/portal/payments/${paymentId}/receipt.pdf`)).statusCode).toBe(404);
    expect((await call(stranger, "GET", `/api/v1/portal/loans/${loanId}/contract.pdf`)).statusCode).toBe(404);
    expect((await call(owner, "GET", `/api/v1/portal/loans/${loanId}/contract.pdf`)).statusCode).toBe(403);
  });
});

describe("referencias del cliente y fiador del préstamo", () => {
  it("el cobrador agrega referencias; el contador las ve pero no las toca; hay un máximo y no se repiten", async () => {
    const owner = await asOwner();
    const collector = await loginAs("cobrador@ejemplo.com");
    const accountant = await loginAs("contador@ejemplo.com");
    const borrower = await createBorrower(owner);
    const base = `/api/v1/borrowers/${borrower.id}/references`;

    const created = await call(collector, "POST", base, { fullName: "Rosa Elena Pineda", phone: "9911-2233", relationship: "Hermana" });
    const duplicate = await call(collector, "POST", base, { fullName: "Otra Persona", phone: "99112233" });
    const invalid = await call(collector, "POST", base, { fullName: "Ab", phone: "1" });
    const denied = await call(accountant, "POST", base, { fullName: "Pedro Luna Mejía", phone: "99887700" });
    const listed = await call(accountant, "GET", base);

    expect(created.statusCode).toBe(201);
    expect(created.json().reference).toMatchObject({ fullName: "Rosa Elena Pineda", phone: "99112233", relationship: "Hermana" });
    expect(duplicate.statusCode).toBe(409);
    expect(invalid.statusCode).toBe(400);
    expect(denied.statusCode).toBe(403);
    expect(listed.json().references).toHaveLength(1);

    for (const index of [1, 2, 3, 4]) {
      expect((await call(collector, "POST", base, { fullName: `Referencia Número ${index}`, phone: `9900000${index}` })).statusCode).toBe(201);
    }
    expect((await call(collector, "POST", base, { fullName: "Una Más Que Sobra", phone: "99000009" })).statusCode).toBe(409);

    const removed = await call(collector, "DELETE", `${base}/${created.json().reference.id}`);
    expect(removed.statusCode).toBe(204);
    expect((await call(accountant, "GET", base)).json().references).toHaveLength(4);
    const actions = (await call(owner, "GET", "/api/v1/audit")).json().records.map((record: { action: string }) => record.action);
    expect(actions).toEqual(expect.arrayContaining(["BORROWER_REFERENCE_ADDED", "BORROWER_REFERENCE_REMOVED"]));
  });

  it("no se agregan referencias a un cliente de otra organización", async () => {
    const owner = await asOwner();
    const borrower = await createBorrower(owner);
    await system.services.createUser.execute({ organizationId: "01900000-0000-7000-8000-000000000002", role: "OWNER", fullName: "Otro", email: "otro@ejemplo.com", password: PASSWORD });
    const foreign = await loginAs("otro@ejemplo.com");

    const response = await call(foreign, "POST", `/api/v1/borrowers/${borrower.id}/references`, { fullName: "Intruso Total", phone: "99887766" });

    expect(response.statusCode).toBe(404);
  });

  it("el dueño registra, reemplaza y quita al fiador; el DNI sale enmascarado y el contrato lo incluye", async () => {
    const owner = await asOwner();
    const collector = await loginAs("cobrador@ejemplo.com");
    const { loanId } = await activeLoan(owner);
    const url = `/api/v1/loans/${loanId}/guarantor`;
    const body = { fullName: "Julio César Banegas", nationalId: "0501-1980-00123", phone: "9955-1122", address: "Barrio El Centro", relationship: "Tío" };

    expect((await call(owner, "GET", url)).json().guarantor).toBeNull();
    const created = await call(owner, "PUT", url, body);
    const replaced = await call(owner, "PUT", url, { ...body, fullName: "Julio C. Banegas Reyes" });
    const read = await call(collector, "GET", url);
    const denied = await call(collector, "PUT", url, body);
    const same = await call(owner, "PUT", url, { ...body, nationalId: "0801-1990-12345" });
    const badId = await call(owner, "PUT", url, { ...body, nationalId: "123" });
    const contract = await call(owner, "GET", `/api/v1/loans/${loanId}/contract.pdf`);

    expect(created.statusCode).toBe(200);
    expect(created.json().guarantor.nationalIdMasked).toBe("****-****-00123");
    expect(JSON.stringify(created.json())).not.toContain("0501198000123");
    expect(replaced.json().guarantor.id).toBe(created.json().guarantor.id);
    expect(read.json().guarantor.fullName).toBe("Julio C. Banegas Reyes");
    expect(denied.statusCode).toBe(403);
    expect(same.statusCode).toBe(422);
    expect(badId.statusCode).toBe(422);
    expect(contract.statusCode).toBe(200);

    expect((await call(owner, "DELETE", url)).statusCode).toBe(204);
    expect((await call(owner, "GET", url)).json().guarantor).toBeNull();
    const actions = (await call(owner, "GET", "/api/v1/audit")).json().records.map((record: { action: string }) => record.action);
    expect(actions).toEqual(expect.arrayContaining(["GUARANTOR_ADDED", "GUARANTOR_REPLACED", "GUARANTOR_REMOVED"]));
  });

  it("un préstamo ya pagado no admite cambiar al fiador", async () => {
    const owner = await asOwner();
    const { loanId } = await activeLoan(owner);
    const quote = await call(owner, "GET", `/api/v1/loans/${loanId}/settlement`);
    await call(owner, "POST", `/api/v1/loans/${loanId}/settle`, { method: "CASH", expectedTotalCents: quote.json().totalCents, idempotencyKey: "liquidar-fiador-1" });

    const response = await call(owner, "PUT", `/api/v1/loans/${loanId}/guarantor`, { fullName: "Julio César Banegas", nationalId: "0501-1980-00123", phone: "99551122" });

    expect(response.statusCode).toBe(409);
  });
});

describe("archivos adjuntos", () => {
  const png = (extra = 0) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32 + extra, 7)]);
  const pdf = () => Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n");
  const b64 = (bytes: Buffer) => bytes.toString("base64");

  async function clientOfActiveLoan() {
    const owner = await asOwner();
    const { borrower, loanId } = await activeLoan(owner);
    await system.services.createUser.execute({ organizationId: ORGANIZATION, role: "CLIENT", fullName: "María Fernanda López", phone: "9988-7766", password: PASSWORD, borrowerId: borrower.id });
    return { owner, borrower, loanId, client: await loginAs("99887766") };
  }

  it("el cobrador sube el DNI de un cliente; el contador lo ve pero no sube; el archivo vuelve idéntico y con su tipo real", async () => {
    const owner = await asOwner();
    const collector = await loginAs("cobrador@ejemplo.com");
    const accountant = await loginAs("contador@ejemplo.com");
    const borrower = await createBorrower(owner);
    const url = `/api/v1/borrowers/${borrower.id}/documents`;
    const original = png();

    const uploaded = await call(collector, "POST", url, { kind: "ID_FRONT", filename: "mi dni frente.jpg", dataBase64: b64(original) });
    const denied = await call(accountant, "POST", url, { kind: "ID_FRONT", filename: "x.png", dataBase64: b64(original) });
    const listed = await call(accountant, "GET", url);
    const file = await call(accountant, "GET", `/api/v1/files/${uploaded.json().document.id}`);

    expect(uploaded.statusCode).toBe(201);
    // El nombre se ajusta al tipo real (es PNG aunque diga .jpg) y la respuesta nunca trae el contenido.
    expect(uploaded.json().document).toMatchObject({ kind: "ID_FRONT", filename: "mi dni frente.png", contentType: "image/png", sizeBytes: original.length });
    expect(JSON.stringify(uploaded.json())).not.toContain(b64(original));
    expect(denied.statusCode).toBe(403);
    expect(listed.json().documents).toHaveLength(1);
    expect(file.statusCode).toBe(200);
    expect(file.headers["content-type"]).toBe("image/png");
    expect(file.headers["x-content-type-options"]).toBe("nosniff");
    expect(file.headers["cache-control"]).toBe("no-store");
    expect(file.rawPayload.equals(original)).toBe(true);
  });

  it("rechaza lo que no es foto ni PDF, lo muy pesado, lo corrupto y un tipo que no corresponde", async () => {
    const owner = await asOwner();
    const borrower = await createBorrower(owner);
    const url = `/api/v1/borrowers/${borrower.id}/documents`;
    const send = (payload: object) => call(owner, "POST", url, payload);

    const script = await send({ kind: "OTHER", filename: "virus.png", dataBase64: b64(Buffer.from("<script>alert(1)</script>")) });
    const exe = await send({ kind: "OTHER", filename: "a.pdf", dataBase64: b64(Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00])) });
    const heavy = await send({ kind: "OTHER", filename: "grande.png", dataBase64: b64(png(2 * 1024 * 1024)) });
    const broken = await send({ kind: "OTHER", filename: "roto.png", dataBase64: "esto no es base64!!" });
    const wrongKind = await send({ kind: "SIGNED_CONTRACT", filename: "c.pdf", dataBase64: b64(pdf()) });
    const unknownKind = await send({ kind: "PASAPORTE", filename: "c.pdf", dataBase64: b64(pdf()) });

    expect(script.statusCode).toBe(422);
    expect(exe.statusCode).toBe(422);
    expect(heavy.statusCode).toBe(422);
    expect(heavy.json().error.message).toMatch(/2 MB/);
    expect(broken.statusCode).toBe(422);
    expect(wrongKind.statusCode).toBe(422);
    expect(unknownKind.statusCode).toBe(400);
    expect((await call(owner, "GET", url)).json().documents).toHaveLength(0);
  });

  it("hay un máximo de documentos por cliente y se pueden quitar, con rastro en la bitácora", async () => {
    const owner = await asOwner();
    const borrower = await createBorrower(owner);
    const url = `/api/v1/borrowers/${borrower.id}/documents`;
    const ids: string[] = [];
    for (let index = 0; index < 10; index++) {
      const response = await call(owner, "POST", url, { kind: "OTHER", filename: `doc${index}.pdf`, dataBase64: b64(pdf()) });
      expect(response.statusCode).toBe(201);
      ids.push(response.json().document.id);
    }

    const eleventh = await call(owner, "POST", url, { kind: "OTHER", filename: "otro.pdf", dataBase64: b64(pdf()) });
    const removed = await call(owner, "DELETE", `/api/v1/files/${ids[0]}`);
    const again = await call(owner, "DELETE", `/api/v1/files/${ids[0]}`);

    expect(eleventh.statusCode).toBe(409);
    expect(removed.statusCode).toBe(204);
    expect(again.statusCode).toBe(404);
    expect((await call(owner, "GET", url)).json().documents).toHaveLength(9);
    const actions = (await call(owner, "GET", "/api/v1/audit")).json().records.map((record: { action: string }) => record.action);
    expect(actions).toEqual(expect.arrayContaining(["FILE_UPLOADED", "FILE_REMOVED"]));
  });

  it("el contrato firmado lo sube el dueño; el cobrador lo ve pero no lo sube ni lo quita", async () => {
    const owner = await asOwner();
    const collector = await loginAs("cobrador@ejemplo.com");
    const { loanId } = await activeLoan(owner);
    const url = `/api/v1/loans/${loanId}/signed-contracts`;

    const uploaded = await call(owner, "POST", url, { filename: "contrato firmado.pdf", dataBase64: b64(pdf()) });
    const denied = await call(collector, "POST", url, { filename: "x.pdf", dataBase64: b64(pdf()) });
    const listed = await call(collector, "GET", url);
    const downloaded = await call(collector, "GET", `/api/v1/files/${uploaded.json().document.id}`);
    const cannotRemove = await call(collector, "DELETE", `/api/v1/files/${uploaded.json().document.id}`);

    expect(uploaded.statusCode).toBe(201);
    expect(uploaded.json().document).toMatchObject({ kind: "SIGNED_CONTRACT", contentType: "application/pdf" });
    expect(denied.statusCode).toBe(403);
    expect(listed.json().documents).toHaveLength(1);
    expect(downloaded.headers["content-type"]).toBe("application/pdf");
    expect(cannotRemove.statusCode).toBe(403);
  });

  it("el cliente adjunta el comprobante a su aviso de pago y el personal lo ve; no se puede dos veces ni quitar", async () => {
    const { owner, loanId, client } = await clientOfActiveLoan();
    system.harness.clock.date = "2026-12-16";
    const report = (await call(client, "POST", "/api/v1/portal/payment-reports", { loanId, amountCents: 275_000, method: "TRANSFER", reference: "BAC-9", paidOn: "2026-12-15" })).json().report;
    const url = `/api/v1/portal/payment-reports/${report.id}/voucher`;
    const photo = png();

    const uploaded = await call(client, "POST", url, { filename: "comprobante.png", dataBase64: b64(photo) });
    const second = await call(client, "POST", url, { filename: "otro.png", dataBase64: b64(photo) });
    const mineBack = await call(client, "GET", url);
    const staffList = (await call(owner, "GET", "/api/v1/payment-reports?status=PENDING")).json().reports;
    const staffFile = await call(owner, "GET", `/api/v1/files/${staffList[0].voucherId}`);
    const clientTriesOwnerRoute = await call(client, "GET", `/api/v1/files/${staffList[0].voucherId}`);

    expect(uploaded.statusCode).toBe(201);
    expect(second.statusCode).toBe(409);
    expect(mineBack.rawPayload.equals(photo)).toBe(true);
    expect(staffList[0].voucherId).toBe(uploaded.json().document.id);
    expect(staffFile.rawPayload.equals(photo)).toBe(true);
    expect(clientTriesOwnerRoute.statusCode).toBe(403);
    expect((await call(owner, "DELETE", `/api/v1/files/${uploaded.json().document.id}`)).statusCode).toBe(403);
  });

  it("un aviso ya revisado no admite comprobante nuevo", async () => {
    const { owner, loanId, client } = await clientOfActiveLoan();
    system.harness.clock.date = "2026-12-16";
    const report = (await call(client, "POST", "/api/v1/portal/payment-reports", { loanId, amountCents: 275_000, method: "CASH", paidOn: "2026-12-15" })).json().report;
    await call(owner, "POST", `/api/v1/payment-reports/${report.id}/decision`, { decision: "APPROVE" });

    const late = await call(client, "POST", `/api/v1/portal/payment-reports/${report.id}/voucher`, { filename: "tarde.png", dataBase64: b64(png()) });

    expect(late.statusCode).toBe(409);
  });

  it("un cliente no puede adjuntar ni ver el comprobante del aviso de otra persona", async () => {
    const { owner, loanId, client } = await clientOfActiveLoan();
    system.harness.clock.date = "2026-12-16";
    const report = (await call(client, "POST", "/api/v1/portal/payment-reports", { loanId, amountCents: 275_000, method: "CASH", paidOn: "2026-12-15" })).json().report;
    await call(client, "POST", `/api/v1/portal/payment-reports/${report.id}/voucher`, { filename: "c.png", dataBase64: b64(png()) });
    const other = (await call(owner, "POST", "/api/v1/borrowers", { fullName: "Otro Cliente Distinto", nationalId: "0501-1985-00088", privacyConsent: true })).json().borrower;
    const access = await call(owner, "POST", `/api/v1/borrowers/${other.id}/portal-access`, { email: "otro.cliente@ejemplo.com" });
    const stranger = cookieOf(await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { login: access.json().login, password: access.json().temporaryPassword } }));

    const upload = await call(stranger, "POST", `/api/v1/portal/payment-reports/${report.id}/voucher`, { filename: "x.png", dataBase64: b64(png()) });
    const read = await call(stranger, "GET", `/api/v1/portal/payment-reports/${report.id}/voucher`);

    expect(upload.statusCode).toBe(404);
    expect(read.statusCode).toBe(404);
  });

  it("los archivos de una organización no existen para otra", async () => {
    const owner = await asOwner();
    const borrower = await createBorrower(owner);
    const uploaded = await call(owner, "POST", `/api/v1/borrowers/${borrower.id}/documents`, { kind: "ID_FRONT", filename: "d.png", dataBase64: b64(png()) });
    await system.services.createUser.execute({ organizationId: "01900000-0000-7000-8000-000000000002", role: "OWNER", fullName: "Otro", email: "otro@ejemplo.com", password: PASSWORD });
    const foreign = await loginAs("otro@ejemplo.com");

    const read = await call(foreign, "GET", `/api/v1/files/${uploaded.json().document.id}`);
    const remove = await call(foreign, "DELETE", `/api/v1/files/${uploaded.json().document.id}`);
    const upload = await call(foreign, "POST", `/api/v1/borrowers/${borrower.id}/documents`, { kind: "OTHER", filename: "d.png", dataBase64: b64(png()) });

    expect(read.statusCode).toBe(404);
    expect(remove.statusCode).toBe(404);
    expect(upload.statusCode).toBe(404);
  });
});

describe("copia de los datos (JSON)", () => {
  it("el dueño y el contador la descargan como archivo; el cobrador y el cliente no; sin sesión tampoco", async () => {
    const owner = await asOwner();
    const accountant = await loginAs("contador@ejemplo.com");
    const collector = await loginAs("cobrador@ejemplo.com");
    await activeLoan(owner);

    const ownerFile = await call(owner, "GET", "/api/v1/backup");
    const accountantFile = await call(accountant, "GET", "/api/v1/backup");
    const collectorFile = await call(collector, "GET", "/api/v1/backup");
    const anonymous = await app.inject({ method: "GET", url: "/api/v1/backup" });

    expect(ownerFile.statusCode).toBe(200);
    expect(ownerFile.headers["content-type"]).toContain("application/json");
    expect(ownerFile.headers["content-disposition"]).toMatch(/attachment; filename="CrediSmart-copia-\d{4}-\d{2}-\d{2}\.json"/);
    expect(ownerFile.headers["cache-control"]).toBe("no-store");
    const backup = JSON.parse(ownerFile.body);
    expect(backup.counts.loans).toBe(1);
    expect(ownerFile.body).not.toContain("0801199012345");
    expect(accountantFile.statusCode).toBe(200);
    expect(collectorFile.statusCode).toBe(403);
    expect(anonymous.statusCode).toBe(401);
  });
});

describe("pedidos de préstamo del cliente", () => {
  const body = { amountCents: 800_000, installments: 6, paymentFrequency: "BIWEEKLY", purpose: "Mercadería para el negocio" };

  async function clientWithAccount() {
    const owner = await asOwner();
    const { borrower } = await activeLoan(owner);
    await system.services.createUser.execute({ organizationId: ORGANIZATION, role: "CLIENT", fullName: "María Fernanda López", phone: "9988-7766", password: PASSWORD, borrowerId: borrower.id });
    return { owner, borrower, client: await loginAs("99887766") };
  }

  it("el cliente pide, el personal lo ve con el contexto del cliente y el dueño decide; el cliente ve la respuesta", async () => {
    const { owner, client } = await clientWithAccount();
    const collector = await loginAs("cobrador@ejemplo.com");

    const created = await call(client, "POST", "/api/v1/portal/loan-requests", body);
    const seenByCollector = await call(collector, "GET", "/api/v1/loan-requests?status=PENDING");
    const collectorDecides = await call(collector, "POST", `/api/v1/loan-requests/${created.json().request.id}/decision`, { decision: "APPROVE" });
    const approved = await call(owner, "POST", `/api/v1/loan-requests/${created.json().request.id}/decision`, { decision: "APPROVE", note: "Se puede, hablemos de la tasa" });
    const again = await call(owner, "POST", `/api/v1/loan-requests/${created.json().request.id}/decision`, { decision: "REJECT", note: "tarde" });
    const mine = (await call(client, "GET", "/api/v1/portal/loan-requests")).json().requests;

    expect(created.statusCode).toBe(201);
    expect(created.json().request).toMatchObject({ status: "PENDING", amountCents: 800_000, installments: 6, paymentFrequency: "BIWEEKLY", borrowerName: "María Fernanda López" });
    expect(seenByCollector.json().requests).toHaveLength(1);
    expect(seenByCollector.json().requests[0]).toMatchObject({ activeLoans: 1, maxDaysOverdue: 0, borrowerPhone: "99887766" });
    expect(collectorDecides.statusCode).toBe(403);
    expect(approved.json().request).toMatchObject({ status: "APPROVED", decisionNote: "Se puede, hablemos de la tasa" });
    expect(again.statusCode).toBe(409);
    expect(mine[0]).toMatchObject({ status: "APPROVED", decisionNote: "Se puede, hablemos de la tasa" });
    const actions = (await call(owner, "GET", "/api/v1/audit")).json().records.map((record: { action: string }) => record.action);
    expect(actions).toEqual(expect.arrayContaining(["LOAN_REQUESTED", "LOAN_REQUEST_DECIDED"]));
  });

  it("rechazar exige un motivo que el cliente puede leer", async () => {
    const { owner, client } = await clientWithAccount();
    const created = await call(client, "POST", "/api/v1/portal/loan-requests", body);
    const url = `/api/v1/loan-requests/${created.json().request.id}/decision`;

    const noNote = await call(owner, "POST", url, { decision: "REJECT" });
    const rejected = await call(owner, "POST", url, { decision: "REJECT", note: "Primero ponte al día con el préstamo actual" });

    expect(noNote.statusCode).toBe(422);
    expect(rejected.json().request.status).toBe("REJECTED");
    expect((await call(client, "GET", "/api/v1/portal/loan-requests")).json().requests[0].decisionNote).toBe("Primero ponte al día con el préstamo actual");
  });

  it("valida el pedido, limita los pendientes y deja retirar uno propio mientras nadie lo revise", async () => {
    const { owner, client } = await clientWithAccount();

    expect((await call(client, "POST", "/api/v1/portal/loan-requests", { ...body, amountCents: 0 })).statusCode).toBe(400);
    expect((await call(client, "POST", "/api/v1/portal/loan-requests", { ...body, installments: 0 })).statusCode).toBe(400);
    expect((await call(client, "POST", "/api/v1/portal/loan-requests", { ...body, installments: 53 })).statusCode).toBe(400);
    expect((await call(client, "POST", "/api/v1/portal/loan-requests", { ...body, paymentFrequency: "DIARIO" })).statusCode).toBe(400);
    expect((await call(client, "POST", "/api/v1/portal/loan-requests", { ...body, amountCents: 600_000_000 })).statusCode).toBe(422);
    const ids: string[] = [];
    for (let index = 0; index < 3; index++) {
      const response = await call(client, "POST", "/api/v1/portal/loan-requests", body);
      expect(response.statusCode).toBe(201);
      ids.push(response.json().request.id);
    }
    const fourth = await call(client, "POST", "/api/v1/portal/loan-requests", body);
    const cancelled = await call(client, "POST", `/api/v1/portal/loan-requests/${ids[0]}/cancel`);
    const afterCancel = await call(client, "POST", "/api/v1/portal/loan-requests", body);
    await call(owner, "POST", `/api/v1/loan-requests/${ids[1]}/decision`, { decision: "APPROVE" });
    const cancelDecided = await call(client, "POST", `/api/v1/portal/loan-requests/${ids[1]}/cancel`);

    expect(fourth.statusCode).toBe(409);
    expect(cancelled.statusCode).toBe(204);
    expect(afterCancel.statusCode).toBe(201);
    expect(cancelDecided.statusCode).toBe(409);
    expect((await call(owner, "GET", "/api/v1/loan-requests?status=CANCELLED")).json().requests).toHaveLength(1);
  });

  it("cada rol ve solo lo suyo: el cliente no entra a la bandeja, el personal no pide por un cliente, y nadie toca pedidos ajenos", async () => {
    const { owner, client } = await clientWithAccount();
    const created = await call(client, "POST", "/api/v1/portal/loan-requests", body);
    const accountant = await loginAs("contador@ejemplo.com");
    const other = (await call(owner, "POST", "/api/v1/borrowers", { fullName: "Otro Cliente Distinto", nationalId: "0501-1985-00088", privacyConsent: true })).json().borrower;
    const access = await call(owner, "POST", `/api/v1/borrowers/${other.id}/portal-access`, { email: "otro.cliente@ejemplo.com" });
    const stranger = cookieOf(await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { login: access.json().login, password: access.json().temporaryPassword } }));

    expect((await call(client, "GET", "/api/v1/loan-requests")).statusCode).toBe(403);
    expect((await call(owner, "POST", "/api/v1/portal/loan-requests", body)).statusCode).toBe(403);
    expect((await call(accountant, "GET", "/api/v1/loan-requests")).statusCode).toBe(403);
    expect((await call(stranger, "POST", `/api/v1/portal/loan-requests/${created.json().request.id}/cancel`)).statusCode).toBe(404);
    expect((await call(stranger, "GET", "/api/v1/portal/loan-requests")).json().requests).toHaveLength(0);
  });

  it("un cliente bloqueado no puede pedir", async () => {
    const { owner, borrower, client } = await clientWithAccount();
    await call(owner, "PATCH", `/api/v1/borrowers/${borrower.id}`, { status: "BLOCKED" });

    expect((await call(client, "POST", "/api/v1/portal/loan-requests", body)).statusCode).toBe(404);
  });
});

describe("configuración del negocio", () => {
  const business = { name: "Crédito Inteligente", rtn: "08011990123456", permitNumber: "PM-2026-014", address: "Barrio El Centro, San Nicolás, Copán", phone: "9988-7766" };

  it("el dueño guarda los datos de su negocio y salen en el recibo; el cobrador y el contador no entran", async () => {
    const owner = await asOwner();
    const collector = await loginAs("cobrador@ejemplo.com");
    const accountant = await loginAs("contador@ejemplo.com");

    const saved = await call(owner, "PUT", "/api/v1/settings", business);
    const read = await call(owner, "GET", "/api/v1/settings");
    const { loanId } = await activeLoan(owner);
    const payment = await call(owner, "POST", "/api/v1/payments", { loanId, amountCents: 275_000, method: "CASH", idempotencyKey: "cfg-recibo-0001" });
    const receipt = await call(owner, "GET", `/api/v1/payments/${payment.json().paymentId}/receipt`);

    expect(saved.statusCode).toBe(200);
    expect(read.json().settings).toMatchObject({ name: "Crédito Inteligente", rtn: "0801-1990-123456", permitNumber: "PM-2026-014", phone: "99887766", aprCapBp: null });
    expect(receipt.json().receipt.organizationName).toBe("Crédito Inteligente");
    expect(receipt.json().receipt.organizationDetails).toBe("RTN 0801-1990-123456 · Permiso municipal PM-2026-014 · Barrio El Centro, San Nicolás, Copán · Tel. 99887766");
    expect((await call(owner, "GET", `/api/v1/payments/${payment.json().paymentId}/receipt.pdf`)).statusCode).toBe(200);
    expect((await call(owner, "GET", `/api/v1/loans/${loanId}/contract.pdf`)).statusCode).toBe(200);
    expect((await call(collector, "GET", "/api/v1/settings")).statusCode).toBe(403);
    expect((await call(accountant, "PUT", "/api/v1/settings", business)).statusCode).toBe(403);
    const actions = (await call(owner, "GET", "/api/v1/audit")).json().records.map((record: { action: string }) => record.action);
    expect(actions).toContain("SETTINGS_UPDATED");
  });

  it("rechaza un RTN, un teléfono o un nombre inválidos", async () => {
    const owner = await asOwner();

    expect((await call(owner, "PUT", "/api/v1/settings", { ...business, rtn: "123" })).statusCode).toBe(422);
    expect((await call(owner, "PUT", "/api/v1/settings", { ...business, phone: "12" })).statusCode).toBe(422);
    expect((await call(owner, "PUT", "/api/v1/settings", { ...business, name: "ab" })).statusCode).toBe(400);
    expect((await call(owner, "PUT", "/api/v1/settings", { ...business, aprCapBp: 50 })).statusCode).toBe(400);
  });

  it("el tope legal configurado hace que el simulador y la aprobación avisen, y quitarlo los libera", async () => {
    const owner = await asOwner();
    const simulate = async () => (await call(owner, "POST", "/api/v1/loans/simulate", { terms })).json();

    const before = await simulate();
    await call(owner, "PUT", "/api/v1/settings", { ...business, aprCapBp: 5000 });
    const capped = await simulate();
    await call(owner, "PUT", "/api/v1/settings", { ...business, aprCapBp: null });
    const freed = await simulate();

    expect(before.exceedsAprCap).toBe(false);
    expect(capped.exceedsAprCap).toBe(true);
    expect(capped.aprCapBp).toBe(5000);
    expect(freed.exceedsAprCap).toBe(false);
  });

  it("un formulario sin el tope ni los valores iniciales no los borra", async () => {
    const owner = await asOwner();
    const defaults = { rateBp: 800, ratePeriod: "MONTHLY", paymentFrequency: "WEEKLY", installments: 8, interestMethod: "DECLINING", lateFee: { type: "PERCENT_OF_OVERDUE", rateBp: 500 }, graceDays: 3 };
    await call(owner, "PUT", "/api/v1/settings", { ...business, aprCapBp: 9000, loanDefaults: defaults });

    const partial = await call(owner, "PUT", "/api/v1/settings", { ...business, name: "Crédito Inteligente (San Nicolás)" });

    expect(partial.json().settings).toMatchObject({ name: "Crédito Inteligente (San Nicolás)", aprCapBp: 9000, loanDefaults: defaults });
  });

  it("los valores iniciales de préstamo los pueden leer quienes crean o simulan préstamos, no el cliente", async () => {
    const owner = await asOwner();
    const collector = await loginAs("cobrador@ejemplo.com");
    const defaults = { rateBp: 800, ratePeriod: "MONTHLY", paymentFrequency: "WEEKLY", installments: 8, interestMethod: "DECLINING", lateFee: { type: "NONE" }, graceDays: 0 };
    await call(owner, "PUT", "/api/v1/settings", { ...business, loanDefaults: defaults });
    const { borrower } = await activeLoan(owner);
    await system.services.createUser.execute({ organizationId: ORGANIZATION, role: "CLIENT", fullName: "María Fernanda López", phone: "9988-7766", password: PASSWORD, borrowerId: borrower.id });

    const asCollector = await call(collector, "GET", "/api/v1/settings/loan-defaults");
    const asClient = await call(await loginAs("99887766"), "GET", "/api/v1/settings/loan-defaults");
    const invalid = await call(owner, "PUT", "/api/v1/settings", { ...business, loanDefaults: { ...defaults, installments: 0 } });

    expect(asCollector.json().loanDefaults).toEqual(defaults);
    expect(asClient.statusCode).toBe(403);
    expect(invalid.statusCode).toBe(400);
  });
});

describe("castigo de un préstamo", () => {
  it("el dueño lo castiga con motivo y la contabilidad lo refleja; el cobrador no puede", async () => {
    const owner = await asOwner();
    const collector = await loginAs("cobrador@ejemplo.com");
    await call(owner, "POST", "/api/v1/capital", { type: "CONTRIBUTION", amountCents: 5_000_000, method: "CASH" });
    const { loanId } = await activeLoan(owner);
    const url = `/api/v1/loans/${loanId}/write-off`;

    const denied = await call(collector, "POST", url, { reason: "Incobrable de verdad" });
    const noReason = await call(owner, "POST", url, { reason: "no" });
    const done = await call(owner, "POST", url, { reason: "Incobrable de verdad" });
    const again = await call(owner, "POST", url, { reason: "Otra vez por error" });
    const dashboard = (await call(owner, "GET", "/api/v1/dashboard")).json();

    expect(denied.statusCode).toBe(403);
    expect(noReason.statusCode).toBe(400);
    expect(done.statusCode).toBe(200);
    expect(done.json().loan.status).toBe("WRITTEN_OFF");
    expect(again.statusCode).toBe(409);
    expect(dashboard.capital.portfolioCents).toBe(0);
    const actions = (await call(owner, "GET", "/api/v1/audit")).json().records.map((record: { action: string }) => record.action);
    expect(actions).toContain("LOAN_WRITTEN_OFF");
  });
});

describe("constancia de cancelación", () => {
  async function paidOffLoan() {
    const owner = await asOwner();
    const { borrower, loanId } = await activeLoan(owner);
    const paid = await call(owner, "POST", "/api/v1/payments", { loanId, amountCents: 1_100_000, method: "CASH", idempotencyKey: "pago-total-0001" });
    expect(paid.json().loanStatus).toBe("PAID_OFF");
    await system.services.createUser.execute({ organizationId: ORGANIZATION, role: "CLIENT", fullName: "María Fernanda López", phone: "9988-7766", password: PASSWORD, borrowerId: borrower.id });
    return { owner, loanId, client: await loginAs("99887766") };
  }

  it("un préstamo pagado por completo tiene constancia en PDF, para el personal y para su cliente", async () => {
    const { owner, loanId, client } = await paidOffLoan();
    const collector = await loginAs("cobrador@ejemplo.com");

    const staff = await call(owner, "GET", `/api/v1/loans/${loanId}/cancellation.pdf`);
    const asCollector = await call(collector, "GET", `/api/v1/loans/${loanId}/cancellation.pdf`);
    const asClient = await call(client, "GET", `/api/v1/portal/loans/${loanId}/cancellation.pdf`);

    expect(staff.statusCode).toBe(200);
    expect(staff.headers["content-type"]).toBe("application/pdf");
    expect(staff.rawPayload.subarray(0, 5).toString()).toBe("%PDF-");
    expect(asCollector.statusCode).toBe(200);
    expect(asClient.statusCode).toBe(200);
    const actions = (await call(owner, "GET", "/api/v1/audit")).json().records.map((record: { action: string }) => record.action);
    expect(actions).toContain("CANCELLATION_CERTIFICATE_GENERATED");
  });

  it("un préstamo con saldo no tiene constancia, y el cliente solo pide la suya", async () => {
    const owner = await asOwner();
    const { loanId } = await activeLoan(owner);

    const withBalance = await call(owner, "GET", `/api/v1/loans/${loanId}/cancellation.pdf`);

    expect(withBalance.statusCode).toBe(409);
  });

  it("otro cliente no puede pedir la constancia de un préstamo ajeno", async () => {
    const { owner, loanId } = await paidOffLoan();
    const other = (await call(owner, "POST", "/api/v1/borrowers", { fullName: "Otro Cliente Distinto", nationalId: "0501-1985-00088", privacyConsent: true })).json().borrower;
    const access = await call(owner, "POST", `/api/v1/borrowers/${other.id}/portal-access`, { email: "otro.cliente@ejemplo.com" });
    const stranger = cookieOf(await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { login: access.json().login, password: access.json().temporaryPassword } }));

    expect((await call(stranger, "GET", `/api/v1/portal/loans/${loanId}/cancellation.pdf`)).statusCode).toBe(404);
  });
});

describe("restablecer la contraseña de una persona del equipo", () => {
  it("el dueño genera una provisional, la persona entra con ella, la anterior deja de servir y sus sesiones se cierran", async () => {
    const owner = await asOwner();
    const collector = await loginAs("cobrador@ejemplo.com");
    const users = (await call(owner, "GET", "/api/v1/users")).json().users as Array<{ id: string; email: string | null }>;
    const target = users.find((user) => user.email === "cobrador@ejemplo.com")!;

    const reset = await call(owner, "POST", `/api/v1/users/${target.id}/reset-password`);
    const oldSession = await call(collector, "GET", "/api/v1/auth/me");
    const oldPassword = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { login: "cobrador@ejemplo.com", password: PASSWORD } });
    const newPassword = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { login: "cobrador@ejemplo.com", password: reset.json().temporaryPassword } });

    expect(reset.statusCode).toBe(200);
    expect(reset.json().temporaryPassword.length).toBeGreaterThanOrEqual(10);
    expect(oldSession.statusCode).toBe(401);
    expect(oldPassword.statusCode).toBe(401);
    expect(newPassword.statusCode).toBe(200);
    const records = (await call(owner, "GET", "/api/v1/audit")).json().records as Array<{ action: string }>;
    expect(records.map((record) => record.action)).toContain("USER_PASSWORD_RESET");
    expect(JSON.stringify(records)).not.toContain(reset.json().temporaryPassword);
  });

  it("no se puede restablecer la propia, ni la de otra organización, y solo el dueño lo hace", async () => {
    const owner = await asOwner();
    const collector = await loginAs("cobrador@ejemplo.com");
    const users = (await call(owner, "GET", "/api/v1/users")).json().users as Array<{ id: string; email: string | null }>;
    const me = users.find((user) => user.email === "dueno@ejemplo.com")!;
    const accountant = users.find((user) => user.email === "contador@ejemplo.com")!;
    const foreign = await system.services.createUser.execute({ organizationId: "01900000-0000-7000-8000-000000000002", role: "OWNER", fullName: "Otro", email: "otro@ejemplo.com", password: PASSWORD });

    expect((await call(owner, "POST", `/api/v1/users/${me.id}/reset-password`)).statusCode).toBe(422);
    expect((await call(owner, "POST", `/api/v1/users/${foreign.id}/reset-password`)).statusCode).toBe(404);
    expect((await call(collector, "POST", `/api/v1/users/${accountant.id}/reset-password`)).statusCode).toBe(403);
    expect((await call(owner, "POST", "/api/v1/users/no-es-un-id/reset-password")).statusCode).toBe(400);
  });
});

describe("guía de riesgo explicable", () => {
  it("un cliente sin cuotas vencidas queda «sin historial», con las reglas a la vista", async () => {
    const owner = await asOwner();
    const { borrower } = await activeLoan(owner);

    const response = await call(owner, "GET", `/api/v1/borrowers/${borrower.id}/risk`);

    expect(response.statusCode).toBe(200);
    expect(response.json().risk).toMatchObject({ level: "NO_HISTORY", levelLabel: "Sin historial suficiente", stats: { activeLoans: 1, dueInstallments: 0 } });
    expect(response.json().risk.rules).toMatchObject({ minHistoryInstallments: 3, onTimeGraceDays: 3, highOverdueDays: 30 });
    expect(response.json().risk.factors.length).toBeGreaterThan(0);
  });

  it("el atraso de hoy sube el riesgo y cada motivo trae su explicación", async () => {
    const owner = await asOwner();
    const { borrower } = await activeLoan(owner);

    system.harness.clock.date = "2026-12-20";
    const medium = (await call(owner, "GET", `/api/v1/borrowers/${borrower.id}/risk`)).json().risk;
    system.harness.clock.date = "2027-02-20";
    const high = (await call(owner, "GET", `/api/v1/borrowers/${borrower.id}/risk`)).json().risk;

    expect(medium.level).toBe("MEDIUM");
    expect(medium.factors.find((factor: { code: string }) => factor.code === "OVERDUE_NOW")).toMatchObject({ effect: "BAD", detail: expect.stringContaining("5 días") });
    expect(high.level).toBe("HIGH");
  });

  it("pagar a tiempo se refleja: el cobro de la primera cuota deja al cliente sin atraso", async () => {
    const owner = await asOwner();
    const { borrower, loanId } = await activeLoan(owner);
    system.harness.clock.date = "2026-12-20";
    const before = (await call(owner, "GET", `/api/v1/borrowers/${borrower.id}/risk`)).json().risk;
    const paid = await call(owner, "POST", "/api/v1/payments", { loanId, amountCents: 400_000, method: "CASH", receivedOn: "2026-12-20", idempotencyKey: "riesgo-0001" });
    const after = (await call(owner, "GET", `/api/v1/borrowers/${borrower.id}/risk`)).json().risk;

    expect(paid.statusCode).toBe(201);
    expect(before.stats.currentDaysOverdue).toBeGreaterThan(0);
    expect(after.stats.currentDaysOverdue).toBeLessThan(before.stats.currentDaysOverdue);
  });

  it("solo el personal con acceso a clientes la ve; el cliente del portal y las sesiones ajenas, no", async () => {
    const owner = await asOwner();
    const { borrower } = await activeLoan(owner);
    await system.services.createUser.execute({ organizationId: ORGANIZATION, role: "CLIENT", fullName: "Cliente Portal", phone: "9911-2233", password: PASSWORD, borrowerId: borrower.id });
    const client = await loginAs("99112233");
    const collector = await loginAs("cobrador@ejemplo.com");
    const accountant = await loginAs("contador@ejemplo.com");
    const url = `/api/v1/borrowers/${borrower.id}/risk`;

    expect((await app.inject({ method: "GET", url })).statusCode).toBe(401);
    expect((await call(client, "GET", url)).statusCode).toBe(403);
    expect((await call(collector, "GET", url)).statusCode).toBe(200);
    expect((await call(accountant, "GET", url)).statusCode).toBe(200);
    expect((await call(owner, "GET", "/api/v1/borrowers/01900000-0000-7000-8000-0000000000ff/risk")).statusCode).toBe(404);
    expect((await call(owner, "GET", "/api/v1/borrowers/no-es-un-id/risk")).statusCode).toBe(400);
  });

  it("el cliente de otra organización «no existe» para quien consulta", async () => {
    const owner = await asOwner();
    await system.services.createUser.execute({ organizationId: "01900000-0000-7000-8000-000000000002", role: "OWNER", fullName: "Dueño ajeno", email: "ajeno@ejemplo.com", password: PASSWORD });
    const foreign = await createBorrower(await loginAs("ajeno@ejemplo.com"));

    expect((await call(owner, "GET", `/api/v1/borrowers/${foreign.id}/risk`)).statusCode).toBe(404);
  });

  it("el personal ve la guía en cada pedido de préstamo; el cliente nunca la recibe sobre sí mismo", async () => {
    const owner = await asOwner();
    const { borrower } = await activeLoan(owner);
    await system.services.createUser.execute({ organizationId: ORGANIZATION, role: "CLIENT", fullName: "Cliente Portal", phone: "9911-2233", password: PASSWORD, borrowerId: borrower.id });
    const client = await loginAs("99112233");

    const created = await call(client, "POST", "/api/v1/portal/loan-requests", { amountCents: 500_000, installments: 4, paymentFrequency: "BIWEEKLY" });
    const mine = await call(client, "GET", "/api/v1/portal/loan-requests");
    const staff = await call(owner, "GET", "/api/v1/loan-requests?status=PENDING");
    const decided = await call(owner, "POST", `/api/v1/loan-requests/${created.json().request.id}/decision`, { decision: "APPROVE" });

    expect(created.json().request.risk).toBeNull();
    expect(mine.json().requests[0].risk).toBeNull();
    expect(JSON.stringify([created.json(), mine.json()])).not.toContain("levelLabel");
    expect(staff.json().requests[0].risk).toMatchObject({ level: "NO_HISTORY" });
    expect(decided.json().request.risk).toMatchObject({ level: "NO_HISTORY" });
  });
});

describe("conciliación bancaria", () => {
  const BANK = [
    "Estado de cuenta,,,,",
    "Fecha,Descripción,Referencia,Débito,Crédito",
    "15/12/2026,TRANSFERENCIA MARIA LOPEZ,BAC-1,,\"2,750.00\"",
    "16/12/2026,DEPOSITO CAJA,445566,,1000.00",
    "17/12/2026,COMISION,,25.00,",
    "18/12/2026,TRANSFERENCIA DESCONOCIDA,998877,,333.33",
  ].join("\n");

  async function clientWithReport() {
    const owner = await asOwner();
    const { borrower, loanId } = await activeLoan(owner);
    await system.services.createUser.execute({ organizationId: ORGANIZATION, role: "CLIENT", fullName: "María Fernanda López", phone: "9988-7766", password: PASSWORD, borrowerId: borrower.id });
    const client = await loginAs("99887766");
    system.harness.clock.date = "2026-12-16";
    const report = await call(client, "POST", "/api/v1/portal/payment-reports", { loanId, amountCents: 275_000, method: "TRANSFER", reference: "BAC-1", paidOn: "2026-12-15" });
    return { owner, loanId, client, reportId: report.json().report.id as string };
  }

  it("empareja el aviso del cliente, el pago ya registrado y marca lo que nadie explica, sin registrar nada", async () => {
    const { owner, loanId, reportId } = await clientWithReport();
    const registered = await call(owner, "POST", "/api/v1/payments", { loanId, amountCents: 100_000, method: "DEPOSIT", reference: "445566", receivedOn: "2026-12-16", idempotencyKey: "conc-0001" });
    const paymentsBefore = (await call(owner, "GET", `/api/v1/loans/${loanId}`)).json().loan;

    const response = await call(owner, "POST", "/api/v1/reconciliation", { csv: BANK });
    const { reconciliation } = response.json();
    const paymentsAfter = (await call(owner, "GET", `/api/v1/loans/${loanId}`)).json().loan;

    expect(registered.statusCode).toBe(201);
    expect(response.statusCode).toBe(200);
    expect(reconciliation.summary).toMatchObject({ creditLines: 3, registered: 1, reported: 1, unexplained: 1, unexplainedCents: 33_333, debitsIgnored: 1, missingInBank: 0 });
    expect(reconciliation.lines.map((line: { kind: string }) => line.kind)).toEqual(["REPORTED", "REGISTERED", "UNEXPLAINED"]);
    expect(reconciliation.lines[0].target).toMatchObject({ id: reportId, borrowerName: "María Fernanda López", amountCents: 275_000 });
    expect(reconciliation.lines[0].reasons.join(" ")).toContain("referencia");
    // Solo lectura: nada cambió en el préstamo.
    expect(paymentsAfter.balances ?? paymentsAfter).toEqual(paymentsBefore.balances ?? paymentsBefore);
  });

  it("después de aprobar el aviso, el mismo archivo ya lo muestra como registrado (repetirlo no duplica nada)", async () => {
    const { owner, reportId } = await clientWithReport();

    const before = (await call(owner, "POST", "/api/v1/reconciliation", { csv: BANK })).json().reconciliation;
    await call(owner, "POST", `/api/v1/payment-reports/${reportId}/decision`, { decision: "APPROVE" });
    const after = (await call(owner, "POST", "/api/v1/reconciliation", { csv: BANK })).json().reconciliation;
    const again = (await call(owner, "POST", "/api/v1/reconciliation", { csv: BANK })).json().reconciliation;

    expect(before.summary).toMatchObject({ reported: 1, registered: 0 });
    expect(after.summary).toMatchObject({ reported: 0, registered: 1 });
    expect(again).toEqual(after);
  });

  it("avisa de los pagos por transferencia que el banco no muestra, y los pagos en efectivo no cuentan", async () => {
    const owner = await asOwner();
    const { loanId } = await activeLoan(owner);
    system.harness.clock.date = "2026-12-16";
    await call(owner, "POST", "/api/v1/payments", { loanId, amountCents: 100_000, method: "TRANSFER", receivedOn: "2026-12-16", idempotencyKey: "conc-0002" });
    await call(owner, "POST", "/api/v1/payments", { loanId, amountCents: 50_000, method: "CASH", receivedOn: "2026-12-16", idempotencyKey: "conc-0003" });

    const { reconciliation } = (await call(owner, "POST", "/api/v1/reconciliation", { csv: "Fecha,Descripción,Crédito\n15/12/2026,Otro depósito,777.00\n20/12/2026,Otro,12.00\n" })).json();

    expect(reconciliation.missingInBank).toHaveLength(1);
    expect(reconciliation.missingInBank[0]).toMatchObject({ amountCents: 100_000 });
  });

  it("un pago revertido deja de contar como registrado", async () => {
    const owner = await asOwner();
    const { loanId } = await activeLoan(owner);
    system.harness.clock.date = "2026-12-16";
    const payment = await call(owner, "POST", "/api/v1/payments", { loanId, amountCents: 100_000, method: "TRANSFER", receivedOn: "2026-12-16", idempotencyKey: "conc-0004" });
    await call(owner, "POST", `/api/v1/payments/${payment.json().paymentId}/reverse`, { reason: "Se registró dos veces" });

    const { reconciliation } = (await call(owner, "POST", "/api/v1/reconciliation", { csv: "Fecha,Descripción,Crédito\n16/12/2026,Depósito,1000.00\n" })).json();

    expect(reconciliation.summary).toMatchObject({ registered: 0, unexplained: 1, missingInBank: 0 });
  });

  it("explica en español cuando el archivo no sirve y exige permiso", async () => {
    const owner = await asOwner();
    const collector = await loginAs("cobrador@ejemplo.com");
    const accountant = await loginAs("contador@ejemplo.com");

    const bad = await call(owner, "POST", "/api/v1/reconciliation", { csv: "nombre,edad\nAna,30" });

    expect(bad.statusCode).toBe(422);
    expect(bad.json().error.message).toContain("fila de títulos");
    expect((await call(owner, "POST", "/api/v1/reconciliation", { csv: "" })).statusCode).toBe(400);
    expect((await app.inject({ method: "POST", url: "/api/v1/reconciliation", payload: { csv: BANK } })).statusCode).toBe(401);
    expect((await call(collector, "POST", "/api/v1/reconciliation", { csv: BANK })).statusCode).toBe(403);
    expect((await call(accountant, "POST", "/api/v1/reconciliation", { csv: BANK })).statusCode).toBe(200);
  });

  it("un cliente de otra organización no aparece: cada quien concilia solo lo suyo", async () => {
    const owner = await asOwner();
    await system.services.createUser.execute({ organizationId: "01900000-0000-7000-8000-000000000002", role: "OWNER", fullName: "Dueño ajeno", email: "ajeno@ejemplo.com", password: PASSWORD });
    const foreign = await loginAs("ajeno@ejemplo.com");
    const { loanId } = await activeLoan(owner);
    system.harness.clock.date = "2026-12-16";
    await call(owner, "POST", "/api/v1/payments", { loanId, amountCents: 100_000, method: "TRANSFER", receivedOn: "2026-12-16", idempotencyKey: "conc-0005" });

    const { reconciliation } = (await call(foreign, "POST", "/api/v1/reconciliation", { csv: "Fecha,Descripción,Crédito\n16/12/2026,Depósito,1000.00\n" })).json();

    expect(reconciliation.summary).toMatchObject({ registered: 0, unexplained: 1 });
  });
});

describe("conciliación bancaria con archivos grandes", () => {
  it("acepta un archivo de casi el tamaño máximo con muchas comillas y saltos de línea, y rechaza uno que se pasa", async () => {
    const owner = await asOwner();
    // Cada fila lleva comillas y salto de línea: al viajar como JSON ocupan el doble, y aun así debe caber.
    const header = "Fecha,Descripción,Crédito\n";
    const row = '03/12/2026,"TRANSFERENCIA ""CLIENTE""","1,000.00"\n';
    const rows = Math.floor((399_000 - header.length) / row.length);
    const big = header + row.repeat(Math.min(rows, 2900));
    const tooBig = "a".repeat(400_001);

    const accepted = await call(owner, "POST", "/api/v1/reconciliation", { csv: big });
    const rejected = await call(owner, "POST", "/api/v1/reconciliation", { csv: tooBig });

    expect(accepted.statusCode).toBe(200);
    expect(accepted.json().reconciliation.summary.creditLines).toBe(Math.min(rows, 2900));
    expect(rejected.statusCode).toBe(400);
  });

  it("un archivo con demasiadas filas se rechaza con un aviso claro, no con un error del servidor", async () => {
    const owner = await asOwner();
    const csv = "Fecha,Descripción,Crédito\n" + "03/12/2026,x,1.00\n".repeat(3100);

    const response = await call(owner, "POST", "/api/v1/reconciliation", { csv });

    expect(response.statusCode).toBe(422);
    expect(response.json().error.message).toContain("demasiadas filas");
  });
});


describe("ruta del día del cobrador", () => {
  it("ordena: primero quien prometió pagar hoy, luego los atrasados y al final los que vencen hoy", async () => {
    const owner = await asOwner();
    const collector = await loginAs("cobrador@ejemplo.com");
    const first = await activeLoan(owner);
    const second = await activeLoan(owner, "0801-1990-22222");
    system.harness.clock.date = "2026-12-20";
    // El primer préstamo ya está atrasado (5 días); el segundo también, pero su cliente prometió pagar hoy.
    await call(collector, "POST", `/api/v1/loans/${second.loanId}/contacts`, { channel: "CALL", outcome: "PROMISED", promisedOn: "2026-12-20", promisedAmountCents: 100_000 });

    const route = await call(collector, "GET", "/api/v1/route/today");
    const stops = route.json().stops as Array<{ loanId: string; reason: string; daysOverdue: number; dueNowCents: number; contactedToday: boolean; phone: string | null }>;

    expect(route.statusCode).toBe(200);
    expect(stops.map((stop) => stop.reason)).toEqual(["PROMISED_TODAY", "OVERDUE"]);
    expect(stops[0]).toMatchObject({ loanId: second.loanId, contactedToday: true, promisedOn: "2026-12-20", promisedAmountCents: 100_000 });
    expect(stops[1]).toMatchObject({ loanId: first.loanId, daysOverdue: 5, contactedToday: false });
    expect(stops[1]!.dueNowCents).toBeGreaterThan(0);
  });

  it("una cuota que vence hoy sale como «vence hoy» y lo que aún no vence no aparece", async () => {
    const owner = await asOwner();
    const collector = await loginAs("cobrador@ejemplo.com");
    await activeLoan(owner);

    const early = (await call(collector, "GET", "/api/v1/route/today")).json().stops;
    system.harness.clock.date = "2026-12-15";
    const dueToday = (await call(collector, "GET", "/api/v1/route/today")).json().stops;

    expect(early).toEqual([]);
    expect(dueToday).toHaveLength(1);
    expect(dueToday[0]).toMatchObject({ reason: "DUE_TODAY", daysOverdue: 0 });
  });

  it("pagar la cuota saca al cliente de la ruta", async () => {
    const owner = await asOwner();
    const { loanId } = await activeLoan(owner);
    system.harness.clock.date = "2026-12-15";
    const before = (await call(owner, "GET", "/api/v1/route/today")).json().stops;
    const due = before[0].dueNowCents as number;

    await call(owner, "POST", "/api/v1/payments", { loanId, amountCents: due, method: "CASH", idempotencyKey: "ruta-0001" });

    expect(before).toHaveLength(1);
    expect((await call(owner, "GET", "/api/v1/route/today")).json().stops).toEqual([]);
  });

  it("la ven el dueño y el cobrador; el contador y el cliente no; y cada organización ve solo la suya", async () => {
    const owner = await asOwner();
    const collector = await loginAs("cobrador@ejemplo.com");
    const accountant = await loginAs("contador@ejemplo.com");
    const { borrower } = await activeLoan(owner);
    await system.services.createUser.execute({ organizationId: ORGANIZATION, role: "CLIENT", fullName: "Cliente Portal", phone: "9911-2233", password: PASSWORD, borrowerId: borrower.id });
    const client = await loginAs("99112233");
    await system.services.createUser.execute({ organizationId: "01900000-0000-7000-8000-000000000002", role: "OWNER", fullName: "Dueño ajeno", email: "ajeno@ejemplo.com", password: PASSWORD });
    const foreign = await loginAs("ajeno@ejemplo.com");
    system.harness.clock.date = "2026-12-20";

    expect((await call(owner, "GET", "/api/v1/route/today")).statusCode).toBe(200);
    expect((await call(collector, "GET", "/api/v1/route/today")).json().stops).toHaveLength(1);
    expect((await call(accountant, "GET", "/api/v1/route/today")).statusCode).toBe(403);
    expect((await call(client, "GET", "/api/v1/route/today")).statusCode).toBe(403);
    expect((await app.inject({ method: "GET", url: "/api/v1/route/today" })).statusCode).toBe(401);
    expect((await call(foreign, "GET", "/api/v1/route/today")).json().stops).toEqual([]);
  });
});

describe("alertas del tablero con límites configurables", () => {
  const limits = (maxConcentrationBp: number | null, minLiquidityDays: number | null) => ({ name: "Crédito de prueba", riskLimits: { maxConcentrationBp, minLiquidityDays } });

  it("sin límites no hay alertas; con límites el tablero avisa cuando se pasan, y quitar los límites quita las alertas", async () => {
    const owner = await asOwner();
    await call(owner, "POST", "/api/v1/capital", { type: "CONTRIBUTION", amountCents: 5_000_000, method: "TRANSFER" });
    await activeLoan(owner);

    const without = (await call(owner, "GET", "/api/v1/dashboard")).json().dashboard ?? (await call(owner, "GET", "/api/v1/dashboard")).json();
    const saved = await call(owner, "PUT", "/api/v1/settings", limits(1000, 365));
    const warned = (await call(owner, "GET", "/api/v1/dashboard")).json();
    await call(owner, "PUT", "/api/v1/settings", { name: "Crédito de prueba", riskLimits: null });
    const cleared = (await call(owner, "GET", "/api/v1/dashboard")).json();

    expect(without.alerts).toEqual([]);
    expect(saved.statusCode).toBe(200);
    expect(saved.json().settings.riskLimits).toEqual({ maxConcentrationBp: 1000, minLiquidityDays: 365 });
    expect(warned.alerts.map((alert: { code: string }) => alert.code)).toEqual(expect.arrayContaining(["CONCENTRATION", "LIQUIDITY"]));
    expect(warned.alerts.find((alert: { code: string }) => alert.code === "CONCENTRATION").detail).toContain("tu límite es 10 %");
    expect(cleared.alerts).toEqual([]);
  });

  it("un límite que no se pasa no avisa, y un formulario parcial conserva los límites", async () => {
    const owner = await asOwner();
    await call(owner, "POST", "/api/v1/capital", { type: "CONTRIBUTION", amountCents: 5_000_000, method: "TRANSFER" });
    await activeLoan(owner);
    await call(owner, "PUT", "/api/v1/settings", limits(10_000, 1));

    const quiet = (await call(owner, "GET", "/api/v1/dashboard")).json();
    // Un guardado que no menciona los límites no los borra.
    await call(owner, "PUT", "/api/v1/settings", { name: "Otro nombre" });
    const kept = (await call(owner, "GET", "/api/v1/settings")).json().settings;

    expect(quiet.alerts).toEqual([]);
    expect(kept.riskLimits).toEqual({ maxConcentrationBp: 10_000, minLiquidityDays: 1 });
  });

  it("rechaza límites sin sentido y solo el dueño los cambia", async () => {
    const owner = await asOwner();
    const collector = await loginAs("cobrador@ejemplo.com");

    for (const bad of [limits(50, null), limits(10_001, null), limits(null, 0), limits(null, 366), limits(1.5 as never, null)]) {
      expect((await call(owner, "PUT", "/api/v1/settings", bad)).statusCode).toBe(400);
    }
    expect((await call(collector, "PUT", "/api/v1/settings", limits(3000, 7))).statusCode).toBe(403);
    // Con los dos vacíos se guarda «sin límites».
    const none = await call(owner, "PUT", "/api/v1/settings", limits(null, null));
    expect(none.json().settings.riskLimits).toBeNull();
  });
});

describe("ubicación al cobrar", () => {
  const where = { latitude: 14.5123456, longitude: -88.9012349, accuracyM: 18 };

  it("el cobro guarda la ubicación solo si se envía, y solo el dueño la consulta", async () => {
    const owner = await asOwner();
    const collector = await loginAs("cobrador@ejemplo.com");
    const accountant = await loginAs("contador@ejemplo.com");
    const { loanId } = await activeLoan(owner);

    const withPlace = await call(collector, "POST", "/api/v1/payments", { loanId, amountCents: 100_000, method: "CASH", idempotencyKey: "ubic-0001", location: where });
    const withoutPlace = await call(collector, "POST", "/api/v1/payments", { loanId, amountCents: 50_000, method: "CASH", idempotencyKey: "ubic-0002" });
    const seen = await call(owner, "GET", `/api/v1/loans/${loanId}/locations`);

    expect(withPlace.statusCode).toBe(201);
    expect(withoutPlace.statusCode).toBe(201);
    expect(seen.json().locations).toEqual([{ paymentId: withPlace.json().paymentId, latitude: 14.512346, longitude: -88.901235, accuracyM: 18, receivedOn: "2026-12-01" }]);
    expect((await call(collector, "GET", `/api/v1/loans/${loanId}/locations`)).statusCode).toBe(403);
    expect((await call(accountant, "GET", `/api/v1/loans/${loanId}/locations`)).statusCode).toBe(403);
    expect((await app.inject({ method: "GET", url: `/api/v1/loans/${loanId}/locations` })).statusCode).toBe(401);
  });

  it("la ubicación nunca sale en lo que ven el cobrador ni el cliente (detalle del préstamo y portal)", async () => {
    const owner = await asOwner();
    const collector = await loginAs("cobrador@ejemplo.com");
    const { borrower, loanId } = await activeLoan(owner);
    await call(collector, "POST", "/api/v1/payments", { loanId, amountCents: 100_000, method: "CASH", idempotencyKey: "ubic-0003", location: where });
    await system.services.createUser.execute({ organizationId: ORGANIZATION, role: "CLIENT", fullName: "Cliente Portal", phone: "9911-2233", password: PASSWORD, borrowerId: borrower.id });
    const client = await loginAs("99112233");

    const bodies = [
      (await call(collector, "GET", `/api/v1/loans/${loanId}`)).body,
      (await call(owner, "GET", `/api/v1/loans/${loanId}`)).body,
      (await call(client, "GET", "/api/v1/portal/loans")).body,
      (await call(owner, "GET", "/api/v1/audit")).body,
    ].join("\n");

    expect(bodies).not.toContain("14.51");
    expect(bodies).not.toContain("88.90");
    expect(bodies).not.toContain("latitude");
  });

  it("rechaza ubicaciones imposibles y repetir el cobro no cambia la ubicación guardada", async () => {
    const owner = await asOwner();
    const { loanId } = await activeLoan(owner);
    const pay = (location: object, key: string) => call(owner, "POST", "/api/v1/payments", { loanId, amountCents: 100_000, method: "CASH", idempotencyKey: key, location });

    for (const bad of [{ latitude: 91, longitude: 0 }, { latitude: 0, longitude: -181 }, { latitude: "14", longitude: 0 }, { longitude: 0 }, { latitude: 0, longitude: 0, accuracyM: -1 }]) {
      expect((await pay(bad, "ubic-malo-1")).statusCode).toBe(400);
    }
    const first = await pay(where, "ubic-0004");
    const replay = await pay({ latitude: 1, longitude: 1 }, "ubic-0004");

    expect(first.statusCode).toBe(201);
    expect(replay.statusCode).toBe(200);
    expect((await call(owner, "GET", `/api/v1/loans/${loanId}/locations`)).json().locations).toHaveLength(1);
    expect((await call(owner, "GET", `/api/v1/loans/${loanId}/locations`)).json().locations[0].latitude).toBe(14.512346);
  });

  it("un pago revertido no lista el reverso y un préstamo ajeno «no existe»", async () => {
    const owner = await asOwner();
    await system.services.createUser.execute({ organizationId: "01900000-0000-7000-8000-000000000002", role: "OWNER", fullName: "Dueño ajeno", email: "ajeno@ejemplo.com", password: PASSWORD });
    const foreign = await loginAs("ajeno@ejemplo.com");
    const { loanId } = await activeLoan(owner);
    const paid = await call(owner, "POST", "/api/v1/payments", { loanId, amountCents: 100_000, method: "CASH", idempotencyKey: "ubic-0005", location: where });
    await call(owner, "POST", `/api/v1/payments/${paid.json().paymentId}/reverse`, { reason: "Se registró dos veces" });

    const mine = (await call(owner, "GET", `/api/v1/loans/${loanId}/locations`)).json().locations;

    expect(mine).toHaveLength(1);
    expect((await call(foreign, "GET", `/api/v1/loans/${loanId}/locations`)).statusCode).toBe(404);
    expect((await call(owner, "GET", "/api/v1/loans/01900000-0000-7000-8000-0000000000ff/locations")).statusCode).toBe(404);
  });
});


describe("capital disponible para prestar", () => {
  /** Como en producción: aquí SÍ se exige capital para crear préstamos (en las demás pruebas no, para no precargarlo cada vez). */
  beforeEach(async () => {
    await app.close();
    system = createMemoryServices({ today: "2026-12-01", requireFunds: true });
    app = await buildApp(system.services, { loginRateLimitPerMinute: 1000, globalRateLimitPerMinute: 10_000 });
    for (const [role, email] of [
      ["OWNER", "dueno@ejemplo.com"],
      ["COLLECTOR", "cobrador@ejemplo.com"],
      ["ACCOUNTANT", "contador@ejemplo.com"],
    ] as const) {
      await system.services.createUser.execute({ organizationId: ORGANIZATION, role, fullName: `Usuario ${role}`, email, password: PASSWORD });
    }
  });

  const contribute = (cookie: string, amountCents: number) => call(cookie, "POST", "/api/v1/capital", { type: "CONTRIBUTION", amountCents, method: "CASH" });
  const create = (cookie: string, borrowerId: string, principalCents: number) => call(cookie, "POST", "/api/v1/loans", { borrowerId, terms: { ...terms, principalCents } });
  const capacity = async (cookie: string) => (await call(cookie, "GET", "/api/v1/loans/capacity")).json().capacity;

  it("sin capital no se crea ningún préstamo, ni de un lempira", async () => {
    const owner = await asOwner();
    const borrower = await createBorrower(owner);

    const tiny = await create(owner, borrower.id, 100);
    const big = await create(owner, borrower.id, 1_000_000);

    expect(tiny.statusCode).toBe(409);
    expect(tiny.json().error.message).toContain("No hay capital disponible para prestar");
    expect(big.statusCode).toBe(409);
    expect(await capacity(owner)).toEqual({ cashCents: 0, committedCents: 0, availableCents: 0 });
  });

  it("con L 200,000 no se aprueba un millón; sí lo que cabe, y lo ya prometido cuenta", async () => {
    const owner = await asOwner();
    const borrower = await createBorrower(owner);
    await contribute(owner, 20_000_000);

    const million = await create(owner, borrower.id, 100_000_000);
    const fits = await create(owner, borrower.id, 15_000_000);
    const secondTooBig = await create(owner, borrower.id, 10_000_000);

    expect(million.statusCode).toBe(409);
    expect(million.json().error.message).toContain("supera el capital disponible para prestar");
    expect(million.json().error.message).toContain("200,000.00");
    expect(fits.statusCode).toBe(201);
    // 150,000 ya están prometidos en el préstamo aprobado: solo quedan 50,000 por prestar.
    expect(secondTooBig.statusCode).toBe(409);
    expect(secondTooBig.json().error.message).toContain("ya comprometidos");
    expect(await capacity(owner)).toEqual({ cashCents: 20_000_000, committedCents: 15_000_000, availableCents: 5_000_000 });
  });

  it("el monto exacto del disponible sí entra y un centavo más no; al agotarse, nada más", async () => {
    const owner = await asOwner();
    const borrower = await createBorrower(owner);
    await contribute(owner, 20_000_000);

    const over = await create(owner, borrower.id, 20_000_001);
    const exact = await create(owner, borrower.id, 20_000_000);
    const afterwards = await create(owner, borrower.id, 100);
    const disbursed = await call(owner, "POST", `/api/v1/loans/${exact.json().loan.id}/disburse`, { method: "CASH" });
    const exhausted = await create(owner, borrower.id, 100);

    expect(over.statusCode).toBe(409);
    expect(exact.statusCode).toBe(201);
    expect(afterwards.statusCode).toBe(409);
    expect(disbursed.statusCode).toBe(200);
    expect(exhausted.statusCode).toBe(409);
    expect(exhausted.json().error.message).toContain("No hay capital disponible para prestar");
    expect(await capacity(owner)).toEqual({ cashCents: 0, committedCents: 0, availableCents: 0 });
  });

  it("recuperar el capital con pagos vuelve a permitir préstamos", async () => {
    const owner = await asOwner();
    const borrower = await createBorrower(owner);
    await contribute(owner, 10_000_000);
    const loan = (await create(owner, borrower.id, 10_000_000)).json().loan;
    await call(owner, "POST", `/api/v1/loans/${loan.id}/disburse`, { method: "CASH" });
    const blocked = await create(owner, borrower.id, 100_000);

    await call(owner, "POST", "/api/v1/payments", { loanId: loan.id, amountCents: 1_000_000, method: "CASH", idempotencyKey: "capital-0001" });
    const allowed = await create(owner, borrower.id, 100_000);

    expect(blocked.statusCode).toBe(409);
    expect(allowed.statusCode).toBe(201);
  });

  it("el pedido del cliente se niega sin mostrarle las cifras del prestamista, y el visto bueno revisa el capital de ese momento", async () => {
    const owner = await asOwner();
    const { borrower } = { borrower: await createBorrower(owner) };
    await system.services.createUser.execute({ organizationId: ORGANIZATION, role: "CLIENT", fullName: "Cliente Portal", phone: "9911-2233", password: PASSWORD, borrowerId: borrower.id });
    const client = await loginAs("99112233");
    const ask = (amountCents: number) => call(client, "POST", "/api/v1/portal/loan-requests", { amountCents, installments: 4, paymentFrequency: "BIWEEKLY" });

    const noCapital = await ask(500_000);
    await contribute(owner, 20_000_000);
    const tooMuch = await ask(30_000_000);
    const fits = await ask(1_000_000);
    // Antes de decidir, el prestamista presta casi todo el capital a otra persona.
    const other = await createBorrower(owner, "0801-1990-22222");
    await create(owner, other.id, 19_500_000);
    const decided = await call(owner, "POST", `/api/v1/loan-requests/${fits.json().request.id}/decision`, { decision: "APPROVE" });

    expect(noCapital.statusCode).toBe(409);
    expect(tooMuch.statusCode).toBe(409);
    expect(JSON.stringify([noCapital.json(), tooMuch.json()])).not.toMatch(/200,000|capital|caja/i);
    expect(fits.statusCode).toBe(201);
    expect(decided.statusCode).toBe(409);
    expect(decided.json().error.message).toContain("supera el capital disponible");
    // Y no queda aprobado: sigue por revisar.
    expect((await call(owner, "GET", "/api/v1/loan-requests?status=PENDING")).json().requests).toHaveLength(1);
  });

  it("la capacidad solo la consulta quien aprueba préstamos", async () => {
    const owner = await asOwner();
    const collector = await loginAs("cobrador@ejemplo.com");

    expect((await call(owner, "GET", "/api/v1/loans/capacity")).statusCode).toBe(200);
    expect((await call(collector, "GET", "/api/v1/loans/capacity")).statusCode).toBe(403);
    expect((await app.inject({ method: "GET", url: "/api/v1/loans/capacity" })).statusCode).toBe(401);
  });

  it("cada organización tiene su propio capital: el de una no sirve para la otra", async () => {
    const owner = await asOwner();
    await system.services.createUser.execute({ organizationId: "01900000-0000-7000-8000-000000000002", role: "OWNER", fullName: "Dueño ajeno", email: "ajeno@ejemplo.com", password: PASSWORD });
    const foreign = await loginAs("ajeno@ejemplo.com");
    await contribute(foreign, 50_000_000);
    const borrower = await createBorrower(owner);

    const rejected = await create(owner, borrower.id, 100);

    expect(rejected.statusCode).toBe(409);
    expect(await capacity(foreign)).toMatchObject({ availableCents: 50_000_000 });
  });
});

describe("datos numéricos con la longitud exacta (el servidor también los valida)", () => {
  const create = (cookie: string, patch: object) =>
    call(cookie, "POST", "/api/v1/borrowers", { fullName: "Prueba Datos", nationalId: "0801-1990-12345", phone: "9988-7766", privacyConsent: true, ...patch });

  it("rechaza un DNI que no tiene 13 dígitos o trae letras", async () => {
    const owner = await asOwner();

    for (const nationalId of ["0801-1990-1234", "0801-1990-123456", "08011990123456789012", "abcd-efgh-ijklm", "ocho cero uno", "0801-1990-1234a"]) {
      const response = await create(owner, { nationalId });
      expect([400, 422], `DNI ${nationalId}`).toContain(response.statusCode);
    }
    expect((await create(owner, { nationalId: "0801-1990-12345" })).statusCode).toBe(201);
  });

  it("rechaza un teléfono que no tiene 8 dígitos o trae letras", async () => {
    const owner = await asOwner();
    let dni = 20000;

    for (const phone of ["9".repeat(500), "9988776", "998877665", "llamar al jefe", "9988-77aa"]) {
      const response = await create(owner, { nationalId: `0801-1990-${dni++}`, phone });
      expect([400, 422], `teléfono ${phone.slice(0, 20)}`).toContain(response.statusCode);
    }
    expect((await create(owner, { nationalId: `0801-1990-${dni++}`, phone: "99887766" })).statusCode).toBe(201);
  });

  it("rechaza un monto de préstamo escrito en letras o con valores imposibles", async () => {
    const owner = await asOwner();
    const borrower = await createBorrower(owner);

    for (const principalCents of ["ocho mil", "8000", 0, -5, 1.5, null]) {
      const response = await call(owner, "POST", "/api/v1/loans", { borrowerId: borrower.id, terms: { ...terms, principalCents } });
      expect([400, 422], `monto ${String(principalCents)}`).toContain(response.statusCode);
    }
  });
});
