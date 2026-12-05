import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createMemoryServices } from "../testing/memory-services";
import { buildApp } from "./app";
import { buildOpenApi } from "./openapi";

let app: FastifyInstance;

beforeAll(async () => {
  app = await buildApp(createMemoryServices({ today: "2026-12-05" }).services, { loginRateLimitPerMinute: 1000, globalRateLimitPerMinute: 10_000 });
  await app.ready();
});

afterAll(async () => {
  await app.close();
});

type Operation = { summary: string; description: string; security: unknown[]; "x-permission"?: string; parameters: Array<{ name: string; in: string }>; requestBody?: { content: { "application/json": { schema: { properties?: Record<string, unknown> } } } } };

describe("documentación de la API (OpenAPI)", () => {
  it("documenta TODAS las rutas: ninguna falta, ninguna sobra y ninguna queda sin protección por error", () => {
    const result = buildOpenApi(app.routeInventory);

    expect(result.missing, "rutas sin documentar: agrégalas a openapi-catalog.ts").toEqual([]);
    expect(result.stale, "rutas documentadas que ya no existen").toEqual([]);
    expect(result.unprotected, "rutas sin sesión que no están declaradas públicas").toEqual([]);
  });

  it("se sirve en /api/v1/openapi.json, sin sesión, como OpenAPI 3.1 con permisos y esquemas de entrada", async () => {
    const response = await app.inject({ method: "GET", url: "/api/v1/openapi.json" });

    expect(response.statusCode).toBe(200);
    const spec = response.json() as { openapi: string; paths: Record<string, Record<string, Operation>> };
    expect(spec.openapi).toBe("3.1.0");
    expect(Object.keys(spec.paths).length).toBeGreaterThan(90);

    const loans = spec.paths["/api/v1/loans"]!;
    expect(loans.get!["x-permission"]).toBe("loans:read");
    expect(loans.get!.parameters.map((parameter) => parameter.name)).toEqual(expect.arrayContaining(["status", "limit", "offset"]));
    expect(Object.keys(loans.post!.requestBody!.content["application/json"].schema.properties ?? {})).toEqual(expect.arrayContaining(["borrowerId", "terms"]));

    const login = spec.paths["/api/v1/auth/login"]!.post!;
    expect(login.security).toEqual([]);
    expect(login.description).toContain("Pública");

    const offer = spec.paths["/api/v1/marketplace/lender/requests/{id}/offers"]!.post!;
    expect(offer["x-permission"]).toBe("marketplace:offer");
    expect(offer.parameters).toContainEqual(expect.objectContaining({ name: "id", in: "path" }));
  });

  it("el archivo docs/api/openapi.json está al día (si falla: pnpm --filter @app/api api:docs)", () => {
    const file = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "docs", "api", "openapi.json");
    const committed = JSON.parse(readFileSync(file, "utf8")) as unknown;

    expect(committed).toEqual(JSON.parse(JSON.stringify(buildOpenApi(app.routeInventory).spec)));
  });
});
