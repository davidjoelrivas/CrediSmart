import type { Pool } from "pg";
import type { CreateUser } from "../modules/identity/application/create-user";
import type { Clock } from "../shared/application/ports";
import type { FieldCipher } from "../shared/infrastructure/crypto/field-cipher";
import { ensurePlatformOrganization } from "../shared/infrastructure/postgres/platform-organization";
import { runStatement, selectRows } from "../shared/infrastructure/postgres/sql";
import {
  DEMO_ORGANIZATION_ID,
  ensureDemoOrganization,
  ensureDemoPrescreening,
  ensureDemoUsers,
  seedDemo,
  type DemoUsersResult,
} from "./seed-demo";

export class DemoResetRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DemoResetRefused";
  }
}

export interface ResetResult {
  tablesCleared: number;
  sampleData: boolean;
  users: DemoUsersResult;
}

/**
 * Deja la organización de demostración como nueva: borra TODOS los datos y la vuelve a crear con sus usuarios.
 * Con `withSampleData` además carga clientes, préstamos y pagos ficticios; sin ella queda vacía para probar desde cero.
 *
 * Es una operación destructiva y por eso se niega a correr si en la base existe cualquier organización que no sea la demo:
 * jamás debe poder borrar los datos de un cliente real.
 */
export async function resetDemo(
  pool: Pool,
  cipher: FieldCipher,
  clock: Clock,
  createUser: CreateUser,
  password: string,
  options: { withSampleData: boolean },
): Promise<ResetResult> {
  const others = await selectRows(pool, "SELECT name FROM organizations WHERE id <> $1 AND kind = 'LENDER'", [DEMO_ORGANIZATION_ID]);
  if (others.length > 0) {
    throw new DemoResetRefused(
      `Hay ${others.length} organización(es) que no son la demo en esta base de datos: no se borra nada para proteger sus datos.`,
    );
  }

  const tables = await selectRows(
    pool,
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'schema_migrations'",
  );
  const names = tables.map((row) => `"${String(row.tablename).replace(/"/g, '""')}"`);
  // TRUNCATE no dispara los candados de "no modificar" de pagos, asientos y bitácora, que protegen contra cambios filas por fila.
  await runStatement(pool, `TRUNCATE ${names.join(", ")} RESTART IDENTITY CASCADE`);
  // La limpieza total también borra al negocio «plataforma»; se vuelve a crear para no dejar a CrediSmart sin su administración.
  await ensurePlatformOrganization(pool);

  if (options.withSampleData) {
    await seedDemo(pool, cipher, clock);
    await ensureDemoPrescreening(pool, cipher, clock);
  } else {
    await ensureDemoOrganization(pool);
  }
  const users = await ensureDemoUsers(pool, createUser, password);
  return { tablesCleared: names.length, sampleData: options.withSampleData, users };
}
