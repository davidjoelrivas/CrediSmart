import { Money } from "@app/domain";
import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ScryptPasswordHasher } from "../modules/identity/infrastructure/scrypt-password-hasher";
import { createPool } from "../shared/infrastructure/postgres/connection";
import { SystemClock } from "../shared/infrastructure/system-clock";
import { runStatement, selectRows } from "../shared/infrastructure/postgres/sql";
import { newUuidV7 } from "../shared/infrastructure/postgres/uuid";
import { testCipher, testDatabaseConfig } from "../testing/postgres/test-database";
import { buildApp } from "./app";
import { composePostgresServices } from "./compose-postgres";
import { SESSION_COOKIE } from "./security";

const PASSWORD = "una-clave-larga-123";
const terms = { principalCents: 100_000, rateBp: 500, ratePeriod: "MONTHLY", paymentFrequency: "BIWEEKLY", installments: 2, startDate: "2026-01-05" };

let pool: Pool;
let app: FastifyInstance;
let organizationId: string;
let owner: string;
let ana: string;
let beto: string;
let anaId: string;
let betoId: string;
/** Seis clientes con préstamo: 0-2 de Ana, 3-4 de Beto y 5 sin cobrador. */
let borrowers: Array<{ id: string; loanId: string }> = [];

async function login(email: string): Promise<string> {
  const response = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { login: email, password: PASSWORD } });
  return `${SESSION_COOKIE}=${response.cookies.find((item) => item.name === SESSION_COOKIE)!.value}`;
}

beforeAll(async () => {
  pool = createPool(testDatabaseConfig());
  const services = composePostgresServices(pool, testCipher, { hasher: new ScryptPasswordHasher({ cost: 1024, blockSize: 8, parallelization: 1 }) });
  app = await buildApp(services, { loginRateLimitPerMinute: 1000, globalRateLimitPerMinute: 10_000 });
  organizationId = newUuidV7();
  const tag = organizationId.slice(-8);
  await runStatement(pool, "INSERT INTO organizations (id, name) VALUES ($1, $2)", [organizationId, "Cartera de prueba"]);
  const ownerUser = await services.createUser.execute({ organizationId, role: "OWNER", fullName: "Dueño", email: `dueno-${tag}@ejemplo.com`, password: PASSWORD });
  anaId = (await services.createUser.execute({ organizationId, role: "COLLECTOR", fullName: "Ana Cobradora", email: `ana-${tag}@ejemplo.com`, password: PASSWORD })).id;
  betoId = (await services.createUser.execute({ organizationId, role: "COLLECTOR", fullName: "Beto Cobrador", email: `beto-${tag}@ejemplo.com`, password: PASSWORD })).id;
  await services.recordCapitalMovement.execute({ organizationId, actorId: ownerUser.id }, { type: "CONTRIBUTION", amount: Money.fromLempiras("1000000"), method: "TRANSFER" });
  owner = await login(`dueno-${tag}@ejemplo.com`);
  ana = await login(`ana-${tag}@ejemplo.com`);
  beto = await login(`beto-${tag}@ejemplo.com`);

  borrowers = [];
  for (let index = 0; index < 6; index++) {
    const created = await app.inject({ method: "POST", url: "/api/v1/borrowers", headers: { cookie: owner }, payload: { fullName: `Persona ${index}`, nationalId: `0801-1991-${String(30_000 + index)}`, privacyConsent: true } });
    const id = created.json().borrower.id as string;
    const approved = await app.inject({ method: "POST", url: "/api/v1/loans", headers: { cookie: owner }, payload: { borrowerId: id, terms } });
    const loanId = approved.json().loan.id as string;
    await app.inject({ method: "POST", url: `/api/v1/loans/${loanId}/disburse`, headers: { cookie: owner }, payload: { method: "CASH" } });
    borrowers.push({ id, loanId });
  }
  const assign = (collectorId: string | null, from: number, to: number) =>
    app.inject({ method: "POST", url: "/api/v1/borrowers/assign", headers: { cookie: owner }, payload: { borrowerIds: borrowers.slice(from, to).map((item) => item.id), collectorId } });
  expect((await assign(anaId, 0, 3)).json()).toEqual({ assigned: 3 });
  expect((await assign(betoId, 3, 5)).json()).toEqual({ assigned: 2 });
});

afterAll(async () => {
  await app.close();
  await pool.end();
});

const get = async (cookie: string, url: string) => (await app.inject({ method: "GET", url, headers: { cookie } })).json();

