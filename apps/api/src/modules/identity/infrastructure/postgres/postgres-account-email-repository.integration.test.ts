import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPool } from "../../../../shared/infrastructure/postgres/connection";
import { runStatement, selectRows } from "../../../../shared/infrastructure/postgres/sql";
import { newUuidV7 } from "../../../../shared/infrastructure/postgres/uuid";
import { testDatabaseConfig } from "../../../../testing/postgres/test-database";
import { DuplicateUserError } from "../../application/ports";
import { PostgresAccountEmailRepository } from "./postgres-account-email-repository";
import { PostgresUserRepository } from "./postgres-identity-repositories";

let pool: Pool;
let repository: PostgresAccountEmailRepository;
let platformId: string;

const NOW = new Date("2026-12-05T15:00:00Z");
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
const hash = (seed: string) => seed.repeat(64).slice(0, 64);

beforeAll(async () => {
  pool = createPool(testDatabaseConfig());
  repository = new PostgresAccountEmailRepository(pool);
  const [platform] = await selectRows(pool, "SELECT id FROM organizations WHERE kind = 'PLATFORM'");
  platformId = String(platform!.id);
});

afterAll(async () => {
  await pool.end();
});

async function user(email: string | null, phone: string | null = null) {
  const id = newUuidV7();
  await runStatement(pool, "INSERT INTO users (id, organization_id, role, full_name, email, phone, password_hash) VALUES ($1, $2, 'APPLICANT', 'Ana Prueba', $3, $4, 'x')", [
    id,
    platformId,
    email,
    phone,
  ]);
  return id;
}

const randomPhone = () => String(30_000_000 + Math.floor(Math.random() * 60_000_000));

describe("correo de las cuentas (migración 0026)", () => {
  it("un enlace sirve una sola vez, vence, y uno nuevo deja sin efecto el anterior", async () => {
    const userId = await user(`${newUuidV7()}@prueba.test`);
    const first = hash(newUuidV7().replace(/-/g, ""));
    const second = hash(newUuidV7().replace(/-/g, ""));
    await repository.saveResetToken({ id: newUuidV7(), userId, tokenHash: first, expiresAt: later(30) }, NOW);
    await repository.saveResetToken({ id: newUuidV7(), userId, tokenHash: second, expiresAt: later(30) }, later(1));

    expect(await repository.activeResetToken(first, later(2))).toBeNull();
    expect(await repository.activeResetToken(second, later(31))).toBeNull();
    expect(await repository.consumeResetToken(second, later(2))).toBe(userId);
    expect(await repository.consumeResetToken(second, later(3))).toBeNull();
  });

  it("guarda solo el resumen del enlace y la base rechaza un enlace repetido", async () => {
    const userId = await user(`${newUuidV7()}@prueba.test`);
    const tokenHash = hash(newUuidV7().replace(/-/g, ""));
    await repository.saveResetToken({ id: newUuidV7(), userId, tokenHash, expiresAt: later(30) }, NOW);
    await expect(
      runStatement(pool, "INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, created_at) VALUES ($1, $2, $3, $4, $5)", [newUuidV7(), userId, tokenHash, later(30).toISOString(), NOW.toISOString()]),
    ).rejects.toMatchObject({ code: "23505" });
  });

  it("comprueba un correo con su código: cuenta intentos, reemplaza el pendiente y deja el correo comprobado", async () => {
    const userId = await user(null, randomPhone());
    const email = `${newUuidV7()}@prueba.test`;
    await repository.saveEmailCode({ id: newUuidV7(), userId, email: "viejo@prueba.test", codeHash: hash("a"), expiresAt: later(15) }, NOW);
    const codeId = newUuidV7();
    await repository.saveEmailCode({ id: codeId, userId, email, codeHash: hash("b"), expiresAt: later(15) }, NOW);
    await repository.registerFailedCodeAttempt(codeId);

    expect(await repository.pendingEmailCode(userId)).toMatchObject({ id: codeId, email, attempts: 1 });
    expect(await repository.settingsOf(userId)).toEqual({ email: null, verified: false, notifications: true });
    await repository.confirmEmail(codeId, userId, email, later(1));

    expect(await repository.pendingEmailCode(userId)).toBeNull();
    expect(await repository.settingsOf(userId)).toEqual({ email, verified: true, notifications: true });
    expect(await repository.mailRecipients([userId])).toEqual([{ userId, email, fullName: "Ana Prueba", role: "APPLICANT", businessName: null }]);
    await repository.setNotifications(userId, false);
    expect(await repository.mailRecipients([userId])).toEqual([]);
  });

  it("no deja comprobar un correo que ya usa otra cuenta (sin importar mayúsculas)", async () => {
    const taken = `${newUuidV7()}@prueba.test`;
    await user(taken);
    const userId = await user(null, randomPhone());
    const codeId = newUuidV7();
    await repository.saveEmailCode({ id: codeId, userId, email: taken.toUpperCase(), codeHash: hash("c"), expiresAt: later(15) }, NOW);

    await expect(repository.confirmEmail(codeId, userId, taken.toUpperCase(), later(1))).rejects.toBeInstanceOf(DuplicateUserError);
    expect(await repository.pendingEmailCode(userId)).toMatchObject({ id: codeId });
  });

  it("al eliminar una cuenta, su correo deja de estar comprobado y no recibe avisos", async () => {
    const email = `${newUuidV7()}@prueba.test`;
    const userId = await user(email);
    await repository.markEmailVerified(userId, NOW);
    expect(await repository.mailRecipients([userId])).toHaveLength(1);

    await new PostgresUserRepository(pool).anonymize(userId, `eliminada-${userId}@cuentas.invalid`);
    expect(await repository.mailRecipients([userId])).toEqual([]);
    expect(await repository.settingsOf(userId)).toMatchObject({ verified: false, notifications: false });
  });

  it("dice cómo se presenta cada negocio en sus correos: nombre comercial con la marca propia; si no, su nombre; la plataforma, nada", async () => {
    const organizationId = newUuidV7();
    await runStatement(pool, "INSERT INTO organizations (id, name, display_name) VALUES ($1, 'Inversiones Mejía', 'Juan Créditos')", [organizationId]);
    const ownerId = newUuidV7(); // (quién recibe a nombre del negocio lo decide la aplicación según el rol)
    const email = `${newUuidV7()}@prueba.test`;
    await runStatement(pool, "INSERT INTO users (id, organization_id, role, full_name, email, password_hash) VALUES ($1, $2, 'OWNER', 'Rosa Prueba', $3, 'x')", [ownerId, organizationId, email]);
    await repository.markEmailVerified(ownerId, NOW);

    expect(await repository.businessNameOf(organizationId)).toBe("Juan Créditos");
    expect(await repository.businessNameOf(platformId)).toBeNull();
    expect(await repository.businessNameOf(newUuidV7())).toBeNull();
    expect(await repository.mailRecipients([ownerId])).toEqual([{ userId: ownerId, email, fullName: "Rosa Prueba", role: "OWNER", businessName: "Juan Créditos" }]);

    await runStatement(pool, "UPDATE organizations SET disabled_modules = '{BRANDING}' WHERE id = $1", [organizationId]);
    expect(await repository.businessNameOf(organizationId)).toBe("Inversiones Mejía");
  });
});
