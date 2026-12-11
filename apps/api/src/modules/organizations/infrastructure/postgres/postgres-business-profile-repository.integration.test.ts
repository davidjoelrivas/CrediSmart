import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPool } from "../../../../shared/infrastructure/postgres/connection";
import { runStatement, selectRows } from "../../../../shared/infrastructure/postgres/sql";
import { newUuidV7 } from "../../../../shared/infrastructure/postgres/uuid";
import { seedOrganization, testDatabaseConfig } from "../../../../testing/postgres/test-database";
import { PostgresBrandingRepository } from "./postgres-branding-repository";
import { PostgresBusinessProfileRepository } from "./postgres-business-profile-repository";

let pool: Pool;
let repository: PostgresBusinessProfileRepository;
let adminId: string;

beforeAll(async () => {
  pool = createPool(testDatabaseConfig());
  repository = new PostgresBusinessProfileRepository(pool);
  const [platform] = await selectRows(pool, "SELECT id FROM organizations WHERE kind = 'PLATFORM'");
  adminId = newUuidV7();
  await runStatement(pool, "INSERT INTO users (id, organization_id, role, full_name, email, password_hash) VALUES ($1, $2, 'PLATFORM_ADMIN', 'Admin', $3, 'x')", [
    adminId,
    String(platform!.id),
    `${adminId}@prueba.test`,
  ]);
});

afterAll(async () => {
  await pool.end();
});

describe("tipo de negocio y módulos (migración 0034)", () => {
  it("un negocio existente queda como prestamista con todo encendido", async () => {
    const { organizationId } = await seedOrganization(pool);

    expect(await repository.profile(organizationId)).toMatchObject({ kind: "LENDER", businessType: "LENDER", disabledModules: [] });
  });

  it("guarda el tipo y los módulos apagados, y la base rechaza valores que no existen", async () => {
    const { organizationId } = await seedOrganization(pool);

    await repository.saveBusinessType(organizationId, "COMMERCE");
    await repository.saveDisabledModules(organizationId, ["MARKETPLACE", "API"]);

    expect(await repository.profile(organizationId)).toMatchObject({ businessType: "COMMERCE", disabledModules: ["MARKETPLACE", "API"] });
    await expect(runStatement(pool, "UPDATE organizations SET business_type = 'BANCO' WHERE id = $1", [organizationId])).rejects.toThrow();
    await expect(runStatement(pool, "UPDATE organizations SET disabled_modules = ARRAY['CORE']::text[] WHERE id = $1", [organizationId])).rejects.toThrow();
  });

  it("el nombre comercial se guarda, se quita y la base no acepta uno vacío", async () => {
    const { organizationId } = await seedOrganization(pool);
    const branding = new PostgresBrandingRepository(pool);

    await branding.saveDisplayName(organizationId, "Muebles Paz");
    expect((await branding.get(organizationId))?.displayName).toBe("Muebles Paz");
    await branding.saveDisplayName(organizationId, null);
    expect((await branding.get(organizationId))?.displayName).toBeNull();
    await expect(runStatement(pool, "UPDATE organizations SET display_name = '  ' WHERE id = $1", [organizationId])).rejects.toThrow();
  });

  it("guarda, cambia y quita el precio de un módulo; el precio no puede ser negativo", async () => {
    await repository.saveModulePrice("BRANDING", 500, adminId);
    expect((await repository.modulePrices()).BRANDING).toBe(500);
    await repository.saveModulePrice("BRANDING", 700, adminId);
    expect((await repository.modulePrices()).BRANDING).toBe(700);
    await repository.saveModulePrice("BRANDING", null, adminId);
    expect((await repository.modulePrices()).BRANDING).toBeUndefined();
    await expect(runStatement(pool, "INSERT INTO module_prices (module, monthly_price) VALUES ('CORE', -1)")).rejects.toThrow();
    await expect(runStatement(pool, "INSERT INTO module_prices (module, monthly_price) VALUES ('OTRO', 100)")).rejects.toThrow();
  });

  it("encuentra a los administradores de plataforma activos para avisarles", async () => {
    expect(await repository.platformAdminIds()).toContain(adminId);
  });
});
