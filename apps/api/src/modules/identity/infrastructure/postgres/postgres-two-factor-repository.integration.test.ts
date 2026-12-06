import { randomBytes } from "node:crypto";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FieldCipher } from "../../../../shared/infrastructure/crypto/field-cipher";
import { createPool } from "../../../../shared/infrastructure/postgres/connection";
import { runStatement, selectRows } from "../../../../shared/infrastructure/postgres/sql";
import { newUuidV7 } from "../../../../shared/infrastructure/postgres/uuid";
import { testDatabaseConfig } from "../../../../testing/postgres/test-database";
import { PostgresTwoFactorRepository } from "./postgres-two-factor-repository";

let pool: Pool;
let repository: PostgresTwoFactorRepository;
let platformId: string;

const NOW = new Date("2026-12-06T15:00:00Z");
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
const hash = (seed: string) => seed.repeat(64).slice(0, 64);
const codes = (...seeds: string[]) => seeds.map((seed) => ({ id: newUuidV7(), codeHash: hash(seed) }));

beforeAll(async () => {
  pool = createPool(testDatabaseConfig());
  repository = new PostgresTwoFactorRepository(pool, new FieldCipher(randomBytes(32), randomBytes(32)));
  const [platform] = await selectRows(pool, "SELECT id FROM organizations WHERE kind = 'PLATFORM'");
  platformId = String(platform!.id);
});

afterAll(async () => {
  await pool.end();
});

async function user() {
  const id = newUuidV7();
  await runStatement(pool, "INSERT INTO users (id, organization_id, role, full_name, email, password_hash) VALUES ($1, $2, 'APPLICANT', 'Ana Prueba', $3, 'x')", [id, platformId, `${id}@prueba.test`]);
  return id;
}