describe("cartera de los cobradores en PostgreSQL (migración 0028)", () => {
  it("clientes: cada cobrador ve solo los suyos, con su total y su página, y el dueño filtra por cobrador o sin cobrador", async () => {
    const first = await get(ana, "/api/v1/borrowers?limit=2");
    expect(first.page).toEqual({ total: 3, limit: 2, offset: 0 });
    expect(first.borrowers).toHaveLength(2);
    expect((await get(ana, "/api/v1/borrowers?limit=2&offset=2")).borrowers).toHaveLength(1);
    expect((await get(beto, "/api/v1/borrowers")).page.total).toBe(2);

    expect((await get(owner, "/api/v1/borrowers")).page.total).toBe(6);
    expect((await get(owner, `/api/v1/borrowers?collector=${anaId}`)).page.total).toBe(3);
    const none = await get(owner, "/api/v1/borrowers?collector=none");
    expect(none.borrowers.map((borrower: { id: string }) => borrower.id)).toEqual([borrowers[5]!.id]);
    expect(none.borrowers[0].collectorId).toBeNull();
    // Buscar por nombre respeta la cartera.
    expect((await get(ana, "/api/v1/borrowers?q=Persona%204")).page.total).toBe(0);
    expect((await get(owner, "/api/v1/borrowers?q=Persona%204")).page.total).toBe(1);
  });

  it("préstamos: la base filtra por la cartera y los atrasados también", async () => {
    expect((await get(ana, "/api/v1/loans")).page.total).toBe(3);
    expect((await get(beto, "/api/v1/loans")).page.total).toBe(2);
    expect((await get(owner, "/api/v1/loans")).page.total).toBe(6);
    expect((await get(ana, "/api/v1/loans?limit=2")).loans).toHaveLength(2);
    const overdue = await get(ana, "/api/v1/loans?overdue=true");
    expect(overdue.loans.map((loan: { id: string }) => loan.id).sort()).toEqual(borrowers.slice(0, 3).map((item) => item.loanId).sort());
    expect((await app.inject({ method: "GET", url: `/api/v1/loans/${borrowers[4]!.loanId}`, headers: { cookie: ana } })).statusCode).toBe(404);
    expect((await app.inject({ method: "GET", url: `/api/v1/loans/${borrowers[4]!.loanId}`, headers: { cookie: beto } })).statusCode).toBe(200);
  });

  it("corregir un cliente no cambia su cobrador y un cliente nuevo de un cobrador nace en su cartera", async () => {
    expect((await app.inject({ method: "PATCH", url: `/api/v1/borrowers/${borrowers[0]!.id}`, headers: { cookie: owner }, payload: { phone: "99887766" } })).json().borrower.collectorId).toBe(anaId);
    const created = await app.inject({ method: "POST", url: "/api/v1/borrowers", headers: { cookie: beto }, payload: { fullName: "Nuevo de Beto", nationalId: "0801-1991-39999", privacyConsent: true } });
    expect(created.json().borrower.collectorId).toBe(betoId);
    expect((await get(beto, "/api/v1/borrowers")).page.total).toBe(3);
  });

  it("los resultados suman cada cartera, con lo cobrado del mes, y reasignar mueve todo de una vez", async () => {
    // «Hoy» según el sistema (hora de Honduras): con la fecha en UTC, de 6 pm a medianoche sería mañana y el pago se rechazaría por futuro.
    const today = new SystemClock().today();
    expect((await app.inject({ method: "POST", url: "/api/v1/payments", headers: { cookie: ana }, payload: { loanId: borrowers[0]!.loanId, amountCents: 40_000, method: "CASH", idempotencyKey: `pago-${organizationId}`, receivedOn: today } })).statusCode).toBe(201);

    const { rows } = (await get(owner, "/api/v1/collectors/results")).results as { rows: Array<{ collectorId: string | null; borrowers: number; activeLoans: number; collectedCents: number; overdueLoans: number }> };
    const rowOf = (id: string | null) => rows.find((row) => row.collectorId === id)!;
    expect(rowOf(anaId)).toMatchObject({ borrowers: 3, activeLoans: 3, collectedCents: 40_000, overdueLoans: 3 });
    expect(rowOf(betoId)).toMatchObject({ borrowers: 3, activeLoans: 2, collectedCents: 0 });
    expect(rowOf(null)).toMatchObject({ borrowers: 1, activeLoans: 1 });

    const moved = await app.inject({ method: "POST", url: `/api/v1/collectors/${anaId}/reassign`, headers: { cookie: owner }, payload: { toCollectorId: betoId } });
    expect(moved.json()).toEqual({ moved: 3 });
    expect((await get(beto, "/api/v1/borrowers")).page.total).toBe(6);
    expect((await get(ana, "/api/v1/borrowers")).page.total).toBe(0);
    const [{ total }] = (await selectRows(pool, "SELECT count(*)::int AS total FROM borrowers WHERE organization_id = $1 AND collector_id = $2", [organizationId, betoId])) as [{ total: number }];
    expect(total).toBe(6);
    // La bitácora anota la reasignación.
    const audit = await selectRows(pool, "SELECT action FROM audit_log WHERE organization_id = $1 AND action IN ('PORTFOLIO_ASSIGNED', 'PORTFOLIO_REASSIGNED') ORDER BY created_at", [organizationId]);
    expect(audit.map((row) => row.action)).toEqual(["PORTFOLIO_ASSIGNED", "PORTFOLIO_ASSIGNED", "PORTFOLIO_REASSIGNED"]);
  });

  it("la base no deja un cobrador que no existe", async () => {
    await expect(runStatement(pool, "UPDATE borrowers SET collector_id = $2 WHERE id = $1", [borrowers[5]!.id, newUuidV7()])).rejects.toThrow(/foreign key|violates/i);
  });
});
