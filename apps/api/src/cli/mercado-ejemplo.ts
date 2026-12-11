import { parseArgs } from "node:util";
import { formatCents } from "@app/contracts";
import { CORREO_DE_LA_CASA_COMERCIAL, cargarCatalogoDeEjemplo, cargarMercadoDeEjemplo, correosDe, PARTES_DEL_MERCADO, type ParteDelMercado, telefonosDe } from "../demo/mercado-ejemplo";
import { RelojDelEscenario } from "../demo/escenario-diciembre";
import { composePostgresServices } from "../http/compose-postgres";
import { SystemClock } from "../shared/infrastructure/system-clock";
import { FieldCipher } from "../shared/infrastructure/crypto/field-cipher";
import { createPool, databaseConfigFromEnv } from "../shared/infrastructure/postgres/connection";
import { selectRows } from "../shared/infrastructure/postgres/sql";
import { runCli } from "./run-cli";

const USO = `Uso: pnpm --filter @app/api db:mercado --yes

AGREGA (no borra nada) el mercado de ofertas para la demostración, en tres partes:
  base        Financiera Occidente y Préstamos La Esperanza (Copán, verificados, con 6 y 11 créditos pagados), una solicitud de acceso
              pendiente y Juan Pérez pidiendo L 15,000 con las dos ofertas.
  ampliación  Créditos El Roble (prestamista) y Comercial La Económica (casa comercial), los dos en Copán y con créditos pagados;
              María López pidiendo una refrigeradora a plazos (oferta de la casa comercial) y Ana Rodríguez pidiendo L 8,000
              (oferta de El Roble). Con esto la calculadora de la portada tiene 3 ofertas reales de dinero en Copán.
  empresa     Cooperativa Empleados Copán (empresa que presta a sus colaboradores): seis colaboradores con código de empleado y
              crédito de cuotas quincenales, y la planilla de la quincena anterior ya aplicada, con un recibo por persona.
Carga solo las partes que falten. Si todas ya estaban, no hace nada.
  catálogo    Si Comercial La Económica ya estaba pero sin catálogo (se cargó antes de que existiera), le agrega sus 5 artículos,
              una venta a plazos entregada a mitad de pago y otra por entregar. No repite su historial.
Quienes piden crédito tienen su identidad verificada y sus solicitudes vencen a los 7 días de cargarlas.
  --yes   Confirma. Sin esto solo explica qué haría.
Requiere haber aplicado las migraciones y tener una cuenta de administrador de plataforma (platform:create-admin).
Los nombres de este ejemplo son inventados: no los uses con personas reales sin su permiso.`;

