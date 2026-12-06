import { Money } from "@app/domain";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { newUuidV7 } from "../shared/infrastructure/postgres/uuid";
import { createMemoryServices } from "../testing/memory-services";
import { buildApp } from "./app";
import { SESSION_COOKIE } from "./security";

const ORGANIZATION = "01900000-0000-7000-8000-000000000001";
const OTHER_ORGANIZATION = "01900000-0000-7000-8000-000000000002";
const PASSWORD = "una-clave-larga-123";
// Un préstamo con inicio en el pasado: ya tiene cuotas atrasadas (hoy es 2026-12-01).
const terms = { principalCents: 1_000_000, rateBp: 500, ratePeriod: "MONTHLY", paymentFrequency: "BIWEEKLY", installments: 4, startDate: "2026-09-01" };
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64").toString("base64");

let system: ReturnType<typeof createMemoryServices>;
let app: FastifyInstance;

const call = (cookie: string, method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", url: string, payload?: unknown): Promise<LightMyRequestResponse> =>
  app.inject({ method, url, payload: payload as object | undefined, headers: { cookie } });

async function loginAs(email: string): Promise<string> {
  const response = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { login: email, password: PASSWORD } });
  expect(response.statusCode, response.body).toBe(200);
  return `${SESSION_COOKIE}=${response.cookies.find((item) => item.name === SESSION_COOKIE)!.value}`;
}

const idOf = async (email: string): Promise<string> => (await system.users.findByLogin({ email }))!.id;

interface Client {
  id: string;
  nationalId: string;
  loanId: string;
}

let owner: string;
let ana: string;
let beto: string;
let accountant: string;
let anaId: string;
let betoId: string;
/** Ana tiene a María, Beto a Pedro y Rosa no tiene cobrador. */
let maria: Client;
let pedro: Client;
let rosa: Client;

async function clientWithLoan(name: string, nationalId: string, collectorId: string | null): Promise<Client> {
  const created = await call(owner, "POST", "/api/v1/borrowers", { fullName: name, nationalId, privacyConsent: true });
  expect(created.statusCode, created.body).toBe(201);
  const id = created.json().borrower.id as string;
  const approved = await call(owner, "POST", "/api/v1/loans", { borrowerId: id, terms, lateFee: { type: "PERCENT_OF_OVERDUE", rateBp: 500 }, graceDays: 2 });
  expect(approved.statusCode, approved.body).toBe(201);
  const loanId = approved.json().loan.id as string;
  expect((await call(owner, "POST", `/api/v1/loans/${loanId}/disburse`, { method: "CASH" })).statusCode).toBe(200);
  if (collectorId) {
    expect((await call(owner, "POST", "/api/v1/borrowers/assign", { borrowerIds: [id], collectorId })).statusCode).toBe(200);
  }
  return { id, nationalId, loanId };
}

beforeEach(async () => {
  system = createMemoryServices({ today: "2026-12-01" });
  app = await buildApp(system.services, { loginRateLimitPerMinute: 1000, globalRateLimitPerMinute: 10_000 });
  for (const [role, email] of [
    ["OWNER", "dueno@ejemplo.com"],
    ["COLLECTOR", "ana@ejemplo.com"],
    ["COLLECTOR", "beto@ejemplo.com"],
    ["ACCOUNTANT", "contador@ejemplo.com"],
  ] as const) {
    await system.services.createUser.execute({ organizationId: ORGANIZATION, role, fullName: `Usuario ${email.split("@")[0]}`, email, password: PASSWORD });
  }
  owner = await loginAs("dueno@ejemplo.com");
  ana = await loginAs("ana@ejemplo.com");
  beto = await loginAs("beto@ejemplo.com");
  accountant = await loginAs("contador@ejemplo.com");
  anaId = await idOf("ana@ejemplo.com");
  betoId = await idOf("beto@ejemplo.com");
  maria = await clientWithLoan("María López", "0801-1990-11111", anaId);
  pedro = await clientWithLoan("Pedro Pérez", "0801-1990-22222", betoId);
  rosa = await clientWithLoan("Rosa Ríos", "0801-1990-33333", null);
});

afterEach(async () => {
  await app.close();
});

