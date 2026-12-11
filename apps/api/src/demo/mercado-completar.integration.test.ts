import { Money } from "@app/domain";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { composePostgresServices } from "../http/compose-postgres";
import type { Services } from "../http/services";
import { ScryptPasswordHasher } from "../modules/identity/infrastructure/scrypt-password-hasher";
import { clientOptions, createPool } from "../shared/infrastructure/postgres/connection";
import { runMigrations } from "../shared/infrastructure/postgres/migrator";
import { selectRows } from "../shared/infrastructure/postgres/sql";
import { adminConfig, migrationsDirectory, testCipher } from "../testing/postgres/test-database";
import { RelojDelEscenario } from "./escenario-diciembre";
import { loQueYaEstabaEnPostgres, partesPorCompletar } from "./lo-que-ya-estaba";
import { cargarMercadoDeEjemplo, PARTES } from "./mercado-ejemplo";

/**
 * El 11 de diciembre una carga del mercado de ejemplo se cortó a la mitad (corrió antes de aplicar la migración 0037) y el comando
 * creyó que todo estaba cargado. Aquí se reproduce ese estado y se comprueba que completar lo arregla sin repetir nada.
 */
const BASE = "credit_smart_completar_test";
const config = () => ({ ...adminConfig(), database: BASE });
const PLATAFORMA = "01900000-0000-7000-8000-0000000000a1";
const hasher = new ScryptPasswordHasher({ cost: 1024, blockSize: 8, parallelization: 1 });

let pool: pg.Pool;
let services: Services;
let reloj: RelojDelEscenario;
let admin: { organizationId: string; actorId: string };

const duenoDe = async (organizationId: string) =>
  String((await selectRows(pool, "SELECT id FROM users WHERE organization_id = $1 AND role = 'OWNER' ORDER BY created_at LIMIT 1", [organizationId]))[0]!.id);
const cifra = async (sql: string, params: unknown[] = []) => Number((await selectRows(pool, sql, params))[0]!.total);

beforeAll(async () => {
  const superuser = new pg.Client(clientOptions(adminConfig()));
  await superuser.connect();
  await superuser.query(`DROP DATABASE IF EXISTS ${BASE} WITH (FORCE)`);
  await superuser.query(`CREATE DATABASE ${BASE} ENCODING 'UTF8' TEMPLATE template0`);
  await superuser.end();
  await runMigrations(config(), migrationsDirectory);
  pool = createPool(config());
  reloj = new RelojDelEscenario("2026-12-10");
  services = composePostgresServices(pool, testCipher, { hasher, clock: reloj });
  const cuenta = await services.createUser.execute({ organizationId: PLATAFORMA, role: "PLATFORM_ADMIN", fullName: "Admin", email: "admin@ejemplo.com", password: "Clave-Larga-12345" });
  admin = { organizationId: PLATAFORMA, actorId: cuenta.id };

  // El estado de producción: la base sin historial, la solicitud de El Roble pendiente y la cooperativa verificada pero vacía.
  await cargarMercadoDeEjemplo(services, { admin, duenoDe }, ["base"]);
  await services.submitLenderApplication.execute(PARTES.ampliacion.prestamistas[0]!.aplicacion);
  const cooperativa = PARTES.empresa.prestamistas[0]!;
  const { id } = await services.submitLenderApplication.execute(cooperativa.aplicacion);
  const verificada = await services.verifyLenderApplication.execute(admin, id);
  await services.setLenderPlan.execute(admin, verificada.organizationId, cooperativa.plan!);
  await services.recordCapitalMovement.execute(
    { organizationId: verificada.organizationId, actorId: await duenoDe(verificada.organizationId) },
    { type: "CONTRIBUTION", amount: Money.fromLempiras(cooperativa.capitalLempiras), method: "CASH" },
  );
}, 120_000);

afterAll(async () => {
  await pool.end();
  const superuser = new pg.Client(clientOptions(adminConfig()));
  await superuser.connect();
  await superuser.query(`DROP DATABASE IF EXISTS ${BASE} WITH (FORCE)`);
  await superuser.end();
});