describe("verificación en dos pasos (migración 0027)", () => {
  it("el secreto se guarda cifrado, no se confirma solo y se puede volver a pedir mientras no esté confirmado", async () => {
    const userId = await user();
    await repository.saveUnconfirmed(userId, "SECRETOUNO", NOW);
    expect(await repository.find(userId)).toEqual({ userId, secret: "SECRETOUNO", confirmed: false, lastStep: null });
    expect(await repository.isEnabled(userId)).toBe(false);

    const [raw] = await selectRows(pool, "SELECT secret_encrypted FROM two_factor_secrets WHERE user_id = $1", [userId]);
    expect((raw!.secret_encrypted as Buffer).toString("utf8")).not.toContain("SECRETOUNO");

    await repository.saveUnconfirmed(userId, "SECRETODOS", later(1));
    expect((await repository.find(userId))?.secret).toBe("SECRETODOS");
  });

  it("al activarla queda confirmada con sus códigos de respaldo, y un secreto confirmado no se reemplaza", async () => {
    const userId = await user();
    await repository.saveUnconfirmed(userId, "SECRETOUNO", NOW);
    await repository.activate(userId, codes("a", "b", "c"), later(1));
    expect(await repository.isEnabled(userId)).toBe(true);
    expect(await repository.backupCodesLeft(userId)).toBe(3);

    await repository.saveUnconfirmed(userId, "OTROSECRETO", later(2));
    expect((await repository.find(userId))?.secret).toBe("SECRETOUNO");
    await expect(repository.activate(userId, codes("d"), later(3))).rejects.toThrow();
    expect((await repository.enabledAmong([userId, newUuidV7()])).has(userId)).toBe(true);
    expect((await repository.enabledAmong([])).size).toBe(0);
  });

  it("un periodo de 30 segundos se acepta una sola vez (también si dos solicitudes llegan a la vez)", async () => {
    const userId = await user();
    await repository.saveUnconfirmed(userId, "SECRETOUNO", NOW);
    await repository.activate(userId, codes("a"), NOW);

    expect(await repository.acceptStep(userId, 100)).toBe(true);
    expect(await repository.acceptStep(userId, 100)).toBe(false);
    expect(await repository.acceptStep(userId, 99)).toBe(false);
    expect(await repository.acceptStep(userId, 101)).toBe(true);
    expect((await repository.find(userId))?.lastStep).toBe(101);

    const results = await Promise.all([200, 200, 200, 200].map((step) => repository.acceptStep(userId, step)));
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it("cada código de respaldo sirve una vez; renovarlos deja sin efecto los anteriores", async () => {
    const userId = await user();
    await repository.saveUnconfirmed(userId, "SECRETOUNO", NOW);
    await repository.activate(userId, codes("a", "b"), NOW);

    expect(await repository.useBackupCode(userId, hash("a"), later(1))).toBe(true);
    expect(await repository.useBackupCode(userId, hash("a"), later(2))).toBe(false);
    expect(await repository.useBackupCode(userId, hash("z"), later(2))).toBe(false);
    expect(await repository.backupCodesLeft(userId)).toBe(1);

    await repository.replaceBackupCodes(userId, codes("c", "d", "e"), later(3));
    expect(await repository.backupCodesLeft(userId)).toBe(3);
    expect(await repository.useBackupCode(userId, hash("b"), later(4))).toBe(false);
    expect(await repository.useBackupCode(userId, hash("c"), later(4))).toBe(true);
  });

  it("el código de respaldo de una cuenta no sirve en otra", async () => {
    const first = await user();
    const second = await user();
    for (const userId of [first, second]) {
      await repository.saveUnconfirmed(userId, "SECRETOUNO", NOW);
    }
    await repository.activate(first, codes("a"), NOW);
    await repository.activate(second, codes("q"), NOW);
    expect(await repository.useBackupCode(second, hash("a"), later(1))).toBe(false);
  });

  it("un reto sirve una sola vez, vence a la hora indicada y cuenta sus intentos", async () => {
    const userId = await user();
    const id = newUuidV7();
    await repository.saveChallenge({ id, userId, tokenHash: hash("r"), expiresAt: later(5) }, NOW);

    expect(await repository.findChallenge(hash("r"), later(1))).toEqual({ id, userId, attempts: 0 });
    expect(await repository.registerChallengeFailure(id)).toBe(1);
    expect(await repository.registerChallengeFailure(id)).toBe(2);
    expect((await repository.findChallenge(hash("r"), later(1)))?.attempts).toBe(2);
    expect(await repository.findChallenge(hash("otro"), later(1))).toBeNull();
    expect(await repository.findChallenge(hash("r"), later(6))).toBeNull();

    const results = await Promise.all([1, 2, 3].map(() => repository.consumeChallenge(id, later(2))));
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await repository.findChallenge(hash("r"), later(2))).toBeNull();
  });

  it("crear un reto nuevo limpia los vencidos y usados de la misma persona", async () => {
    const userId = await user();
    await repository.saveChallenge({ id: newUuidV7(), userId, tokenHash: hash("1"), expiresAt: later(5) }, NOW);
    await repository.saveChallenge({ id: newUuidV7(), userId, tokenHash: hash("2"), expiresAt: later(20) }, later(10));
    const rows = await selectRows(pool, "SELECT token_hash FROM login_challenges WHERE user_id = $1", [userId]);
    expect(rows.map((row) => String(row.token_hash).trim())).toEqual([hash("2")]);
  });

  it("quitarla borra el secreto, los códigos y los retos; dice si estaba activa", async () => {
    const userId = await user();
    expect(await repository.remove(userId)).toBe(false);

    await repository.saveUnconfirmed(userId, "SECRETOUNO", NOW);
    expect(await repository.remove(userId)).toBe(false);

    await repository.saveUnconfirmed(userId, "SECRETOUNO", NOW);
    await repository.activate(userId, codes("a"), NOW);
    await repository.saveChallenge({ id: newUuidV7(), userId, tokenHash: hash("t"), expiresAt: later(5) }, NOW);
    expect(await repository.remove(userId)).toBe(true);

    expect(await repository.find(userId)).toBeNull();
    expect(await repository.backupCodesLeft(userId)).toBe(0);
    expect(await repository.findChallenge(hash("t"), later(1))).toBeNull();
  });
});
