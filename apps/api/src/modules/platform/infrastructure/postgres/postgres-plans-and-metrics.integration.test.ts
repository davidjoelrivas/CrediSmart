import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPool } from "../../../../shared/infrastructure/postgres/connection";
import { runStatement, selectRows } from "../../../../shared/infrastructure/postgres/sql";
import { newUuidV7 } from "../../../../shared/infrastructure/postgres/uuid";
import { seedOrganization, testDatabaseConfig } from "../../../../testing/postgres/test-database";
import { PostgresMarketplaceRepository } from "../../../marketplace/infrastructure/postgres/postgres-marketplace-repository";
import { PostgresPlatformRepository } from "./postgres-platform-repository";

let pool: Pool;
let platform: PostgresPlatformRepository;
let market: PostgresMarketplaceRepository;

beforeAll(() => {
  pool = createPool(testDatabaseConfig());
  platform = new PostgresPlatformRepository(pool);
  market = new PostgresMarketplaceRepository(pool);
});

afterAll(async () => {
  await pool.end();
});

async function applicant(name: string): Promise<string> {
  const [row] = await selectRows(pool, "SELECT id FROM organizations WHERE kind = 'PLATFORM'");
  const id = newUuidV7();
  await runStatement(pool, "INSERT INTO users (id, organization_id, role, full_name, email, password_hash) VALUES ($1, $2, 'APPLICANT', $3, $4, 'x')", [id, String(row!.id), name, `${id}@prueba.test`]);
  return id;
}

function request(applicantUserId: string, department: string) {
  const now = new Date();
  return {
    id: newUuidV7(),
    applicantUserId,
    kind: "MONEY" as const,
    itemDescription: null,
    profile: null,
    amountCents: 1_500_000,
    installments: 6,
    paymentFrequency: "BIWEEKLY" as const,
    purpose: "Prueba",
    department,
    municipality: null,
    status: "OPEN" as const,
    consentAt: now,
    consentVersion: "2026-12-borrador",
    createdAt: now,
    expiresAt: new Date(now.getTime() + 7 * 86_400_000),
    acceptedOfferId: null,
    acceptedOn: null,
    handoffLoanRequestId: null,
  };
}

describe("plan de un prestamista (migración 0024)", () => {
  it("empieza vacío (piloto), se cambia y se puede volver a dejar vacío", async () => {
    const { organizationId } = await seedOrganization(pool);

    expect(await platform.planOf(organizationId)).toBeNull();
    await platform.setPlan(organizationId, "BASICO");
    expect(await platform.planOf(organizationId)).toBe("BASICO");
    await platform.setPlan(organizationId, null);
    expect(await platform.planOf(organizationId)).toBeNull();
  });

  it("la base solo acepta planes conocidos", async () => {
    const { organizationId } = await seedOrganization(pool);

    await expect(runStatement(pool, "UPDATE organizations SET plan = 'GRATIS' WHERE id = $1", [organizationId])).rejects.toThrow();
  });

  it("la lista de prestamistas trae el plan y cuenta como abiertos los préstamos por firmar y los activos", async () => {
    const { organizationId } = await seedOrganization(pool);
    await platform.setPlan(organizationId, "PROFESIONAL");

    const found = (await platform.listOrganizations()).find((organization) => organization.id === organizationId);

    expect(found).toMatchObject({ plan: "PROFESIONAL", activeLoans: 0 });
  });
});

describe("métricas y moderación del mercado", () => {
  it("las métricas suman la solicitud nueva y muestran su departamento con demanda y sin prestamistas", async () => {
    const department = `Zona ${newUuidV7().slice(-8)}`;
    const now = new Date();
    const before = await market.metrics(now, new Date(now.getTime() - 30 * 86_400_000));
    await market.saveRequest(request(await applicant("Persona Métricas"), department));

    const after = await market.metrics(new Date(), new Date(now.getTime() - 30 * 86_400_000));

    expect(after.requests.total).toBe(before.requests.total + 1);
    expect(after.requests.open).toBe(before.requests.open + 1);
    expect(after.requests.last30Days).toBe(before.requests.last30Days + 1);
    expect(after.departments).toContainEqual({ department, openRequests: 1, verifiedLenders: 0 });
    expect(after.lenders.byPlan.reduce((sum, entry) => sum + entry.count, 0)).toBeGreaterThan(0);
  });

  it("la moderación lista las solicitudes con el nombre de quien la publicó y filtra por estado", async () => {
    const created = request(await applicant("Persona Moderada"), "Valle");
    await market.saveRequest(created);

    const open = await market.requestsForModeration("OPEN", 500);
    const cancelled = await market.requestsForModeration("CANCELLED", 500);

    expect(open.find((item) => item.id === created.id)).toMatchObject({ applicantName: "Persona Moderada", offersCount: 0, status: "OPEN" });
    expect(cancelled.some((item) => item.id === created.id)).toBe(false);
    expect(await market.requestsForModeration(undefined, 1)).toHaveLength(1);
  });
});