const idsOf = (response: LightMyRequestResponse, key: "borrowers" | "loans"): string[] => (response.json()[key] as Array<{ id: string }>).map((item) => item.id).sort();

describe("lo que ve cada quien", () => {
  it("el cobrador ve solo su cartera en clientes, préstamos y cobranza; el dueño ve todo y puede filtrar", async () => {
    const mine = await call(ana, "GET", "/api/v1/borrowers");
    expect(idsOf(mine, "borrowers")).toEqual([maria.id]);
    expect(mine.json().page.total).toBe(1);
    expect(idsOf(await call(ana, "GET", "/api/v1/loans"), "loans")).toEqual([maria.loanId]);
    expect(idsOf(await call(ana, "GET", "/api/v1/loans?overdue=true"), "loans")).toEqual([maria.loanId]);
    expect(idsOf(await call(beto, "GET", "/api/v1/loans"), "loans")).toEqual([pedro.loanId]);

    const all = await call(owner, "GET", "/api/v1/borrowers");
    expect(idsOf(all, "borrowers")).toEqual([maria.id, pedro.id, rosa.id].sort());
    expect(all.json().page.total).toBe(3);
    expect(idsOf(await call(owner, "GET", "/api/v1/borrowers?collector=none"), "borrowers")).toEqual([rosa.id]);
    expect(idsOf(await call(owner, "GET", `/api/v1/borrowers?collector=${betoId}`), "borrowers")).toEqual([pedro.id]);
    expect(idsOf(await call(owner, "GET", "/api/v1/loans"), "loans")).toHaveLength(3);
    expect(idsOf(await call(accountant, "GET", "/api/v1/loans"), "loans")).toHaveLength(3);
    expect((await call(owner, "GET", "/api/v1/borrowers?collector=nadie")).statusCode).toBe(400);
  });

  it("el cobrador no puede ver la cartera de otro filtrando, ni encontrar por DNI a un cliente ajeno", async () => {
    expect(idsOf(await call(ana, "GET", `/api/v1/borrowers?collector=${betoId}`), "borrowers")).toEqual([maria.id]);
    expect(idsOf(await call(ana, "GET", "/api/v1/borrowers?collector=none"), "borrowers")).toEqual([maria.id]);
    expect((await call(ana, "GET", `/api/v1/borrowers?q=${pedro.nationalId}`)).json().borrowers).toEqual([]);
    expect(idsOf(await call(ana, "GET", `/api/v1/borrowers?q=${maria.nationalId}`), "borrowers")).toEqual([maria.id]);
    expect((await call(ana, "GET", "/api/v1/borrowers?q=Pedro")).json().page.total).toBe(0);
    expect((await call(ana, "GET", `/api/v1/loans?borrowerId=${pedro.id}`)).json().loans).toEqual([]);
  });

  it("lo ajeno «no existe» para el cobrador: clientes, préstamos, cuotas, recibos, contactos y documentos", async () => {
    const payment = await call(owner, "POST", "/api/v1/payments", { loanId: pedro.loanId, amountCents: 100_000, method: "CASH", idempotencyKey: "pago-de-pedro-1" });
    expect(payment.statusCode, payment.body).toBe(201);
    const paymentId = payment.json().paymentId as string;
    const document = await call(owner, "POST", `/api/v1/borrowers/${pedro.id}/documents`, { kind: "ID_FRONT", filename: "dni.png", dataBase64: PNG });
    expect(document.statusCode, document.body).toBe(201);
    const fileId = document.json().document.id as string;

    const notFound = [
      await call(ana, "GET", `/api/v1/borrowers/${pedro.id}`),
      await call(ana, "GET", `/api/v1/borrowers/${pedro.id}/risk`),
      await call(ana, "PATCH", `/api/v1/borrowers/${pedro.id}`, { phone: "99887766" }),
      await call(ana, "GET", `/api/v1/borrowers/${pedro.id}/documents`),
      await call(ana, "GET", `/api/v1/borrowers/${pedro.id}/references`),
      await call(ana, "GET", `/api/v1/loans/${pedro.loanId}`),
      await call(ana, "GET", `/api/v1/loans/${pedro.loanId}/settlement`),
      await call(ana, "GET", `/api/v1/loans/${pedro.loanId}/guarantor`),
      await call(ana, "GET", `/api/v1/loans/${pedro.loanId}/signed-contracts`),
      await call(ana, "GET", `/api/v1/loans/${pedro.loanId}/contacts`),
      await call(ana, "POST", `/api/v1/loans/${pedro.loanId}/contacts`, { channel: "CALL", outcome: "NO_ANSWER" }),
      await call(ana, "POST", "/api/v1/payments", { loanId: pedro.loanId, amountCents: 1000, method: "CASH", idempotencyKey: "intento-ajeno-1" }),
      await call(ana, "GET", `/api/v1/payments/${paymentId}/receipt`),
      await call(ana, "GET", `/api/v1/payments/${paymentId}/receipt.pdf`),
      await call(ana, "GET", `/api/v1/files/${fileId}`),
      await call(ana, "DELETE", `/api/v1/files/${fileId}`),
    ];
    expect(notFound.map((response) => response.statusCode)).toEqual(notFound.map(() => 404));
    // Y nada de eso salió de ahí: ni un cobro, ni un contacto.
    expect((await call(owner, "GET", `/api/v1/loans/${pedro.loanId}`)).json().loan.payments).toHaveLength(1);
    expect((await call(owner, "GET", `/api/v1/loans/${pedro.loanId}/contacts`)).json().contacts).toEqual([]);

    // El dueño sí ve todo eso, y el dueño de Pedro (Beto) también.
    expect((await call(owner, "GET", `/api/v1/files/${fileId}`)).statusCode).toBe(200);
    expect((await call(beto, "GET", `/api/v1/borrowers/${pedro.id}`)).statusCode).toBe(200);
    expect((await call(beto, "GET", `/api/v1/payments/${paymentId}/receipt`)).statusCode).toBe(200);
    expect((await call(beto, "GET", `/api/v1/files/${fileId}`)).statusCode).toBe(200);
  });

  it("lo suyo sí lo hace: cobra, registra contactos, sube documentos y baja recibos", async () => {
    const payment = await call(ana, "POST", "/api/v1/payments", { loanId: maria.loanId, amountCents: 100_000, method: "CASH", idempotencyKey: "pago-de-maria-1" });
    expect(payment.statusCode, payment.body).toBe(201);
    expect((await call(ana, "GET", `/api/v1/payments/${payment.json().paymentId}/receipt.pdf`)).statusCode).toBe(200);
    expect((await call(ana, "POST", `/api/v1/loans/${maria.loanId}/contacts`, { channel: "WHATSAPP", outcome: "SPOKE" })).statusCode).toBe(201);
    const upload = await call(ana, "POST", `/api/v1/borrowers/${maria.id}/documents`, { kind: "ID_FRONT", filename: "dni.png", dataBase64: PNG });
    expect(upload.statusCode, upload.body).toBe(201);
    expect((await call(ana, "GET", `/api/v1/files/${upload.json().document.id}`)).statusCode).toBe(200);
    expect((await call(ana, "GET", `/api/v1/loans/${maria.loanId}`)).statusCode).toBe(200);
    expect((await call(ana, "GET", `/api/v1/loans/${maria.loanId}/settlement`)).statusCode).toBe(200);
  });

  it("los contactos recientes y la ruta del día traen solo lo de su cartera", async () => {
    for (const [cookie, loanId] of [[ana, maria.loanId], [beto, pedro.loanId]] as const) {
      expect((await call(cookie, "POST", `/api/v1/loans/${loanId}/contacts`, { channel: "CALL", outcome: "NO_ANSWER" })).statusCode).toBe(201);
    }
    expect((await call(ana, "GET", "/api/v1/contacts")).json().contacts.map((contact: { loanId: string }) => contact.loanId)).toEqual([maria.loanId]);
    expect((await call(owner, "GET", "/api/v1/contacts")).json().contacts).toHaveLength(2);

    const stopsOf = async (cookie: string) => ((await call(cookie, "GET", "/api/v1/route/today")).json().stops as Array<{ borrowerId: string }>).map((stop) => stop.borrowerId).sort();
    expect(await stopsOf(ana)).toEqual([maria.id]);
    expect(await stopsOf(beto)).toEqual([pedro.id]);
    expect(await stopsOf(owner)).toEqual([maria.id, pedro.id, rosa.id].sort());
  });

  it("un cliente sin cobrador lo ve solo el dueño; el que registra un cobrador nace en su cartera", async () => {
    expect((await call(ana, "GET", `/api/v1/borrowers/${rosa.id}`)).statusCode).toBe(404);
    expect((await call(ana, "GET", `/api/v1/loans/${rosa.loanId}`)).statusCode).toBe(404);

    const byCollector = await call(ana, "POST", "/api/v1/borrowers", { fullName: "Nuevo de Ana", nationalId: "0801-1990-44444", privacyConsent: true });
    expect(byCollector.statusCode).toBe(201);
    expect(byCollector.json().borrower.collectorId).toBe(anaId);
    expect((await call(ana, "GET", `/api/v1/borrowers/${byCollector.json().borrower.id}`)).statusCode).toBe(200);
    expect(idsOf(await call(beto, "GET", "/api/v1/borrowers"), "borrowers")).toEqual([pedro.id]);

    const byOwner = await call(owner, "POST", "/api/v1/borrowers", { fullName: "Nuevo del dueño", nationalId: "0801-1990-55555", privacyConsent: true });
    expect(byOwner.json().borrower.collectorId).toBeNull();
  });

  it("corregir un cliente no le cambia el cobrador", async () => {
    const updated = await call(owner, "PATCH", `/api/v1/borrowers/${maria.id}`, { phone: "99887766" });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().borrower.collectorId).toBe(anaId);
  });

  it("el cobrador ya no ve el tablero del negocio (capital, ingresos y clientes de los demás)", async () => {
    expect((await call(ana, "GET", "/api/v1/dashboard")).statusCode).toBe(403);
    expect((await call(owner, "GET", "/api/v1/dashboard")).statusCode).toBe(200);
    expect((await call(accountant, "GET", "/api/v1/dashboard")).statusCode).toBe(200);
  });
});

