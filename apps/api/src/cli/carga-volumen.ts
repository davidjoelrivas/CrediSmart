import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { RelojDelEscenario } from "../demo/escenario-diciembre";
import { cargarCasaComercial, cargarCooperativa, cargarFacturacion, cargarPrestamista, type Credencial } from "../demo/volumen";
import { composePostgresServices } from "../http/compose-postgres";
import { FieldCipher } from "../shared/infrastructure/crypto/field-cipher";
import { createPool, databaseConfigFromEnv } from "../shared/infrastructure/postgres/connection";
import { selectRows } from "../shared/infrastructure/postgres/sql";
import { SystemClock } from "../shared/infrastructure/system-clock";
import { runCli } from "./run-cli";

const USO = `Uso: pnpm --filter @app/api db:volumen --yes [--salida ruta.md]

AGREGA (no borra nada) una carga grande de datos inventados para grabar el video, con los mismos casos de uso del sistema:
  Crédito Inteligente        120 clientes nuevos con préstamos, cobros con recibo, mora, llamadas y promesas, avisos de pago,
                             pedidos del portal y constancias; otro cobrador y una contadora con contraseña conocida.
  Comercial La Económica     45 ventas a plazos con entregas, cobros y existencias; un artículo agotado.
  Cooperativa Empleados Copán 28 colaboradores con crédito y las planillas de las quincenas pasadas aplicadas.
  Plataforma                 planes de los negocios y facturas de septiembre a diciembre (pagadas, vencida y pendientes).
Escribe los accesos en un archivo (por omisión docs/investigacion/CREDENCIALES-VIDEO.md, que no se sube a git).
SOLO corre contra una base LOCAL (127.0.0.1 o localhost): se niega a tocar producción.
  --yes   Confirma. Sin esto solo explica qué haría.`;

/** ¿La cadena de conexión apunta a esta misma máquina? Solo se mira el host; nada de la cadena se muestra. */
function esBaseLocal(cadena: string | undefined): boolean {
  try {
    return ["127.0.0.1", "localhost", "::1", "[::1]"].includes(new URL(cadena ?? "").hostname);
  } catch {
    return false;
  }
}

