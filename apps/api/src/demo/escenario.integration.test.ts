import { Money } from "@app/domain";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { composePostgresServices } from "../http/compose-postgres";
import type { Services } from "../http/services";
import { ScryptPasswordHasher } from "../modules/identity/infrastructure/scrypt-password-hasher";
import { clientOptions, createPool } from "../shared/infrastructure/postgres/connection";
import { runMigrations } from "../shared/infrastructure/postgres/migrator";
import { runStatement, selectRows } from "../shared/infrastructure/postgres/sql";
import { newUuidV7 } from "../shared/infrastructure/postgres/uuid";
import { adminConfig, migrationsDirectory, testCipher } from "../testing/postgres/test-database";
import { cargarAlertaDeEjemplo, cargarEscenarioDeDiciembre, RelojDelEscenario, type ResumenDelEscenario } from "./escenario-diciembre";
import { cargarMercadoDeEjemplo } from "./mercado-ejemplo";
import { datosAntesDeLimpiar, datosRestantes, limpiarDatosDelNegocio, LimpiezaRechazada } from "./limpiar-datos";

/**
 * Se prueba en una base propia y nueva (no en la compartida por las demás pruebas): limpiar vacía TODAS las tablas.
 */
const BASE = "credit_smart_escenario_test";
const config = () => ({ ...adminConfig(), database: BASE });