describe("pagos reportados por los clientes", () => {
  it("la cartera filtra los avisos de pago por préstamo y no deja decidir los ajenos", async () => {
    const reportOf = (loanId: string) => ({
      id: newUuidV7(),
      organizationId: ORGANIZATION,
      loanId,
      reportedBy: anaId,
      amount: Money.fromCents(50_000),
      method: "TRANSFER" as const,
      reference: null,
      paidOn: "2026-12-01",
      note: null,
      status: "PENDING" as const,
      decidedBy: null,
      decidedOn: null,
      decisionNote: null,
      paymentId: null,
      createdOn: "2026-12-01",
    });
    const reports = [reportOf(maria.loanId), reportOf(pedro.loanId)];
    for (const report of reports) await system.harness.repositories.paymentReports.save(report);

    expect(((await call(ana, "GET", "/api/v1/payment-reports")).json().reports as Array<{ loanId: string }>).map((report) => report.loanId)).toEqual([maria.loanId]);
    expect((await call(owner, "GET", "/api/v1/payment-reports")).json().reports).toHaveLength(2);
    const foreign = reports[1]!;
    expect((await call(ana, "POST", `/api/v1/payment-reports/${foreign.id}/decision`, { decision: "REJECT", note: "No" })).statusCode).toBe(404);
    expect((await system.harness.repositories.paymentReports.findById(ORGANIZATION, foreign.id))?.status).toBe("PENDING");
  });
});