describe("completar una carga del mercado de ejemplo que se cortó", () => {
  it("detecta que las tres partes quedaron a medias, aunque ya tengan solicitudes y negocios", async () => {
    expect(await cifra("SELECT count(*)::int AS total FROM loans")).toBe(0);
    expect(await partesPorCompletar(loQueYaEstabaEnPostgres(pool))).toEqual(["base", "ampliacion", "empresa"]);
  });

  it("la completa sin repetir: verifica lo pendiente, reutiliza lo creado, da historial y no duplica a nadie", async () => {
    const previo = loQueYaEstabaEnPostgres(pool);
    const faltan = await partesPorCompletar(previo);

    const resumen = await cargarMercadoDeEjemplo(services, { admin, duenoDe, reloj, previo }, faltan);

    expect(reloj.date).toBe("2026-12-10");
    expect(resumen.prestamistas.map((item) => item.negocio).sort()).toEqual([
      "Comercial La Económica",
      "Cooperativa Empleados Copán",
      "Créditos El Roble",
      "Financiera Occidente",
      "Préstamos La Esperanza",
    ]);
    // Cada negocio existe una sola vez y ninguna solicitud quedó repetida.
    expect(await cifra("SELECT count(*)::int AS total FROM organizations WHERE kind <> 'PLATFORM' AND verification_status = 'VERIFIED'")).toBe(5);
    expect(await cifra("SELECT count(DISTINCT lower(email))::int AS total FROM lender_applications")).toBe(await cifra("SELECT count(*)::int AS total FROM lender_applications"));
    expect(await cifra("SELECT count(*)::int AS total FROM lender_applications WHERE status = 'REQUESTED'")).toBe(1);
    // Historial para el ranking, y la cooperativa con su planilla aplicada.
    const pagados = await selectRows(pool, "SELECT o.name, count(*) FILTER (WHERE l.status = 'PAID_OFF')::int AS pagados FROM organizations o JOIN loans l ON l.organization_id = o.id GROUP BY o.name");
    expect(Object.fromEntries(pagados.map((fila) => [String(fila.name), Number(fila.pagados)]))).toMatchObject({
      "Financiera Occidente": 6,
      "Préstamos La Esperanza": 11,
      "Créditos El Roble": 5,
      "Comercial La Económica": 7,
    });
    expect(await cifra("SELECT count(*)::int AS total FROM payroll_deductions")).toBe(6);
    expect(await cifra("SELECT count(*)::int AS total FROM borrowers WHERE employee_code IS NOT NULL")).toBe(6);
    // Quienes piden crédito: Juan ya existía con sus dos ofertas y no se repite; María y Ana se crean con la suya.
    expect(await cifra("SELECT count(*)::int AS total FROM users WHERE role = 'APPLICANT'")).toBe(3);
    expect(await cifra("SELECT count(*)::int AS total FROM credit_offers")).toBe(4);
    expect(resumen.solicitantes.map((persona) => persona.nombre).sort()).toEqual(["Ana Rodríguez", "María López"]);
    // El dueño de un negocio reutilizado recibe una contraseña provisional nueva que sí sirve.
    const occidente = resumen.prestamistas.find((item) => item.negocio === "Financiera Occidente")!;
    const sesion = await services.login.execute({ login: occidente.correo, password: occidente.contrasenaProvisional });
    expect(sesion.user.email).toBe(occidente.correo);
    const ranking = await services.trustRanking.ranking({ limit: 20 });
    expect(ranking.entries.map((entry) => entry.name).sort()).toEqual(["Comercial La Económica", "Créditos El Roble", "Financiera Occidente", "Préstamos La Esperanza"]);
  }, 300_000);

  it("una segunda vez ya no encuentra nada por completar", async () => {
    expect(await partesPorCompletar(loQueYaEstabaEnPostgres(pool))).toEqual([]);
  });
});
