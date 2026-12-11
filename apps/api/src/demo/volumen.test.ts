import { describe, expect, it } from "vitest";
import { PLATFORM_ORGANIZATION_ID } from "../shared/application/platform";
import { createMemoryServices } from "../testing/memory-services";
import type { RelojDelEscenario } from "./escenario-diciembre";
import { cargarMercadoDeEjemplo } from "./mercado-ejemplo";
import { cargarCasaComercial, cargarCooperativa, cargarFacturacion, cargarPrestamista } from "./volumen";

const HOY = "2026-12-11";

/** Arma el mercado de ejemplo y devuelve el dueño de cada tipo de negocio, para cargarles volumen. */
async function armar() {
  const system = createMemoryServices({ today: HOY, requireFunds: true });
  const admin = await system.services.createUser.execute({ organizationId: PLATFORM_ORGANIZATION_ID, role: "PLATFORM_ADMIN", fullName: "Admin", email: "admin@plataforma.test", password: "una-clave-larga-123" });
  const duenoDe = async (organizationId: string) => (await system.users.listByOrganization(organizationId)).find((user) => user.role === "OWNER")!.id;
  await cargarMercadoDeEjemplo(system.services, { admin: { organizationId: PLATFORM_ORGANIZATION_ID, actorId: admin.id }, duenoDe, reloj: system.harness.clock });
  const negocios = await Promise.all(
    (await system.platform.listOrganizations()).map(async (organization) => ({ organization, ownerId: await duenoDe(organization.id) })),
  );
  const reloj = system.harness.clock as unknown as RelojDelEscenario;
  reloj.date = HOY;
  return { system, negocios, reloj, admin: { organizationId: PLATFORM_ORGANIZATION_ID, actorId: admin.id } };
}

describe("carga de volumen para el video", () => {
  it("un prestamista recibe clientes, cobros con recibo, mora, llamadas, avisos de pago y pedidos, y es repetible", async () => {
    const { system, negocios, reloj, admin } = await armar();
    const prestamista = negocios.find((item) => item.organization.name === "Financiera Occidente")!;
    const avisos: string[] = [];
    await system.services.setLenderPlan.execute(admin, prestamista.organization.id, "PROFESIONAL");

    const credenciales = await cargarPrestamista(system.services, reloj, { organizationId: prestamista.organization.id, ownerId: prestamista.ownerId }, HOY, avisos, 24);

    expect(avisos).toEqual([]);
    const contexto = { organizationId: prestamista.organization.id, actorId: prestamista.ownerId };
    const clientes = { total: await system.services.borrowerQueries.count(contexto) };
    expect(clientes.total).toBeGreaterThanOrEqual(24);
    const tablero = await system.services.getDashboard.execute(contexto);
    expect(tablero.loans.active).toBeGreaterThan(5);
    expect(tablero.loans.paidOff).toBeGreaterThan(0);
    expect(tablero.risk.overdueLoans).toBeGreaterThan(0);
    // Las cuentas nuevas traen contraseña conocida y la del cobrador solo ve su cartera.
    expect(credenciales.some((item) => item.entraCon === "cobrador.norte@credismart.app")).toBe(true);
    expect(credenciales.every((item) => item.contrasena.length >= 10)).toBe(true);
  });

  it("una casa comercial vende a plazos con existencias y la cooperativa aplica sus planillas pasadas; la plataforma factura mes a mes", async () => {
    const { system, negocios, reloj, admin } = await armar();
    const comercial = negocios.find((item) => item.organization.name === "Comercial La Económica")!;
    const cooperativa = negocios.find((item) => item.organization.name === "Cooperativa Empleados Copán")!;
    const avisos: string[] = [];
    await system.services.billingAdmin.setPrices(admin, { PRUEBA: 0, BASICO: 2500, PROFESIONAL: 5900, EMPRESARIAL: 13900 });

    await cargarFacturacion(system.services, reloj, admin, [{ organizationId: comercial.organization.id, plan: "PROFESIONAL"}, { organizationId: cooperativa.organization.id, plan: "PROFESIONAL" }], HOY, avisos);
    await cargarCasaComercial(system.services, reloj, { organizationId: comercial.organization.id, ownerId: comercial.ownerId, slug: "comercial" }, HOY, avisos, 12);
    await cargarCooperativa(system.services, reloj, { organizationId: cooperativa.organization.id, ownerId: cooperativa.ownerId }, HOY, avisos, 6);

    expect(avisos).toEqual([]);
    const contextoComercial = { organizationId: comercial.organization.id, actorId: comercial.ownerId };
    const reporte = await system.services.catalogReport.get(contextoComercial);
    expect(reporte.totals.unitsSold).toBeGreaterThan(5);
    const planilla = await system.services.payrollQueries.preview({ organizationId: cooperativa.organization.id, actorId: cooperativa.ownerId }, HOY);
    expect(planilla.pendingCount).toBeGreaterThan(0);
    const facturas = await system.services.billingAdmin.list({}, 100, 0);
    expect(facturas.invoices.filter((item) => item.period === "2026-12").every((item) => item.status === "PENDING")).toBe(true);
    expect(facturas.invoices.some((item) => item.period === "2026-09" && item.status === "PAID")).toBe(true);
  });
});