describe("asignar y reasignar", () => {
  it("el dueño asigna clientes a un cobrador, o los deja sin cobrador, y queda en la bitácora", async () => {
    const assigned = await call(owner, "POST", "/api/v1/borrowers/assign", { borrowerIds: [rosa.id], collectorId: anaId });
    expect(assigned.json()).toEqual({ assigned: 1 });
    expect(idsOf(await call(ana, "GET", "/api/v1/borrowers"), "borrowers")).toEqual([maria.id, rosa.id].sort());

    expect((await call(owner, "POST", "/api/v1/borrowers/assign", { borrowerIds: [maria.id, rosa.id], collectorId: null })).json()).toEqual({ assigned: 2 });
    expect((await call(ana, "GET", "/api/v1/borrowers")).json().borrowers).toEqual([]);
    expect((await call(ana, "GET", `/api/v1/loans/${maria.loanId}`)).statusCode).toBe(404);

    const audit = (await system.harness.repositories.audit.recordsOf(ORGANIZATION)).filter((record) => record.action === "PORTFOLIO_ASSIGNED");
    expect(audit.map((record) => record.details)).toEqual(
      expect.arrayContaining([expect.objectContaining({ count: 1, collectorId: anaId, borrowerId: rosa.id }), expect.objectContaining({ count: 2, collectorId: null })]),
    );
  });

  it("solo a un cobrador activo del mismo negocio, y solo clientes de ese negocio", async () => {
    const accountantId = await idOf("contador@ejemplo.com");
    const ownerId = await idOf("dueno@ejemplo.com");
    for (const collectorId of [accountantId, ownerId, "01900000-0000-7000-8000-0000000000ff"]) {
      expect((await call(owner, "POST", "/api/v1/borrowers/assign", { borrowerIds: [rosa.id], collectorId })).statusCode).toBe(422);
    }
    await system.users.setStatus(betoId, "DISABLED");
    expect((await call(owner, "POST", "/api/v1/borrowers/assign", { borrowerIds: [rosa.id], collectorId: betoId })).statusCode).toBe(422);

    const outsider = await system.services.createUser.execute({ organizationId: OTHER_ORGANIZATION, role: "COLLECTOR", fullName: "De otro negocio", email: "otro@ejemplo.com", password: PASSWORD });
    expect((await call(owner, "POST", "/api/v1/borrowers/assign", { borrowerIds: [rosa.id], collectorId: outsider.id })).statusCode).toBe(422);
    expect((await call(owner, "POST", "/api/v1/borrowers/assign", { borrowerIds: ["01900000-0000-7000-8000-0000000000ee"], collectorId: anaId })).statusCode).toBe(404);
    expect((await call(owner, "POST", "/api/v1/borrowers/assign", { borrowerIds: [], collectorId: anaId })).statusCode).toBe(400);
    // Nada cambió con los intentos rechazados.
    expect((await call(owner, "GET", "/api/v1/borrowers?collector=none")).json().borrowers.map((borrower: { id: string }) => borrower.id)).toEqual([rosa.id]);
  });

  it("solo el dueño asigna: ni el cobrador ni el contador", async () => {
    for (const cookie of [ana, accountant]) {
      expect((await call(cookie, "POST", "/api/v1/borrowers/assign", { borrowerIds: [rosa.id], collectorId: anaId })).statusCode).toBe(403);
      expect((await call(cookie, "POST", `/api/v1/collectors/${betoId}/reassign`, { toCollectorId: anaId })).statusCode).toBe(403);
    }
  });

  it("la cartera completa de un cobrador pasa a otro, o queda sin cobrador", async () => {
    await call(owner, "POST", "/api/v1/borrowers/assign", { borrowerIds: [rosa.id], collectorId: betoId });
    const moved = await call(owner, "POST", `/api/v1/collectors/${betoId}/reassign`, { toCollectorId: anaId });
    expect(moved.json()).toEqual({ moved: 2 });
    expect(idsOf(await call(ana, "GET", "/api/v1/borrowers"), "borrowers")).toEqual([maria.id, pedro.id, rosa.id].sort());
    expect((await call(beto, "GET", "/api/v1/borrowers")).json().borrowers).toEqual([]);

    expect((await call(owner, "POST", `/api/v1/collectors/${betoId}/reassign`, { toCollectorId: anaId })).statusCode).toBe(409);
    expect((await call(owner, "POST", `/api/v1/collectors/${anaId}/reassign`, { toCollectorId: anaId })).statusCode).toBe(422);
    expect((await call(owner, "POST", `/api/v1/collectors/${anaId}/reassign`, { toCollectorId: null })).json()).toEqual({ moved: 3 });
    expect((await call(owner, "GET", "/api/v1/borrowers?collector=none")).json().page.total).toBe(3);
    const record = (await system.harness.repositories.audit.recordsOf(ORGANIZATION)).find((entry) => entry.action === "PORTFOLIO_REASSIGNED");
    expect(record?.details).toEqual({ count: 2, toCollectorId: anaId });
  });

  it("alguien que ya no está activo puede dejar su cartera a otro; no se puede reasignar a quien no es cobrador", async () => {
    await system.users.setStatus(betoId, "DISABLED");
    expect((await call(owner, "POST", `/api/v1/collectors/${betoId}/reassign`, { toCollectorId: anaId })).json()).toEqual({ moved: 1 });
    expect((await call(owner, "POST", `/api/v1/collectors/${await idOf("contador@ejemplo.com")}/reassign`, { toCollectorId: anaId })).statusCode).toBe(404);
    expect((await call(owner, "POST", `/api/v1/collectors/${anaId}/reassign`, { toCollectorId: await idOf("contador@ejemplo.com") })).statusCode).toBe(422);
  });
});