await runCli(async () => {
  const { values } = parseArgs({ options: { yes: { type: "boolean" }, salida: { type: "string" } } });
  if (!esBaseLocal(process.env.DATABASE_URL)) {
    console.error("\nNo se hizo nada: esta carga solo corre contra una base local (127.0.0.1 o localhost) y DATABASE_URL apunta a otra parte.");
    process.exitCode = 1;
    return;
  }
  if (!values.yes) {
    console.log(USO);
    process.exitCode = 1;
    return;
  }
  const hoy = new SystemClock().today();
  if (hoy < "2026-12-01") {
    console.error(`\nNo se hizo nada: la carga cuenta la historia hasta hoy y hoy es ${hoy}.`);
    process.exitCode = 1;
    return;
  }

  const pool = createPool(databaseConfigFromEnv());
  try {
    const [yaCargado] = await selectRows(pool, "SELECT 1 FROM users WHERE lower(email) = 'cobrador.norte@credismart.app'");
    if (yaCargado) {
      console.error("\nNo se hizo nada: esta carga ya estaba hecha en esta base (existe cobrador.norte@credismart.app). Para repetirla, recrea la base.");
      process.exitCode = 1;
      return;
    }
    const duenoDe = async (correo: string) => {
      const [fila] = await selectRows(pool, "SELECT u.id, u.organization_id, o.slug FROM users u JOIN organizations o ON o.id = u.organization_id WHERE lower(u.email) = lower($1) AND u.role = 'OWNER'", [correo]);
      if (!fila) {
        throw new Error(`No existe el dueño ${correo}. Carga antes el negocio de ejemplo (db:reiniciar y db:mercado).`);
      }
      return { organizationId: String(fila.organization_id), ownerId: String(fila.id), slug: String(fila.slug ?? "") };
    };
    const credito = await duenoDe("dueno@credismart.app");
    const comercial = await duenoDe("ventas@comercial-laeconomica.com");
    const cooperativa = await duenoDe("rrhh@cooperativa-copan.com");
    const financiera = await duenoDe("gerencia@financiera-occidente.com");
    const esperanza = await duenoDe("contacto@prestamos-esperanza.com");
    const roble = await duenoDe("gerencia@creditos-elroble.com");
    const [admin] = await selectRows(pool, "SELECT id, organization_id FROM users WHERE role = 'PLATFORM_ADMIN' AND status = 'ACTIVE' ORDER BY created_at LIMIT 1");
    if (!admin) {
      throw new Error("No hay ninguna cuenta de administrador de plataforma activa.");
    }
    const [cobradorExistente] = await selectRows(pool, "SELECT id FROM users WHERE organization_id = $1 AND role = 'COLLECTOR' AND status = 'ACTIVE' ORDER BY created_at LIMIT 1", [credito.organizationId]);

    const reloj = new RelojDelEscenario(hoy);
    const services = composePostgresServices(pool, FieldCipher.fromEnv(), { clock: reloj });
    const avisos: string[] = [];
    const credenciales: Credencial[] = [];
    const adminCtx = { organizationId: String(admin.organization_id), actorId: String(admin.id) };
    const paso = (texto: string) => console.log(`\n▶ ${texto}`);

    paso("Planes y facturas de la suscripción (septiembre a diciembre)…");
    await cargarFacturacion(
      services,
      reloj,
      adminCtx,
      [
        { organizationId: financiera.organizationId, plan: "BASICO" },
        { organizationId: esperanza.organizationId, plan: "PROFESIONAL" },
        { organizationId: roble.organizationId, plan: "BASICO" },
        { organizationId: comercial.organizationId, plan: "PROFESIONAL", porModulos: true, desdeMes: "2026-11" },
        { organizationId: cooperativa.organizationId, plan: "PROFESIONAL" },
      ],
      hoy,
      avisos,
    );

    paso("Crédito Inteligente: clientes, préstamos, cobros, mora, avisos y pedidos…");
    credenciales.push(...(await cargarPrestamista(services, reloj, { organizationId: credito.organizationId, ownerId: credito.ownerId, collectorId: cobradorExistente ? String(cobradorExistente.id) : undefined }, hoy, avisos)));

    paso("Comercial La Económica: catálogo, existencias y ventas a plazos…");
    credenciales.push(...(await cargarCasaComercial(services, reloj, comercial, hoy, avisos)));

    paso("Cooperativa Empleados Copán: colaboradores y planillas…");
    await cargarCooperativa(services, reloj, cooperativa, hoy, avisos);

    const [conteos] = await selectRows(
      pool,
      `SELECT (SELECT count(*) FROM borrowers) AS clientes, (SELECT count(*) FROM loans) AS prestamos, (SELECT count(*) FROM payments) AS pagos,
              (SELECT count(*) FROM receipts) AS recibos, (SELECT count(*) FROM journal_entries) AS asientos, (SELECT count(*) FROM audit_log) AS bitacora,
              (SELECT count(*) FROM collection_contacts) AS contactos, (SELECT count(*) FROM subscription_invoices) AS facturas,
              (SELECT count(*) FROM stock_movements) AS movimientos, (SELECT count(*) FROM payroll_deductions) AS deducciones,
              pg_size_pretty(pg_database_size(current_database())) AS tamano`,
    );
    console.log("\n=== Carga lista ===");
    console.log(JSON.stringify(conteos, null, 2));
    if (avisos.length > 0) {
      console.log(`\nAvisos (${avisos.length}): cosas que no se pudieron cargar y se dejaron pasar`);
      for (const aviso of avisos.slice(0, 25)) {
        console.log(`  - ${aviso}`);
      }
    }

    const salida = resolve(values.salida ?? "../../docs/investigacion/CREDENCIALES-VIDEO.md");
    const filas = credenciales.map((c) => `| ${c.negocio} | ${c.quien} | \`${c.entraCon}\` | \`${c.contrasena}\` | ${c.nota} |`);
    const texto = [
      "# Accesos de la carga de volumen (base local del video)",
      "",
      "> Archivo local: no se sube a git. Son cuentas de la base `credismart_video`, no de producción. Los datos son inventados.",
      "",
      "| Negocio | Quién | Entra con | Contraseña | Nota |",
      "|---|---|---|---|---|",
      ...filas,
      "",
      `Las cuentas anteriores (dueños de cada negocio, administrador de plataforma, solicitantes) siguen en \`VIDEO-Y-ACCESOS.md\`.`,
      "",
    ].join("\n");
    await mkdir(dirname(salida), { recursive: true });
    await writeFile(salida, texto, "utf8");
    console.log(`\nAccesos guardados en: ${salida}`);
  } finally {
    await pool.end();
  }
});
