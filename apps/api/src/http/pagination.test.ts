import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMemoryServices } from "../testing/memory-services";
import { buildApp } from "./app";
import { SESSION_COOKIE } from "./security";

/** Un negocio aparte del de ejemplo, para contar solo lo que crea esta prueba. */
const ORGANIZATION = "01900000-0000-7000-8000-0000000000f1";
const PASSWORD = "una-clave-larga-123";
const terms = { principalCents: 100_000, rateBp: 500, ratePeriod: "MONTHLY", paymentFrequency: "BIWEEKLY", installments: 2, startDate: "2026-12-01" };

let system: ReturnType<typeof createMemoryServices>;
let app: FastifyInstance;
let owner: string;

const get = (url: string): Promise<LightMyRequestResponse> => app.inject({ method: "GET", url, headers: { cookie: owner } });
const post = (url: string, payload: object): Promise<LightMyRequestResponse> => app.inject({ method: "POST", url, payload, headers: { cookie: owner } });

beforeEach(async () => {
  system = createMemoryServices({ today: "2026-12-01" });
  app = await buildApp(system.services, { loginRateLimitPerMinute: 1000, globalRateLimitPerMinute: 10_000 });
  await system.services.createUser.execute({ organizationId: ORGANIZATION, role: "OWNER", fullName: "Dueño", email: "dueno@ejemplo.com", password: PASSWORD });
  const login = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { login: "dueno@ejemplo.com", password: PASSWORD } });
  owner = `${SESSION_COOKIE}=${login.cookies.find((cookie) => cookie.name === SESSION_COOKIE)!.value}`;
});

afterEach(async () => {
  await app.close();
});

async function newBorrowers(count: number): Promise<string[]> {
  const ids: string[] = [];
  for (let index = 0; index < count; index++) {
    const response = await post("/api/v1/borrowers", { fullName: `Cliente ${String(index).padStart(2, "0")}`, nationalId: `0801-1990-${String(10_000 + index)}`, privacyConsent: true });
    expect(response.statusCode, response.body).toBe(201);
    ids.push(response.json().borrower.id);
  }
  return ids;
}

describe("listas paginadas", () => {
  it("préstamos: 25 por omisión, con el total, los más nuevos primero; se piden las páginas siguientes con offset", async () => {
    const borrowers = await newBorrowers(30);
    for (const borrowerId of borrowers) {
      expect((await post("/api/v1/loans", { borrowerId, terms })).statusCode).toBe(201);
    }

    const first = (await get("/api/v1/loans")).json();
    const last = (await get("/api/v1/loans?offset=25")).json();
    const small = (await get("/api/v1/loans?limit=10&offset=10")).json();

    expect(first.loans).toHaveLength(25);
    expect(first.page).toEqual({ total: 30, limit: 25, offset: 0 });
    expect(first.loans[0].code > first.loans[24].code).toBe(true);
    expect(last.loans).toHaveLength(5);
    expect(last.page).toEqual({ total: 30, limit: 25, offset: 25 });
    expect(small.loans.map((loan: { code: string }) => loan.code)).toEqual(first.loans.slice(10, 20).map((loan: { code: string }) => loan.code));
    // Con filtro, el total es el del filtro.
    expect((await get(`/api/v1/loans?borrowerId=${borrowers[0]}`)).json().page.total).toBe(1);
    expect((await get("/api/v1/loans?status=ACTIVE")).json().page.total).toBe(0);
  });

  it("no acepta páginas fuera de rango", async () => {
    expect((await get("/api/v1/loans?limit=0")).statusCode).toBe(400);
    expect((await get("/api/v1/loans?limit=101")).statusCode).toBe(400);
    expect((await get("/api/v1/loans?offset=-1")).statusCode).toBe(400);
  });

  it("clientes: 25 por omisión con el total, y la búsqueda cuenta solo lo que coincide", async () => {
    await newBorrowers(28);

    const first = (await get("/api/v1/borrowers")).json();
    const search = (await get("/api/v1/borrowers?q=Cliente%201")).json();

    expect(first.borrowers).toHaveLength(25);
    expect(first.page).toEqual({ total: 28, limit: 25, offset: 0 });
    expect(search.page.total).toBe(search.borrowers.length);
    expect((await get("/api/v1/borrowers?limit=200")).json().borrowers).toHaveLength(28);
  });

  it("bitácora: la página trae lo más reciente primero y el total; la integridad se sigue verificando completa", async () => {
    await newBorrowers(30);

    const first = (await get("/api/v1/audit?limit=10")).json();
    const second = (await get("/api/v1/audit?limit=10&offset=10")).json();

    expect(first.records).toHaveLength(10);
    expect(first.page.total).toBeGreaterThanOrEqual(30);
    expect(first.chainValid).toBe(true);
    expect(first.records[0]).not.toEqual(second.records[0]);
  });

  it("las demás listas también responden por páginas", async () => {
    for (const url of ["/api/v1/loan-requests", "/api/v1/prescreening", "/api/v1/payment-reports"]) {
      const response = await get(`${url}?limit=5`);
      expect(response.statusCode, url).toBe(200);
      expect(response.json().page, url).toMatchObject({ limit: 5, offset: 0 });
    }
  });
});