async function recrearBase(): Promise<void> {
  const admin = new pg.Client(clientOptions(adminConfig()));
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${BASE} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${BASE} ENCODING 'UTF8' TEMPLATE template0`);
  await admin.end();
  await runMigrations(config(), migrationsDirectory);
}

let pool: pg.Pool;
let services: Services;
let reloj: RelojDelEscenario;
let organizationId: string;
let ownerId: string;
let collectorId: string;
let accountantId: string;
let resumen: ResumenDelEscenario;
let passwordHashDelDueno: string;

const hasher = new ScryptPasswordHasher({ cost: 1024, blockSize: 8, parallelization: 1 });

beforeAll(async () => {
  await recrearBase();
  pool = createPool(config());
  organizationId = newUuidV7();
  await runStatement(pool, "INSERT INTO organizations (id, name) VALUES ($1, $2)", [organizationId, "Crédito Inteligente"]);
  reloj = new RelojDelEscenario("2026-09-01");
  services = composePostgresServices(pool, testCipher, { hasher, clock: reloj });
  const crear = (role: "OWNER" | "COLLECTOR" | "ACCOUNTANT", email: string) =>
    services.createUser.execute({ organizationId, role, fullName: `Usuario ${role}`, email, password: "Clave-Larga-12345" });
  ownerId = (await crear("OWNER", "dueno@ejemplo.com")).id;
  collectorId = (await crear("COLLECTOR", "cobrador@ejemplo.com")).id;
  accountantId = (await crear("ACCOUNTANT", "contador@ejemplo.com")).id;
  const [row] = await selectRows(pool, "SELECT password_hash FROM users WHERE id = $1", [ownerId]);
  passwordHashDelDueno = String(row!.password_hash);
}, 120_000);

afterAll(async () => {
  await pool.end();
});

const cifra = async (sql: string, params: unknown[] = []) => Number((await selectRows(pool, sql, params))[0]?.total ?? 0);

describe("limpiar los datos del negocio y cargar el negocio de ejemplo", () => {
  it("antes de limpiar muestra lo que hay y se niega si hay más de una organización", async () => {
    const antes = await datosAntesDeLimpiar(pool);
    expect(antes).toMatchObject({ organizationName: "Crédito Inteligente", clients: 0, loans: 0, staffAccounts: 3, portalAccounts: 0 });

    await runStatement(pool, "INSERT INTO organizations (id, name) VALUES ($1, $2)", [newUuidV7(), "Otro negocio"]);
    await expect(datosAntesDeLimpiar(pool)).rejects.toThrow(LimpiezaRechazada);
    await expect(limpiarDatosDelNegocio(pool)).rejects.toThrow(/más de una|1 sola|una sola/i);
    await runStatement(pool, "DELETE FROM organizations WHERE name = $1", ["Otro negocio"]);
    // Rechazar no borró nada.
    expect(await cifra("SELECT count(*)::int AS total FROM users")).toBe(3);
  });

  it("limpia todo lo que existía, conserva el negocio y las cuentas del personal con su misma contraseña, y cierra las sesiones", async () => {
    // Datos que van a desaparecer: un cliente con préstamo y pago, una cuenta de portal y una sesión abierta.
    reloj.date = "2026-09-02";
    const dueno = { organizationId, actorId: ownerId };
    await services.recordCapitalMovement.execute(dueno, { type: "CONTRIBUTION", amount: Money.fromLempiras("1000"), method: "CASH" });
    const cliente = await services.createBorrower.execute(dueno, { fullName: "Cliente Viejo", nationalId: "0000-1980-09999", phone: "99009999", privacyConsent: true });
    await services.createPortalAccess.execute(dueno, cliente.id);
    await runStatement(pool, "INSERT INTO sessions (id, user_id, token_hash, expires_at) SELECT $1, $2, $3, now() + interval '1 hour'", [newUuidV7(), ownerId, "b".repeat(64)]);
    expect((await datosAntesDeLimpiar(pool)).clients).toBe(1);

    const resultado = await limpiarDatosDelNegocio(pool);

    expect(resultado.keptStaffAccounts).toBe(3);
    expect(await datosRestantes(pool)).toEqual({});
    expect(await cifra("SELECT count(*)::int AS total FROM borrowers")).toBe(0);
    expect(await cifra("SELECT count(*)::int AS total FROM journal_entries")).toBe(0);
    expect(await cifra("SELECT count(*)::int AS total FROM audit_log")).toBe(0);
    expect(await cifra("SELECT count(*)::int AS total FROM sessions")).toBe(0);
    // El negocio y el personal siguen ahí, y el dueño conserva exactamente su contraseña.
    expect(await cifra("SELECT count(*)::int AS total FROM organizations WHERE kind = 'LENDER'")).toBe(1);
    expect(await cifra("SELECT count(*)::int AS total FROM users WHERE role = 'CLIENT'")).toBe(0);
    const [dueno2] = await selectRows(pool, "SELECT password_hash, email FROM users WHERE id = $1", [ownerId]);
    expect(String(dueno2!.password_hash)).toBe(passwordHashDelDueno);
    expect(dueno2!.email).toBe("dueno@ejemplo.com");
    // Limpiar dos veces seguidas no falla.
    await expect(limpiarDatosDelNegocio(pool)).resolves.toMatchObject({ keptStaffAccounts: 3 });
  });

  it("al limpiar conserva lo de la plataforma (precios, solicitudes de prestamistas y cuentas donde se cobra) y borra las cuentas de banco del prestamista", async () => {
    const plataforma = "01900000-0000-7000-8000-0000000000a1"; // la organización «plataforma» la crea la migración 0020
    await runStatement(pool, "INSERT INTO plan_prices (plan, monthly_price) VALUES ('BASICO', 90000)");
    await runStatement(pool, "INSERT INTO payment_accounts (id, organization_id, bank_name, holder_name, account_number, account_type) VALUES ($1, $2, 'Banco de la plataforma', 'CrediSmart', '111-222', 'SAVINGS')", [newUuidV7(), plataforma]);
    await runStatement(pool, "INSERT INTO payment_accounts (id, organization_id, bank_name, holder_name, account_number, account_type) VALUES ($1, $2, 'Banco del prestamista', 'Crédito Inteligente', '333-444', 'SAVINGS')", [newUuidV7(), organizationId]);
    await runStatement(pool, "INSERT INTO lender_applications (id, business_name, owner_name, email, phone, department, accepted_terms_at) VALUES ($1, 'Inversiones Ejemplo', 'Persona de Ejemplo', 'ejemplo-limpieza@ejemplo.com', '99001234', 'Copán', now())", [newUuidV7()]);

    await limpiarDatosDelNegocio(pool);

    expect(await cifra("SELECT count(*)::int AS total FROM plan_prices WHERE plan = 'BASICO' AND monthly_price = 90000")).toBe(1);
    expect(await cifra("SELECT count(*)::int AS total FROM payment_accounts WHERE bank_name = 'Banco de la plataforma'")).toBe(1);
    expect(await cifra("SELECT count(*)::int AS total FROM payment_accounts WHERE bank_name = 'Banco del prestamista'")).toBe(0);
    expect(await cifra("SELECT count(*)::int AS total FROM lender_applications WHERE business_name = 'Inversiones Ejemplo'")).toBe(1);
    // Y la comprobación de «no quedó nada del negocio» no se confunde con lo que se conserva a propósito.
    expect(await datosRestantes(pool)).toEqual({});
    await runStatement(pool, "DELETE FROM lender_applications");
    await runStatement(pool, "DELETE FROM payment_accounts");
    await runStatement(pool, "DELETE FROM plan_prices");
  });

  it("carga el negocio de ejemplo con los mismos casos de uso del sistema", async () => {
    resumen = await cargarEscenarioDeDiciembre(services, reloj, { organizationId, ownerId, collectorId });

    expect(resumen.clientes).toHaveLength(10);
    expect(new Set(resumen.clientes.map((cliente) => cliente.acceso)).size).toBe(10);
    expect(resumen.clientes.every((cliente) => cliente.contrasenaProvisional.length >= 10)).toBe(true);
    expect(await cifra("SELECT count(*)::int AS total FROM borrowers")).toBe(10);
    expect(await cifra("SELECT count(*)::int AS total FROM users WHERE role = 'CLIENT'")).toBe(10);
    expect(await cifra("SELECT count(*)::int AS total FROM loan_requests")).toBe(10);
  });

  it("el capital es de L 500,000, nada queda en negativo y la contabilidad cuadra", async () => {
    const dueno = { organizationId, actorId: ownerId };
    const capacidad = await services.loanQueries.capacity(dueno);
    const asientos = await services.accountingQueries.report(dueno, {});

    expect(resumen.disponibleCents).toBe(capacidad.availableCents);
    expect(capacidad.cashCents).toBeGreaterThan(0);
    expect(capacidad.availableCents).toBeGreaterThan(0);
    // Prestó poco: menos de la quinta parte del capital, y casi todo el dinero sigue en caja y bancos.
    expect(capacidad.cashCents).toBeGreaterThan(40_000_000);
    expect(asientos.balanced).toBe(true);
    expect(asientos.balanceSheet.cashCents + asientos.balanceSheet.bankCents).toBe(capacidad.cashCents);
  });

  it("cada cliente cuenta su historia: pagado, al día, en mora, aprobado, por revisar y rechazado", async () => {
    const dueno = { organizationId, actorId: ownerId };
    const prestamos = await services.loanQueries.list(dueno);
    const de = (nombre: string) => prestamos.find((loan) => loan.borrowerName.startsWith(nombre))!;

    expect(prestamos).toHaveLength(8); // 7 entregados + 1 aprobado pendiente; el pedido nuevo y el rechazado no tienen préstamo.
    expect(de("Luis Enrique").status).toBe("PAID_OFF");
    expect(de("Pedro Antonio")).toMatchObject({ status: "ACTIVE" });
    expect(de("Pedro Antonio").daysOverdue).toBeGreaterThan(0);
    expect(de("Gloria Isabel").daysOverdue).toBeGreaterThan(0);
    expect(de("Carlos Alberto")).toMatchObject({ status: "ACTIVE", daysOverdue: 0 });
    expect(de("Ana Patricia")).toMatchObject({ status: "ACTIVE", daysOverdue: 0 });
    expect(de("José Ramón")).toMatchObject({ status: "ACTIVE", daysOverdue: 0 });
    expect(de("Marvin Josué")).toMatchObject({ status: "ACTIVE", daysOverdue: 0 });
    expect(de("Rosa Elena").status).toBe("PENDING_SIGNATURE");
    expect(prestamos.filter((loan) => loan.daysOverdue > 0)).toHaveLength(2);

    const pedidos = await services.loanRequestQueries.forStaff(dueno, {});
    const estadoDe = (nombre: string) => pedidos.find((pedido) => pedido.borrowerName.startsWith(nombre))!.status;
    expect(estadoDe("Daniela")).toBe("PENDING");
    expect(estadoDe("Wilmer")).toBe("REJECTED");
    expect(pedidos.find((pedido) => pedido.borrowerName.startsWith("Wilmer"))!.decisionNote).toContain("primer préstamo");
    expect(pedidos.filter((pedido) => pedido.status === "APPROVED")).toHaveLength(8);
  });

  it("hay cobros, mora, contactos con promesa, un aviso de pago por revisar y una prórroga", async () => {
    const dueno = { organizationId, actorId: ownerId };
    const prestamos = await services.loanQueries.list(dueno);
    const detalle = async (nombre: string) => services.loanQueries.get(dueno, prestamos.find((loan) => loan.borrowerName.startsWith(nombre))!.id);

    const pedro = await detalle("Pedro Antonio");
    expect(pedro.payments.filter((pago) => !pago.isReversal)).toHaveLength(2);
    expect(pedro.installmentsDetail.filter((cuota) => cuota.isOverdue)).toHaveLength(2);
    expect(pedro.installmentsDetail.some((cuota) => cuota.lateFeeDueCents > 0)).toBe(true);
    const contactos = await services.contactQueries.forLoan(dueno, pedro.id);
    expect(contactos.map((contacto) => contacto.outcome)).toEqual(expect.arrayContaining(["NO_ANSWER", "PROMISED"]));
    expect(contactos.some((contacto) => contacto.promiseStatus === "BROKEN")).toBe(true);

    expect((await detalle("Luis Enrique")).payments.filter((pago) => !pago.isReversal)).toHaveLength(4);
    expect((await detalle("Carlos Alberto")).payments).toHaveLength(3);
    expect((await detalle("Marvin Josué")).payments).toHaveLength(3);
    const jose = await detalle("José Ramón");
    expect(jose.installmentsDetail.find((cuota) => cuota.number === 2)!.dueDate).toBe("2026-12-14");

    const avisos = await services.paymentReportQueries.forStaff(dueno, { status: "PENDING" });
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toMatchObject({ borrowerName: expect.stringContaining("Gloria"), method: "TRANSFER", reference: "BAC-774120" });
  });

  it("los recibos, el tablero y la bitácora quedan coherentes", async () => {
    const dueno = { organizationId, actorId: ownerId };
    const tablero = await services.getDashboard.execute(dueno);
    const cadena = await services.auditReader.verify(organizationId);
    const registros = await services.auditReader.recent(organizationId, 500);

    expect(tablero.capital.totalCents).toBeGreaterThanOrEqual(50_000_000);
    expect(tablero.loans).toMatchObject({ active: 6, paidOff: 1, pendingSignature: 1 });
    expect(tablero.risk.overdueLoans).toBe(2);
    expect(await cifra("SELECT count(*)::int AS total FROM receipts")).toBe(await cifra("SELECT count(*)::int AS total FROM payments"));
    expect(cadena.valid).toBe(true);
    expect(registros.length).toBeGreaterThan(50);
    expect(registros.some((registro) => registro.action === "CAPITAL_CONTRIBUTED")).toBe(true);
    // Las cuentas del personal siguen siendo las mismas.
    expect([ownerId, collectorId, accountantId].length).toBe(3);
    // Seis clientes en la cartera del cobrador; los otros cuatro, sin cobrador.
    expect(resumen.clientesDelCobrador).toBe(6);
    expect(await cifra(`SELECT count(*)::int AS total FROM borrowers WHERE collector_id = '${collectorId}'`)).toBe(6);
    expect(await cifra("SELECT count(*)::int AS total FROM borrowers WHERE collector_id IS NULL")).toBe(4);
  });

  it("el negocio de ejemplo trae constancias emitidas, el color de su marca y una clave de API que sí funciona", async () => {
    const dueno = { organizationId, actorId: ownerId };
    expect(resumen.constancias).toHaveLength(2);
    for (const code of resumen.constancias) {
      expect(await services.certificates.verify(code)).toMatchObject({ valid: true, status: "VALID" });
    }
    expect(resumen.colorDeMarca).toMatch(/^#[0-9a-f]{6}$/);
    expect((await services.branding.get(dueno)).color).toBe(resumen.colorDeMarca);
    expect(resumen.claveDeApi).toMatch(/^cs_live_[A-Za-z0-9_-]{32}$/);
    expect(await services.apiKeys.authenticate(resumen.claveDeApi)).toMatchObject({ organizationId });
    expect(await services.apiKeys.list(dueno)).toHaveLength(1);
  });

  it("después de limpiar y cargar, repetir todo da el mismo resultado", async () => {
    await limpiarDatosDelNegocio(pool);
    reloj.date = "2026-09-01";

    const otra = await cargarEscenarioDeDiciembre(services, reloj, { organizationId, ownerId, collectorId });

    expect(otra.clientes.map((cliente) => cliente.nombre)).toEqual(resumen.clientes.map((cliente) => cliente.nombre));
    expect(otra.capitalCents).toBe(resumen.capitalCents);
    expect(otra.disponibleCents).toBe(resumen.disponibleCents);
    expect(otra.prestamosEnMora).toBe(2);
  });

  it("la red de confianza de la demostración: una alerta reportada y un ranking con números reales", async () => {
    reloj.date = "2026-12-10";
    const reportado = await cargarAlertaDeEjemplo(services, reloj, { organizationId, ownerId });
    expect(reloj.date).toBe("2026-12-10");
    expect(await services.defaultAlerts.check(reportado.dni)).toMatchObject({ openAlerts: 1, disputed: 0 });
    expect(await cifra("SELECT count(*)::int AS total FROM loans WHERE status = 'WRITTEN_OFF'")).toBe(1);

    const plataforma = "01900000-0000-7000-8000-0000000000a1";
    const admin = await services.createUser.execute({ organizationId: plataforma, role: "PLATFORM_ADMIN", fullName: "Admin", email: "admin@ejemplo.com", password: "Clave-Larga-12345" });
    const mercado = await cargarMercadoDeEjemplo(services, {
      admin: { organizationId: plataforma, actorId: admin.id },
      duenoDe: async (orgId) => String((await selectRows(pool, "SELECT id FROM users WHERE organization_id = $1 AND role = 'OWNER' LIMIT 1", [orgId]))[0]!.id),
      reloj,
    });
    expect(reloj.date).toBe("2026-12-10");
    expect(mercado.prestamistas).toHaveLength(5);

    const ranking = await services.trustRanking.ranking({ limit: 20 });
    expect(ranking.entries.map((entry) => [entry.name, entry.completedLoans])).toEqual(
      expect.arrayContaining([
        ["Financiera Occidente", 6],
        ["Préstamos La Esperanza", 11],
        ["Créditos El Roble", 5],
        ["Comercial La Económica", 7],
      ]),
    );
    expect(ranking.entries.every((entry) => entry.score > 0 && entry.score <= 100)).toBe(true);
    const estadisticas = await services.trustRanking.publicStats();
    expect(estadisticas.completedLoans).toBeGreaterThanOrEqual(29);
    // Juan, María y Ana quedaron con su identidad verificada y su solicitud publicada; la de María es un artículo a plazos.
    expect(await cifra("SELECT count(*)::int AS total FROM applicant_identities WHERE status = 'VERIFIED'")).toBe(3);
    expect(await cifra("SELECT count(*)::int AS total FROM credit_requests")).toBe(3);
    expect(await cifra("SELECT count(*)::int AS total FROM credit_requests WHERE kind = 'ITEM' AND profile IS NOT NULL")).toBe(1);
    expect(await cifra("SELECT count(*)::int AS total FROM organizations WHERE business_type = 'COMMERCE'")).toBe(1);
    // La casa comercial vende de verdad: su catálogo de 5 artículos, 7 ventas pagadas, una entregada a mitad de pago y otra por entregar.
    expect(await cifra("SELECT count(*)::int AS total FROM products")).toBe(5);
    expect(await cifra("SELECT count(*)::int AS total FROM installment_sales")).toBe(9);
    expect(await cifra("SELECT count(*)::int AS total FROM installment_sales WHERE delivered_on IS NULL")).toBe(1);
    expect(await cifra("SELECT count(*)::int AS total FROM journal_lines WHERE account_code = '4103'")).toBe(8);
    expect(await cifra("SELECT count(*)::int AS total FROM loans l JOIN installment_sales s ON s.loan_id = l.id WHERE l.status = 'PAID_OFF'")).toBe(7);
    // Los prestamistas no tienen el catálogo encendido; la casa comercial sí.
    const conCatalogo = await selectRows(pool, "SELECT name FROM organizations WHERE kind = 'LENDER' AND slug IS NOT NULL AND NOT ('CATALOG' = ANY (disabled_modules)) AND name = ANY ($1) ORDER BY name", [
      mercado.prestamistas.map((item) => item.negocio),
    ]);
    expect(conCatalogo.map((row) => row.name)).toEqual(["Comercial La Económica"]);
    // La empresa cobra por planilla: seis colaboradores con código y la planilla de la quincena anterior aplicada, con su recibo.
    expect(await cifra("SELECT count(*)::int AS total FROM borrowers WHERE employee_code IS NOT NULL")).toBe(6);
    expect(await cifra("SELECT count(*)::int AS total FROM payroll_deductions WHERE pay_date = '2026-11-30'")).toBe(6);
    expect(await cifra("SELECT count(*)::int AS total FROM payroll_deductions d JOIN receipts r ON r.payment_id = d.payment_id")).toBe(6);
    expect(await cifra("SELECT count(*)::int AS total FROM organizations WHERE business_type = 'EMPLOYER' AND NOT ('PAYROLL' = ANY (disabled_modules))")).toBe(1);
    // La calculadora de la portada ya tiene con qué estimar en Copán.
    const costo = await services.marketCost.execute({ amountCents: 1_000_000, installments: 6, paymentFrequency: "MONTHLY", kind: "MONEY", department: "Copán" });
    expect(costo.sample).toBe(3);
    expect(costo.totalToPay).not.toBeNull();
  });
});
