import { parseArgs } from "node:util";
import { formatCents } from "@app/contracts";
import { CORREOS_DEL_EJEMPLO, cargarMercadoDeEjemplo, TELEFONO_DEL_SOLICITANTE } from "../demo/mercado-ejemplo";
import { RelojDelEscenario } from "../demo/escenario-diciembre";
import { composePostgresServices } from "../http/compose-postgres";
import { SystemClock } from "../shared/infrastructure/system-clock";
import { FieldCipher } from "../shared/infrastructure/crypto/field-cipher";
import { createPool, databaseConfigFromEnv } from "../shared/infrastructure/postgres/connection";
import { selectRows } from "../shared/infrastructure/postgres/sql";
import { runCli } from "./run-cli";

const USO = `Uso: pnpm --filter @app/api db:mercado --yes

AGREGA (no borra nada) el mercado de ofertas para la demostración: dos prestamistas del piloto verificados en Copán, una solicitud
pendiente de revisión, una persona que pide L 15,000 (con su identidad verificada) y las ofertas de esos dos prestamistas.
Cada prestamista trae créditos ya pagados desde septiembre (6 y 11), para que el ranking de confianza tenga números. Usa los mismos casos de uso del sistema.
  --yes   Confirma. Sin esto solo explica qué haría.
Requiere haber aplicado las migraciones y tener una cuenta de administrador de plataforma (db:... platform:create-admin).
Si ya se cargó antes, no lo repite. Los nombres de este ejemplo son inventados: no los uses con personas reales sin su permiso.`;

await runCli(async () => {
  const { values } = parseArgs({ options: { yes: { type: "boolean" } } });
  if (!values.yes) {
    console.log(USO);
    process.exitCode = 1;
    return;
  }
  const pool = createPool(databaseConfigFromEnv());
  try {
    const [yaCargado] = await selectRows(pool, "SELECT 1 AS hay FROM lender_applications WHERE email = ANY($1::text[]) LIMIT 1", [[...CORREOS_DEL_EJEMPLO]]);
    const [solicitante] = await selectRows(pool, "SELECT 1 AS hay FROM users WHERE phone = $1 AND role = 'APPLICANT' LIMIT 1", [TELEFONO_DEL_SOLICITANTE.replaceAll("-", "")]);
    if (yaCargado || solicitante) {
      console.error("\nNo se hizo nada: el mercado de ejemplo ya estaba cargado.");
      process.exitCode = 1;
      return;
    }
    const [admin] = await selectRows(pool, "SELECT id, organization_id FROM users WHERE role = 'PLATFORM_ADMIN' AND status = 'ACTIVE' ORDER BY created_at LIMIT 1");
    if (!admin) {
      throw new Error("No hay ninguna cuenta de administrador de plataforma activa. Crea una con platform:create-admin.");
    }
    const reloj = new RelojDelEscenario(new SystemClock().today());
    const services = composePostgresServices(pool, FieldCipher.fromEnv(), { clock: reloj });
    const resumen = await cargarMercadoDeEjemplo(services, {
      admin: { organizationId: String(admin.organization_id), actorId: String(admin.id) },
      reloj,
      duenoDe: async (organizationId) => {
        const [dueno] = await selectRows(pool, "SELECT id FROM users WHERE organization_id = $1 AND role = 'OWNER' ORDER BY created_at LIMIT 1", [organizationId]);
        return String(dueno!.id);
      },
    });

    console.log("\n=== Mercado de ejemplo cargado ===");
    console.log(`Solicitud de ${resumen.solicitante.nombre}: L 15,000 en 6 cuotas quincenales, Copán (publicada, con 2 ofertas).`);
    for (const lender of resumen.prestamistas) {
      console.log(`\n• ${lender.negocio}  (entra con ${lender.correo} · contraseña provisional: ${lender.contrasenaProvisional})`);
      console.log(`    ofreció ${lender.oferta.tasa} → costo real al año ${(lender.oferta.teaBp / 100).toFixed(2)} %, total ${formatCents(lender.oferta.totalCents)}`);
    }
    console.log(`\n• Pendiente de revisar en la plataforma: ${resumen.solicitudPendiente}`);
    console.log(`\nSolicitante: entra con ${resumen.solicitante.telefono} y la contraseña ${resumen.solicitante.contrasena} en /login?negocio=plataforma`);
    console.log("Anota esas contraseñas ahora: no se vuelven a mostrar. Crédito Inteligente (Copán) todavía no ofertó: se hace en vivo.");
  } finally {
    await pool.end();
  }
});