describe("resultados por cobrador", () => {
  it("de cada cartera: clientes, préstamos, saldo, atraso y cobrado del mes; «sin cobrador» junta el resto", async () => {
    expect((await call(ana, "POST", "/api/v1/payments", { loanId: maria.loanId, amountCents: 150_000, method: "CASH", idempotencyKey: "pago-maria-resultado" })).statusCode).toBe(201);
    const response = await call(owner, "GET", "/api/v1/collectors/results");
    expect(response.statusCode, response.body).toBe(200);
    const { month, rows } = response.json().results as { month: string; rows: Array<Record<string, number | string | boolean | null>> };

    expect(month).toBe("2026-12");
    expect(rows.map((row) => row.collectorName)).toEqual(expect.arrayContaining(["Usuario ana", "Usuario beto", "Sin cobrador"]));
    expect(rows.at(-1)?.collectorId).toBeNull();
    const anaRow = rows.find((row) => row.collectorId === anaId)!;
    expect(anaRow).toMatchObject({ borrowers: 1, activeLoans: 1, overdueLoans: 1, collectedCents: 150_000, active: true });
    expect(anaRow.overdueCents).toBeGreaterThan(0);
    expect(anaRow.outstandingCents).toBeGreaterThan(0);
    expect(rows.find((row) => row.collectorId === betoId)).toMatchObject({ borrowers: 1, activeLoans: 1, collectedCents: 0 });
    expect(rows.find((row) => row.collectorId === null)).toMatchObject({ borrowers: 1, activeLoans: 1, collectedCents: 0 });
    // Las filas suman todo el negocio.
    expect(rows.reduce((sum, row) => sum + (row.activeLoans as number), 0)).toBe(3);
    expect(rows.reduce((sum, row) => sum + (row.collectedCents as number), 0)).toBe(150_000);

    expect(((await call(owner, "GET", "/api/v1/collectors/results?month=2026-11")).json().results.rows as Array<{ collectedCents: number }>).every((row) => row.collectedCents === 0)).toBe(true);
  });

  it("el contador las ve; el cobrador no; un mes mal escrito se rechaza", async () => {
    expect((await call(accountant, "GET", "/api/v1/collectors/results")).statusCode).toBe(200);
    expect((await call(ana, "GET", "/api/v1/collectors/results")).statusCode).toBe(403);
    expect((await call(owner, "GET", "/api/v1/collectors/results?month=diciembre")).statusCode).toBe(400);
  });

  it("quien ya no está activo aparece mientras tenga clientes por reasignar, y se va cuando no", async () => {
    await system.users.setStatus(betoId, "DISABLED");
    const before = (await call(owner, "GET", "/api/v1/collectors/results")).json().results.rows as Array<{ collectorId: string | null; active: boolean }>;
    expect(before.find((row) => row.collectorId === betoId)?.active).toBe(false);
    await call(owner, "POST", `/api/v1/collectors/${betoId}/reassign`, { toCollectorId: anaId });
    const after = (await call(owner, "GET", "/api/v1/collectors/results")).json().results.rows as Array<{ collectorId: string | null }>;
    expect(after.some((row) => row.collectorId === betoId)).toBe(false);
  });
});