await runCli(async () => {
  const { values } = parseArgs({ options: { yes: { type: "boolean" } } });
  if (!values.yes) {
    console.log(USO);
    process.exitCode = 1;
    return;
  }
  const pool = createPool(databaseConfigFromEnv());
  try {
    const yaEsta = async (parte: ParteDelMercado) => {
      const [solicitud] = await selectRows(pool, "SELECT 1 AS hay FROM lender_applications WHERE email = ANY($1::text[]) LIMIT 1", [correosDe(parte)]);
      const telefonos = telefonosDe(parte).map((telefono) => telefono.replaceAll("-", ""));
      const [solicitante] = await selectRows(pool, "SELECT 1 AS hay FROM users WHERE phone = ANY($1::text[]) AND role = 'APPLICANT' LIMIT 1", [telefonos]);
      return Boolean(solicitud || solicitante);
    };
    const faltan: ParteDelMercado[] = [];
    for (const parte of PARTES_DEL_MERCADO) {
      if (!(await yaEsta(parte))) faltan.push(parte);
    }
    // La casa comercial del ejemplo que ya estaba y todavía no tiene artículos (se cargó antes de que existiera el catálogo).
    const comercioSinCatalogo = async (): Promise<string | null> => {
      const [fila] = await selectRows(
        pool,
        `SELECT u.organization_id FROM users u
          WHERE lower(u.email) = lower($1) AND u.role = 'OWNER'
            AND NOT EXISTS (SELECT 1 FROM products p WHERE p.organization_id = u.organization_id)
          LIMIT 1`,
        [CORREO_DE_LA_CASA_COMERCIAL],
      );
      return fila ? String(fila.organization_id) : null;
    };
    if (faltan.length === 0 && !(await comercioSinCatalogo())) {
      console.error("\nNo se hizo nada: las tres partes del mercado de ejemplo (y el catálogo de la casa comercial) ya estaban cargadas.");
      process.exitCode = 1;
      return;
    }
    const [admin] = await selectRows(pool, "SELECT id, organization_id FROM users WHERE role = 'PLATFORM_ADMIN' AND status = 'ACTIVE' ORDER BY created_at LIMIT 1");
    if (!admin) {
      throw new Error("No hay ninguna cuenta de administrador de plataforma activa. Crea una con platform:create-admin.");
    }
    const reloj = new RelojDelEscenario(new SystemClock().today());
    const services = composePostgresServices(pool, FieldCipher.fromEnv(), { clock: reloj });
    const duenoDe = async (organizationId: string) => {
      const [dueno] = await selectRows(pool, "SELECT id FROM users WHERE organization_id = $1 AND role = 'OWNER' ORDER BY created_at LIMIT 1", [organizationId]);
      return String(dueno!.id);
    };
    const resumen = await cargarMercadoDeEjemplo(services, { admin: { organizationId: String(admin.organization_id), actorId: String(admin.id) }, reloj, duenoDe }, faltan);
    // Si la casa comercial ya estaba de antes (sin catálogo), se le agrega ahora. Si se acaba de cargar, ya trae el suyo.
    const sinCatalogo = await comercioSinCatalogo();
    if (sinCatalogo) {
      await cargarCatalogoDeEjemplo(services, reloj, { organizationId: sinCatalogo, actorId: await duenoDe(sinCatalogo) });
      console.log("\n=== Comercial La Económica: catálogo de 5 artículos, una venta a plazos entregada a mitad de pago y otra por entregar ===");
    }
    if (faltan.length === 0) {
      return;
    }

    const NOMBRE_DE_PARTE: Record<ParteDelMercado, string> = { base: "la base", ampliacion: "la ampliación", empresa: "la empresa" };
    console.log(`\n=== Mercado de ejemplo: se cargó ${faltan.map((parte) => NOMBRE_DE_PARTE[parte]).join(" y ")} ===`);
    for (const lender of resumen.prestamistas) {
      const tipo = lender.tipo === "COMMERCE" ? "casa comercial" : lender.tipo === "EMPLOYER" ? "empresa" : "prestamista";
      const historial = lender.planilla ? `${lender.planilla.colaboradores} colaboradores con crédito` : `${lender.creditosPagados} créditos pagados`;
      console.log(`\n• ${lender.negocio} (${tipo}, ${historial})`);
      console.log(`    entra con ${lender.correo} · contraseña provisional: ${lender.contrasenaProvisional}`);
      if (lender.oferta) {
        console.log(`    le ofreció a ${lender.oferta.para} ${lender.oferta.tasa} → costo real al año ${(lender.oferta.teaBp / 100).toFixed(2)} %, total ${formatCents(lender.oferta.totalCents)}`);
      }
      if (lender.planilla) {
        console.log(`    la planilla del ${lender.planilla.aplicada} ya está aplicada; la siguiente se aplica en vivo desde «Planilla»`);
      }
    }
    if (resumen.solicitudPendiente) {
      console.log(`\n• Pendiente de revisar en la plataforma: ${resumen.solicitudPendiente}`);
    }
    for (const persona of resumen.solicitantes) {
      console.log(`\n• ${persona.nombre} pide ${persona.pide}. Entra con ${persona.telefono} y la contraseña ${persona.contrasena} en /login?negocio=plataforma`);
    }
    const quedaOfertaEnVivo = faltan.some((parte) => parte !== "empresa");
    console.log(`\nAnota esas contraseñas ahora: no se vuelven a mostrar.${quedaOfertaEnVivo ? " Crédito Inteligente (Copán) todavía no ofertó: se hace en vivo." : ""}`);
  } finally {
    await pool.end();
  }
});
