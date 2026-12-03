import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPool } from "../../../../shared/infrastructure/postgres/connection";
import { newUuidV7 } from "../../../../shared/infrastructure/postgres/uuid";
import { seedOrganization, testDatabaseConfig } from "../../../../testing/postgres/test-database";
import { DuplicateUserError } from "../../application/ports";
import type { UserRecord } from "../../domain/user";
import { PostgresUserRepository } from "./postgres-identity-repositories";

let pool: Pool;
let users: PostgresUserRepository;

beforeAll(() => {
  pool = createPool(testDatabaseConfig());
  users = new PostgresUserRepository(pool);
});

afterAll(async () => {
  await pool.end();
});

const uniquePhone = () => `9${String(Math.floor(Math.random() * 1e7)).padStart(7, "0")}`;

function staff(organizationId: string, phone: string | null, email: string | null = null): UserRecord {
  return {
    id: newUuidV7(),
    organizationId,
    role: "COLLECTOR",
    fullName: "Persona de prueba",
    email,
    phone,
    borrowerId: null,
    status: "ACTIVE",
    passwordHash: "hash-de-prueba",
    failedLogins: 0,
    lockedUntil: null,
  };
}

describe("teléfono único por negocio (migración 0021)", () => {
  it("dos prestamistas pueden tener una cuenta con el mismo teléfono", async () => {
    const [first, second] = [await seedOrganization(pool), await seedOrganization(pool)];
    const phone = uniquePhone();

    await users.create(staff(first.organizationId, phone));
    await expect(users.create(staff(second.organizationId, phone))).resolves.toBeUndefined();
  });

  it("dentro de un mismo prestamista el teléfono no se repite", async () => {
    const { organizationId } = await seedOrganization(pool);
    const phone = uniquePhone();
    await users.create(staff(organizationId, phone));

    await expect(users.create(staff(organizationId, phone))).rejects.toBeInstanceOf(DuplicateUserError);
  });

  it("el correo sigue siendo único en toda la base, aunque sea de otro prestamista", async () => {
    const [first, second] = [await seedOrganization(pool), await seedOrganization(pool)];
    const email = `compartido-${newUuidV7().slice(-8)}@prueba.test`;
    await users.create(staff(first.organizationId, null, email));

    await expect(users.create(staff(second.organizationId, null, email))).rejects.toBeInstanceOf(DuplicateUserError);
  });

  it("buscar por teléfono con el negocio devuelve esa cuenta; sin negocio, un teléfono repetido es ambiguo", async () => {
    const [first, second] = [await seedOrganization(pool), await seedOrganization(pool)];
    const phone = uniquePhone();
    const one = staff(first.organizationId, phone);
    const two = staff(second.organizationId, phone);
    await users.create(one);
    await users.create(two);

    expect((await users.findByLogin({ phone }, first.organizationId))!.id).toBe(one.id);
    expect((await users.findByLogin({ phone }, second.organizationId))!.id).toBe(two.id);
    expect(await users.findByLogin({ phone })).toBeNull();
  });

  it("un teléfono que existe en un solo negocio se encuentra sin indicar el negocio", async () => {
    const { organizationId } = await seedOrganization(pool);
    const phone = uniquePhone();
    const only = staff(organizationId, phone);
    await users.create(only);

    expect((await users.findByLogin({ phone }))!.id).toBe(only.id);
    expect(await users.findByLogin({ phone }, (await seedOrganization(pool)).organizationId)).toBeNull();
  });
});
