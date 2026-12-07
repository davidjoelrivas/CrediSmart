import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PostgresApiKeyRepository } from "../modules/integrations/infrastructure/postgres/postgres-api-key-repository";
import { generateApiKey, hashApiKey, prefixOf, type ApiKey } from "../modules/integrations/domain/api-key";
import { createPool } from "../shared/infrastructure/postgres/connection";
import { runStatement, selectRows } from "../shared/infrastructure/postgres/sql";
import { newUuidV7 } from "../shared/infrastructure/postgres/uuid";
import { testDatabaseConfig } from "../testing/postgres/test-database";

let pool: Pool;
let organizationId: string;
let otherOrganizationId: string;
let userId: string;

const keyFor = (secret: string, extra: Partial<ApiKey> = {}): ApiKey => ({
  id: newUuidV7(),
  organizationId,
  name: "Contabilidad",
  prefix: prefixOf(secret),
  hash: hashApiKey(secret),
  createdBy: userId,
  createdAt: new Date("2026-12-06T15:00:00Z"),
  lastUsedAt: null,
  revokedAt: null,
  revokedBy: null,
  ...extra,
});

beforeAll(async () => {
  pool = createPool(testDatabaseConfig());
  organizationId = newUuidV7();
  otherOrganizationId = newUuidV7();
  userId = newUuidV7();
  await runStatement(pool, "INSERT INTO organizations (id, name) VALUES ($1, $2), ($3, $4)", [organizationId, "Prestamista de prueba", otherOrganizationId, "Otro prestamista"]);
  await runStatement(pool, "INSERT INTO users (id, organization_id, role, full_name, email, password_hash) VALUES ($1, $2, 'OWNER', 'Dueña', $3, 'x')", [userId, organizationId, `d-${userId}@prueba.test`]);
});

afterAll(async () => {
  await pool.end();
});

describe("claves de API (migración 0032)", () => {
  it("guarda solo el resumen de la clave y la encuentra por él; la clave misma no está en ninguna columna", async () => {
    const repository = new PostgresApiKeyRepository(pool);
    const secret = generateApiKey();
    const key = keyFor(secret);
    await repository.add(key);
    expect(await repository.findByHash(hashApiKey(secret))).toMatchObject({ id: key.id, name: "Contabilidad", prefix: key.prefix, revokedAt: null, lastUsedAt: null });
    expect(await repository.findByHash(hashApiKey(generateApiKey()))).toBeNull();
    const [row] = await selectRows(pool, "SELECT * FROM api_keys WHERE id = $1", [key.id]);
    expect(JSON.stringify(row)).not.toContain(secret);
  });

  it("cuenta las activas, revoca una sola vez y no toca las de otro negocio", async () => {
    const repository = new PostgresApiKeyRepository(pool);
    const before = await repository.countActive(organizationId);
    const key = keyFor(generateApiKey());
    await repository.add(key);
    expect(await repository.countActive(organizationId)).toBe(before + 1);
    expect(await repository.revoke(otherOrganizationId, key.id, userId, new Date())).toBe(false);
    expect(await repository.revoke(organizationId, key.id, userId, new Date("2026-12-07T10:00:00Z"))).toBe(true);
    expect(await repository.revoke(organizationId, key.id, userId, new Date())).toBe(false);
    expect(await repository.countActive(organizationId)).toBe(before);
    expect((await repository.findById(organizationId, key.id))?.revokedBy).toBe(userId);
    expect(await repository.findById(otherOrganizationId, key.id)).toBeNull();
    expect((await repository.list(otherOrganizationId))).toEqual([]);
  });

  it("anota el último uso, pero no escribe otra vez si pasaron menos de 5 minutos", async () => {
    const repository = new PostgresApiKeyRepository(pool);
    const key = keyFor(generateApiKey());
    await repository.add(key);
    await repository.touch(key.id, new Date("2026-12-07T10:00:00Z"));
    await repository.touch(key.id, new Date("2026-12-07T10:02:00Z"));
    expect((await repository.findById(organizationId, key.id))?.lastUsedAt?.toISOString()).toBe("2026-12-07T10:00:00.000Z");
    await repository.touch(key.id, new Date("2026-12-07T10:06:00Z"));
    expect((await repository.findById(organizationId, key.id))?.lastUsedAt?.toISOString()).toBe("2026-12-07T10:06:00.000Z");
  });

  it("la base impide dos claves iguales, un resumen que no sea SHA-256 y una revocación a medias", async () => {
    const repository = new PostgresApiKeyRepository(pool);
    const secret = generateApiKey();
    await repository.add(keyFor(secret));
    await expect(repository.add(keyFor(secret))).rejects.toThrow();
    await expect(repository.add(keyFor(generateApiKey(), { hash: "no-es-un-resumen" }))).rejects.toThrow();
    await expect(runStatement(pool, "UPDATE api_keys SET revoked_at = now() WHERE id = (SELECT id FROM api_keys LIMIT 1)")).rejects.toThrow();
  });
});
