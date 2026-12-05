import { Money } from "@app/domain";
import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ScryptPasswordHasher } from "../modules/identity/infrastructure/scrypt-password-hasher";
import { createPool } from "../shared/infrastructure/postgres/connection";
import { runStatement } from "../shared/infrastructure/postgres/sql";
import { newUuidV7 } from "../shared/infrastructure/postgres/uuid";
import { testCipher, testDatabaseConfig } from "../testing/postgres/test-database";
import { buildApp } from "./app";
import { composePostgresServices } from "./compose-postgres";
import { SESSION_COOKIE } from "./security";

const PASSWORD = "una-clave-larga-123";
const terms = { principalCents: 100_000, rateBp: 500, ratePeriod: "MONTHLY", paymentFrequency: "BIWEEKLY", installments: 2, startDate: "2026-01-05" };

let pool: Pool;
let app: FastifyInstance;
let cookie: string;
let borrowerIds: string[] = [];

beforeAll(async () => {
  pool = createPool(testDatabaseConfig());
  const services = composePostgresServices(pool, testCipher, { hasher: new ScryptPasswordHasher({ cost: 1024, blockSize: 8, parallelization: 1 }) });
  app = await buildApp(services, { loginRateLimitPerMinute: 1000, globalRateLimitPerMinute: 10_000 });
  const organizationId = newUuidV7();
  const email = `paginas-${organizationId.slice(-8)}@ejemplo.com`;
  await runStatement(pool, "INSERT INTO organizations (id, name) VALUES ($1, $2)", [organizationId, "Paginación de prueba"]);
  const owner = await services.createUser.execute({ organizationId, role: "OWNER", fullName: "Dueño", email, password: PASSWORD });
  await services.recordCapitalMovement.execute({ organizationId, actorId: owner.id }, { type: "CONTRIBUTION", amount: Money.fromLempiras("1000000"), method: "TRANSFER" });
  const login = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { login: email, password: PASSWORD } });
  cookie = `${SESSION_COOKIE}=${login.cookies.find((item) => item.name === SESSION_COOKIE)!.value}`;
  borrowerIds = [];
  for (let index = 0; index < 12; index++) {
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/borrowers",
      headers: { cookie },
      payload: { fullName: `Persona ${String(index).padStart(2, "0")}`, nationalId: `0801-1990-${String(20_000 + index)}`, privacyConsent: true },
    });
    borrowerIds.push(response.json().borrower.id);
  }
  for (const borrowerId of borrowerIds) {
    await app.inject({ method: "POST", url: "/api/v1/loans", headers: { cookie }, payload: { borrowerId, terms } });
  }
});

afterAll(async () => {
  await app.close();
  await pool.end();
});

const get = async (url: string) => (await app.inject({ method: "GET", url, headers: { cookie } })).json();

describe("paginación en PostgreSQL", () => {
  it("préstamos: la base devuelve solo la página pedida, los más nuevos primero, con el total y sus cuotas", async () => {
    const first = await get("/api/v1/loans?limit=5");
    const third = await get("/api/v1/loans?limit=5&offset=10");

    expect(first.page).toEqual({ total: 12, limit: 5, offset: 0 });
    expect(first.loans).toHaveLength(5);
    expect(third.loans).toHaveLength(2);
    const codes = [...first.loans, ...third.loans].map((loan: { code: string }) => loan.code);
    expect([...codes].sort().reverse()).toEqual(codes);
    // Cada préstamo de la página trae sus cuotas (el saldo se calcula con ellas).
    expect(first.loans[0]).toMatchObject({ principalCents: 100_000, installments: 2 });
    expect(first.loans[0].outstandingCents).toBeGreaterThan(100_000);
    expect((await get(`/api/v1/loans?borrowerId=${borrowerIds[3]}`)).page.total).toBe(1);
    expect((await get("/api/v1/loans?status=PENDING_SIGNATURE&limit=1")).page.total).toBe(12);
  });

  it("clientes: la búsqueda y el total salen de la base", async () => {
    const page = await get("/api/v1/borrowers?limit=5&offset=5");
    const search = await get("/api/v1/borrowers?q=Persona%2001");

    expect(page.page.total).toBe(12);
    expect(page.borrowers).toHaveLength(5);
    expect(search.page.total).toBe(1);
  });

  it("bitácora: páginas de lo más reciente a lo más antiguo, sin repetir registros", async () => {
    const first = await get("/api/v1/audit?limit=10");
    const second = await get("/api/v1/audit?limit=10&offset=10");

    expect(first.page.total).toBeGreaterThanOrEqual(24);
    expect(first.records).toHaveLength(10);
    expect(second.records).toHaveLength(10);
    expect(first.chainValid).toBe(true);
    const keys = (records: Array<{ action: string; entityId: string }>) => records.map((record) => `${record.action}:${record.entityId}`);
    expect(keys(first.records).filter((key) => keys(second.records).includes(key))).toEqual([]);
  });
});
