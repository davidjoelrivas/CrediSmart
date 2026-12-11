import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { formatCents } from "@app/contracts";
import { CORTE_DEL_ESCENARIO, cargarAlertaDeEjemplo, cargarEscenarioDeDiciembre, RelojDelEscenario } from "../demo/escenario-diciembre";
import { datosAntesDeLimpiar, datosRestantes, limpiarDatosDelNegocio, LimpiezaRechazada } from "../demo/limpiar-datos";
import { composePostgresServices } from "../http/compose-postgres";
import { FieldCipher } from "../shared/infrastructure/crypto/field-cipher";
import { createPool, databaseConfigFromEnv } from "../shared/infrastructure/postgres/connection";
import { selectRows } from "../shared/infrastructure/postgres/sql";
import { SystemClock } from "../shared/infrastructure/system-clock";
import { runCli } from "./run-cli";

const USO = `Uso: pnpm --filter @app/api db:reiniciar --yes [--vacio]

BORRA todos los datos del negocio (clientes, préstamos, pagos, recibos, contabilidad, bitácora, pedidos y archivos) y
carga un negocio de ejemplo con 10 clientes (más uno castigado y reportado a la red de confianza), dos constancias de pagos, el color de la marca y una clave de API de solo lectura.
CONSERVA el negocio, las cuentas del personal con sus contraseñas y lo de la plataforma (precios de planes, solicitudes de prestamistas y
las cuentas de banco donde se cobra la suscripción).
  --yes     Confirma que quieres borrar. Sin esto solo muestra lo que se borraría, y no cambia nada.
  --vacio   Solo limpia: no carga el negocio de ejemplo.
Antes de borrar guarda una copia de lo que había en la carpeta backups/ (no se sube a GitHub).
Se niega a correr si en la base hay más de una organización.`;

await runCli(async () => {
  const { values } = parseArgs({ options: { yes: { type: "boolean" }, vacio: { type: "boolean" } } });
  const pool = createPool(databaseConfigFromEnv());
  try {
    let antes;
    try {
      antes = await datosAntesDeLimpiar(pool);
    } catch (error) {
      if (error instanceof LimpiezaRechazada) {
        console.error(`\nNo se hizo nada: ${error.message}`);
        process.exitCode = 1;
        return;
      }
      throw error;
    }
    const hoy = new SystemClock().today();
    console.log(`\nNegocio: ${antes.organizationName}`);
    console.log(`Hoy hay: ${antes.clients} clientes, ${antes.loans} préstamos, ${antes.payments} pagos, ${antes.journalEntries} asientos contables.`);
    console.log(`Cuentas: ${antes.staffAccounts} del personal (se conservan) y ${antes.portalAccounts} de clientes del portal (se borran).`);
    if (!values.yes) {
      console.log(`\nTodo eso se BORRARÍA. No se hizo nada porque falta --yes.\n\n${USO}`);
      process.exitCode = 1;
      return;
    }
    if (!values.vacio && hoy < CORTE_DEL_ESCENARIO) {
      console.error(`\nNo se hizo nada: el negocio de ejemplo cuenta la historia hasta el ${CORTE_DEL_ESCENARIO} y hoy es ${hoy}.`);
      process.exitCode = 1;
      return;
    }

    const cipher = FieldCipher.fromEnv();
    const reloj = new RelojDelEscenario(hoy);
    const services = composePostgresServices(pool, cipher, { clock: reloj });
    const [dueno] = await selectRows(pool, "SELECT id FROM users WHERE role = 'OWNER' AND status = 'ACTIVE' ORDER BY created_at LIMIT 1");
    if (!dueno) {
      throw new Error("No hay ninguna cuenta de dueño activa: no se puede continuar sin una.");
    }
    const [cobrador] = await selectRows(pool, "SELECT id FROM users WHERE role = 'COLLECTOR' AND status = 'ACTIVE' ORDER BY created_at LIMIT 1");

    // 1. Copia de lo que había (si algo sale mal o se arrepienten, queda constancia de qué se borró).
    const copia = await services.backupData.execute({ organizationId: antes.organizationId, actorId: String(dueno.id) });
    const carpeta = resolve("../../backups");
    await mkdir(carpeta, { recursive: true });
    const archivo = resolve(carpeta, `antes-de-reiniciar-${hoy}-${Date.now()}.json`);
    await writeFile(archivo, copia.content, "utf8");
    console.log(`\nCopia de lo que había guardada en: ${archivo}`);

    // 2. Limpiar.
    const limpieza = await limpiarDatosDelNegocio(pool);
    const sobras = await datosRestantes(pool);
    if (Object.keys(sobras).length > 0) {
      throw new Error(`Quedaron datos después de limpiar: ${JSON.stringify(sobras)}`);
    }
    console.log(`Limpieza lista: ${limpieza.tablesCleared} tablas vaciadas; se conservaron ${limpieza.keptStaffAccounts} cuentas del personal.`);
    if (values.vacio) {
      console.log("\nListo: el negocio quedó en cero. Las sesiones abiertas se cerraron: hay que volver a entrar.");
      return;
    }

    // 3. Cargar el negocio de ejemplo, con los mismos casos de uso que usa el sistema.
    const resumen = await cargarEscenarioDeDiciembre(services, reloj, { organizationId: antes.organizationId, ownerId: String(dueno.id), collectorId: cobrador ? String(cobrador.id) : undefined });
    console.log("\n=== Negocio de ejemplo cargado (corte: 1 de diciembre de 2026) ===");
    console.log(`Capital total ${formatCents(resumen.capitalCents)} · caja y bancos ${formatCents(resumen.cajaCents)} · disponible para prestar ${formatCents(resumen.disponibleCents)}`);
    console.log(`Préstamos activos ${resumen.prestamosActivos} · pagados ${resumen.prestamosPagados} · en mora ${resumen.prestamosEnMora}\n`);
    console.log("Clientes y su acceso al portal (la contraseña provisional se muestra SOLO ahora; cada cliente puede cambiarla):");
    for (const cliente of resumen.clientes) {
      console.log(`  • ${cliente.nombre}\n      entra con: ${cliente.acceso}   contraseña: ${cliente.contrasenaProvisional}\n      ${cliente.situacion}`);
    }
    console.log(`\nConstancias de pagos emitidas (se verifican en /constancia/<código>): ${resumen.constancias.join(", ")}`);
    console.log(`Color de la marca del negocio: ${resumen.colorDeMarca}  (el logo lo sube el dueño en Configuración).`);
    console.log(`Clave de API de ejemplo, de solo lectura (se muestra SOLO ahora; anótala si la vas a usar): ${resumen.claveDeApi}`);
    const reportado = await cargarAlertaDeEjemplo(services, reloj, { organizationId: antes.organizationId, ownerId: String(dueno.id) });
    console.log(`\nRed de confianza: ${reportado.nombre} (DNI ${reportado.dni}) no pagó, se castigó su préstamo y quedó reportado. Escribe ese DNI en «Nuevo cliente» (aquí o en otro negocio) y aparece la alerta.`);
    console.log("\nLas sesiones abiertas se cerraron: el personal debe volver a entrar con su usuario y contraseña de siempre.");
  } finally {
    await pool.end();
  }
});
