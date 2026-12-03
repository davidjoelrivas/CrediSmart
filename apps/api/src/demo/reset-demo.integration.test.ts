import { randomBytes } from "node:crypto";
import pg from "pg";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CreateUser } from "../modules/identity/application/create-user";
import { PostgresUserRepository } from "../modules/identity/infrastructure/postgres/postgres-identity-repositories";
import { ScryptPasswordHasher } from "../modules/identity/infrastructure/scrypt-password-hasher";
import { FieldCipher } from "../shared/infrastructure/crypto/field-cipher";
import { FixedClock } from "../shared/infrastructure/memory/in-memory-database";
import { clientOptions, createPool } from "../shared/infrastructure/postgres/connection";
import { runMigrations } from "../shared/infrastructure/postgres/migrator";
import { selectRows } from "../shared/infrastructure/postgres/sql";
import { UuidV7Generator } from "../shared/infrastructure/postgres/uuid";
import { adminConfig, migrationsDirectory, seedOrganization } from "../testing/postgres/test-database";
import { DemoResetRefused, resetDemo } from "./reset-demo";
import { DEMO_ORGANIZATION_ID, DEMO_USERS, seedDemo } from "./seed-demo";

/** Esta prueba borra datos de verdad, así que trabaja en SU PROPIA base de datos, que se crea y se destruye aquí. */
const DATABASE = "credit_smart_reset_test";

const cipher = new FieldCipher(randomBytes(32), randomBytes(32));
const clock = new FixedClock("2026-12-01");
let pool: Pool;

const createUser = () =>
  new CreateUser({
    users: new PostgresUserRepository(pool),
    hasher: new ScryptPasswordHasher({ cost: 1024, blockSize: 8, parallelization: 1 }),
    ids: new UuidV7Generator(),
  });

const count = async (table: string) => Number((await selectRows(pool, `SELECT count(*)::int AS total FROM ${table}`))[0]!.total);

beforeAll(async () => {
  const admin = new pg.Client(clientOptions(adminConfig()));
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS ${DATABASE} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${DATABASE} ENCODING 'UTF8' TEMPLATE template0`);
  } finally {
    await admin.end();
  }
  await runMigrations({ ...adminConfig(), database: DATABASE }, migrationsDirectory);
  pool = createPool({ ...adminConfig(), database: DATABASE });
});

afterAll(async () => {
  await pool.end();
  const admin = new pg.Client(clientOptions(adminConfig()));
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS ${DATABASE} WITH (FORCE)`);
  } finally {
    await admin.end();
  }
});

describe("resetDemo", () => {
  it("borra todo (incluidos pagos, asientos y bitácora, que normalmente no se pueden tocar) y deja la demo vacía con sus usuarios", async () => {
    await seedDemo(pool, cipher, clock);
    expect(await count("payments")).toBeGreaterThan(0);
    expect(await count("journal_entries")).toBeGreaterThan(0);
    expect(await count("audit_log")).toBeGreaterThan(0);

    const result = await resetDemo(pool, cipher, clock, createUser(), "clave-de-prueba-123", { withSampleData: false });

    expect(result.sampleData).toBe(false);
    expect(result.users.created).toEqual(DEMO_USERS.map((user) => user.email));
    for (const table of ["borrowers", "loans", "installments", "payments", "receipts", "journal_entries", "journal_lines", "audit_log"]) {
      expect(await count(table), table).toBe(0);
    }
    const organizations = await selectRows(pool, "SELECT id, slug FROM organizations WHERE kind = 'LENDER'");
    expect(organizations).toEqual([{ id: DEMO_ORGANIZATION_ID, slug: "credito-inteligente" }]);
    expect(await count("users")).toBe(DEMO_USERS.length);
  });

  it("con datos de ejemplo vuelve a cargar clientes, préstamos y pagos", async () => {
    const result = await resetDemo(pool, cipher, clock, createUser(), "clave-de-prueba-123", { withSampleData: true });

    expect(result.sampleData).toBe(true);
    expect(await count("loans")).toBe(6);
    expect(await count("payments")).toBe(9);
    expect(await count("users")).toBe(DEMO_USERS.length);
    expect(await count("prescreening_submissions")).toBe(3);
  });

  it("se niega a borrar si existe cualquier organización que no sea la demo (protege los datos de un cliente real)", async () => {
    await seedOrganization(pool);
    const loansBefore = await count("loans");

    await expect(resetDemo(pool, cipher, clock, createUser(), "clave-de-prueba-123", { withSampleData: false })).rejects.toBeInstanceOf(
      DemoResetRefused,
    );

    expect(await count("loans")).toBe(loansBefore);
    expect(await count("organizations")).toBe(3);
  });
});
