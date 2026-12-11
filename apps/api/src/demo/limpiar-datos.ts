import type { Pool } from "pg";
import { selectRows } from "../shared/infrastructure/postgres/sql";

export class LimpiezaRechazada extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LimpiezaRechazada";
  }
}

export interface DatosAntesDeLimpiar {
  organizationId: string;
  organizationName: string;
  clients: number;
  loans: number;
  payments: number;
  journalEntries: number;
  portalAccounts: number;
  staffAccounts: number;
}

/** Lo que hay hoy, para mostrarlo antes de borrar. También valida que sea seguro limpiar. */
export async function datosAntesDeLimpiar(pool: Pool): Promise<DatosAntesDeLimpiar> {
  const organizations = await selectRows(pool, "SELECT id, name FROM organizations WHERE kind = 'LENDER'");
  if (organizations.length !== 1) {
    throw new LimpiezaRechazada(
      organizations.length === 0
        ? "No hay ninguna organización en esta base de datos: no hay nada que limpiar."
        : `Hay ${organizations.length} organizaciones en esta base de datos. Esta limpieza solo se permite cuando hay una sola, para no borrar datos de un negocio ajeno.`,
    );
  }
  const count = async (sql: string) => Number((await selectRows(pool, sql))[0]?.total ?? 0);
  return {
    organizationId: String(organizations[0]!.id),
    organizationName: String(organizations[0]!.name),
    clients: await count("SELECT count(*)::int AS total FROM borrowers"),
    loans: await count("SELECT count(*)::int AS total FROM loans"),
    payments: await count("SELECT count(*)::int AS total FROM payments"),
    journalEntries: await count("SELECT count(*)::int AS total FROM journal_entries"),
    portalAccounts: await count("SELECT count(*)::int AS total FROM users WHERE role = 'CLIENT'"),
    staffAccounts: await count("SELECT count(*)::int AS total FROM users WHERE role IN ('OWNER', 'COLLECTOR', 'ACCOUNTANT', 'PLATFORM_ADMIN')"),
  };
}

/**
 * Lo que NO es del negocio que se reinicia sino de la plataforma, y por eso sobrevive a la limpieza: los precios de los planes y de los módulos, las
 * solicitudes de acceso de prestamistas y las cuentas de banco donde CrediSmart recibe la suscripción (las de cualquier organización
 * que no sea un prestamista). Las cuentas de banco del propio prestamista sí se borran: son parte de su negocio.
 */
const DE_LA_PLATAFORMA: ReadonlyArray<{ table: string; where: string }> = [
  { table: "plan_prices", where: "true" },
  { table: "module_prices", where: "true" },
  { table: "lender_applications", where: "true" },
  { table: "payment_accounts", where: "organization_id NOT IN (SELECT id FROM organizations WHERE kind = 'LENDER')" },
];

export interface ResultadoLimpieza {
  tablesCleared: number;
  keptStaffAccounts: number;
}

/**
 * Deja el negocio en cero: borra clientes, préstamos, pagos, recibos, contabilidad, bitácora, pedidos, archivos,
 * solicitudes y cuentas de clientes del portal. CONSERVA el negocio (su nombre y configuración) y las cuentas del
 * personal (dueño, cobrador, contador) con sus contraseñas. Las sesiones abiertas se cierran: hay que volver a entrar.
 *
 * Es irreversible. Todo ocurre en una sola transacción: si algo falla, no se borra nada.
 * Se niega a correr si hay más de una organización en la base.
 */
export async function limpiarDatosDelNegocio(pool: Pool): Promise<ResultadoLimpieza> {
  await datosAntesDeLimpiar(pool);
  const tables = await selectRows(
    pool,
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('schema_migrations', 'organizations')",
  );
  const names = tables.map((row) => `"${String(row.tablename).replace(/"/g, '""')}"`);

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // Las cuentas del personal se guardan aparte para devolverlas intactas (con su misma contraseña) después de vaciar todo.
    await client.query("CREATE TEMP TABLE cuentas_a_conservar ON COMMIT DROP AS SELECT * FROM users WHERE role IN ('OWNER', 'COLLECTOR', 'ACCOUNTANT', 'PLATFORM_ADMIN')");
    const kept = Number((await client.query("SELECT count(*)::int AS total FROM cuentas_a_conservar")).rows[0]?.total ?? 0);
    // Lo de la plataforma también se aparta y se devuelve: así reiniciar un negocio no borra los precios ni la cuenta donde se cobra.
    for (const item of DE_LA_PLATAFORMA) {
      await client.query(`CREATE TEMP TABLE conservar_${item.table} ON COMMIT DROP AS SELECT * FROM ${item.table} WHERE ${item.where}`);
    }
    // TRUNCATE no dispara los candados de «no modificar» de pagos, asientos y bitácora, que protegen contra cambios fila por fila.
    await client.query(`TRUNCATE ${names.join(", ")} RESTART IDENTITY`);
    await client.query("INSERT INTO users SELECT * FROM cuentas_a_conservar");
    for (const item of DE_LA_PLATAFORMA) {
      await client.query(`INSERT INTO ${item.table} SELECT * FROM conservar_${item.table}`);
    }
    await client.query("COMMIT");
    return { tablesCleared: names.length, keptStaffAccounts: kept };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/** Sirve para comprobar, después de limpiar, que no quedó ningún dato del negocio. */
export async function datosRestantes(pool: Pool): Promise<Record<string, number>> {
  const tables = await selectRows(
    pool,
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('schema_migrations', 'organizations', 'users')",
  );
  const left: Record<string, number> = {};
  for (const row of tables) {
    const name = String(row.tablename);
    // De las tablas de la plataforma solo se revisa lo que es del prestamista (por ejemplo, sus cuentas de banco).
    const propio = DE_LA_PLATAFORMA.find((item) => item.table === name);
    if (propio && propio.where === "true") {
      continue;
    }
    const filtro = propio ? ` WHERE NOT (${propio.where})` : "";
    const total = Number((await selectRows(pool, `SELECT count(*)::int AS total FROM "${name.replace(/"/g, '""')}"${filtro}`))[0]?.total ?? 0);
    if (total > 0) {
      left[name] = total;
    }
  }
  return left;
}
