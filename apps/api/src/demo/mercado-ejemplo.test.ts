import { describe, expect, it } from "vitest";
import { MIN_OFFERS_FOR_ESTIMATE } from "@app/contracts";
import { PLATFORM_ORGANIZATION_ID } from "../shared/application/platform";
import { createMemoryServices } from "../testing/memory-services";
import { CORREO_DE_LA_CASA_COMERCIAL, cargarCatalogoDeEjemplo, cargarMercadoDeEjemplo, correosDe, type ParteDelMercado, quincenaAnterior, telefonosDe } from "./mercado-ejemplo";

async function cargar(partes?: ParteDelMercado[], conHistorial = false) {
  const system = createMemoryServices({ today: "2026-12-05", requireFunds: true });
  const admin = await system.services.createUser.execute({
    organizationId: PLATFORM_ORGANIZATION_ID,
    role: "PLATFORM_ADMIN",
    fullName: "Admin",
    email: "admin@plataforma.test",
    password: "una-clave-larga-123",
  });
  const deps = {
    admin: { organizationId: PLATFORM_ORGANIZATION_ID, actorId: admin.id },
    duenoDe: async (organizationId: string) => (await system.users.listByOrganization(organizationId)).find((user) => user.role === "OWNER")!.id,
    ...(conHistorial ? { reloj: system.harness.clock } : {}),
  };
  const resumen = await cargarMercadoDeEjemplo(system.services, deps, partes);
  return { system, resumen, deps };
}

async function duenoComercial(system: Awaited<ReturnType<typeof cargar>>["system"]) {
  for (const organization of await system.platform.listOrganizations()) {
    const owner = (await system.users.listByOrganization(organization.id)).find((user) => user.role === "OWNER" && user.email === CORREO_DE_LA_CASA_COMERCIAL);
    if (owner) return owner;
  }
  return null;
}

async function cuentaDe(system: Awaited<ReturnType<typeof cargar>>["system"], telefono: string) {
  const solicitantes = (await system.users.listByOrganization(PLATFORM_ORGANIZATION_ID)).filter((user) => user.role === "APPLICANT");
  return solicitantes.find((user) => user.phone === telefono.replaceAll("-", ""))!;
}

describe("mercado de ejemplo para la demostración", () => {
  it("deja cinco negocios verificados (cuatro con su oferta y la empresa), una solicitud pendiente y tres personas con su solicitud abierta", async () => {
    const { resumen } = await cargar();

    expect(resumen.prestamistas.map((prestamista) => [prestamista.negocio, prestamista.tipo])).toEqual([
      ["Financiera Occidente", "LENDER"],
      ["Préstamos La Esperanza", "LENDER"],
      ["Créditos El Roble", "LENDER"],
      ["Comercial La Económica", "COMMERCE"],
      ["Cooperativa Empleados Copán", "EMPLOYER"],
    ]);
    for (const prestamista of resumen.prestamistas) {
      expect(prestamista.contrasenaProvisional.length).toBeGreaterThanOrEqual(10);
    }
    for (const prestamista of resumen.prestamistas.filter((item) => item.tipo !== "EMPLOYER")) {
      expect(prestamista.oferta?.teaBp).toBeGreaterThan(0);
      expect(prestamista.oferta?.totalCents).toBeGreaterThan(0);
    }
    // La empresa no oferta en el mercado: le presta solo a su gente.
    expect(resumen.prestamistas.map((prestamista) => prestamista.oferta?.para ?? null)).toEqual(["Juan Pérez", "Juan Pérez", "Ana Rodríguez", "María López", null]);
    expect(resumen.solicitudPendiente).toBe("Inversiones Río Blanco");
    expect(resumen.solicitantes.map((persona) => persona.telefono)).toEqual(["9955-5001", "9955-5002", "9955-5003"]);
    // Las contraseñas se escriben en vivo: sin tildes ni espacios.
    expect(resumen.solicitantes.map((persona) => persona.contrasena.split("-")[0])).toEqual(["Juan", "Maria", "Ana"]);
    expect(resumen.solicitantes.every((persona) => /^[\x21-\x7e]+$/.test(persona.contrasena))).toBe(true);
  });

  it("Juan ve las dos ofertas ordenadas por costo real y los prestamistas ven su solicitud con su situación, sin datos personales", async () => {
    const { system, resumen } = await cargar();
    const juan = await cuentaDe(system, "9955-5001");

    const mias = await system.services.marketplaceQueries.myRequests({ organizationId: PLATFORM_ORGANIZATION_ID, actorId: juan.id });

    expect(mias).toHaveLength(1);
    expect(mias[0]!.status).toBe("OPEN");
    expect(mias[0]!.profile?.purposeCategory).toBe("BUSINESS");
    expect(mias[0]!.offers).toHaveLength(2);
    const [primera, segunda] = mias[0]!.offers;
    expect(primera!.aprBp).toBeLessThanOrEqual(segunda!.aprBp);
    // La tasa nominal más baja no es la más barata: por eso se compara por costo real.
    const deJuan = resumen.prestamistas.filter((prestamista) => prestamista.oferta?.para === "Juan Pérez");
    const masBaja = deJuan.reduce((a, b) => (a.oferta!.teaBp <= b.oferta!.teaBp ? a : b));
    expect(primera!.lenderName).toBe(masBaja.negocio);
  });

  it("María pide una refrigeradora: le ofrece la casa comercial, y ningún prestamista de dinero la ve", async () => {
    const { system } = await cargar();
    const maria = await cuentaDe(system, "9955-5002");

    const [solicitud] = await system.services.marketplaceQueries.myRequests({ organizationId: PLATFORM_ORGANIZATION_ID, actorId: maria.id });

    expect(solicitud).toMatchObject({ kind: "ITEM", itemDescription: "Refrigeradora de 14 pies", status: "OPEN" });
    expect(solicitud!.offers.map((oferta) => oferta.lenderName)).toEqual(["Comercial La Económica"]);
  });

  it("con las dos partes, la calculadora de la portada ya tiene ofertas reales de dinero en Copán", async () => {
    const { system } = await cargar();

    const cost = await system.services.marketCost.execute({ amountCents: 1_000_000, installments: 6, paymentFrequency: "MONTHLY", kind: "MONEY", department: "Copán" });

    expect(cost.sample).toBeGreaterThanOrEqual(MIN_OFFERS_FOR_ESTIMATE);
    expect(cost.totalToPay!.minCents).toBeLessThanOrEqual(cost.totalToPay!.medianCents);
    expect(cost.totalToPay!.medianCents).toBeLessThanOrEqual(cost.totalToPay!.maxCents);
  });

  it("si la base ya estaba, se puede cargar solo la ampliación", async () => {
    const { system, deps } = await cargar(["base"]);

    const ampliacion = await cargarMercadoDeEjemplo(system.services, deps, ["ampliacion"]);

    expect(ampliacion.prestamistas.map((prestamista) => prestamista.negocio)).toEqual(["Créditos El Roble", "Comercial La Económica"]);
    expect(ampliacion.solicitudPendiente).toBeNull();
    expect(ampliacion.solicitantes.map((persona) => persona.nombre)).toEqual(["María López", "Ana Rodríguez"]);
  });

  it("a una casa comercial cargada antes del catálogo se le agregan sus artículos y dos ventas, sin tocar lo demás", async () => {
    const { system } = await cargar();
    const owner = await duenoComercial(system);
    const context = { organizationId: owner!.organizationId, actorId: owner!.id };
    expect(await system.services.productCatalog.list(context)).toEqual([]);
    const reloj = system.harness.clock;

    await cargarCatalogoDeEjemplo(system.services, reloj, context);

    expect(reloj.date).toBe("2026-12-05");
    const productos = await system.services.productCatalog.list(context);
    expect(productos.map((producto) => producto.name)).toHaveLength(5);
    expect(productos.reduce((total, producto) => total + producto.salesCount, 0)).toBe(2);
    const ventas = await system.services.loanQueries.list(context);
    const entregada = ventas.find((loan) => loan.status === "ACTIVE")!;
    const porEntregar = ventas.find((loan) => loan.status === "PENDING_SIGNATURE")!;
    expect((await system.services.loanQueries.get(context, entregada.id)).sale?.deliveredOn).toBe("2026-11-20");
    expect((await system.services.loanQueries.get(context, porEntregar.id)).sale?.deliveredOn).toBeNull();
  });

  it("cada parte se reconoce por sus correos y teléfonos, sin repetirse entre partes", () => {
    const base = [...correosDe("base"), ...telefonosDe("base")];
    const ampliacion = [...correosDe("ampliacion"), ...telefonosDe("ampliacion")];
    expect(base.filter((dato) => ampliacion.includes(dato))).toEqual([]);
    expect(correosDe("base")).toContain("gerencia@financiera-occidente.com");
    expect(telefonosDe("ampliacion")).toEqual(["9955-5002", "9955-5003"]);
    expect(correosDe("empresa")).toEqual(["rrhh@cooperativa-copan.com"]);
    expect(telefonosDe("empresa")).toEqual([]);
  });

  it("no se puede cargar dos veces la misma parte", async () => {
    const { system, deps } = await cargar();

    await expect(cargarMercadoDeEjemplo(system.services, deps, ["ampliacion"])).rejects.toThrow();
  });

  it("la empresa tiene seis colaboradores con código, la planilla de la quincena anterior aplicada y la de hoy por aplicar", async () => {
    const { system, resumen } = await cargar(["empresa"], true);
    const empresa = resumen.prestamistas[0]!;
    expect(empresa).toMatchObject({ negocio: "Cooperativa Empleados Copán", tipo: "EMPLOYER", oferta: null, planilla: { colaboradores: 6, aplicada: "2026-11-30" } });
    expect(system.harness.clock.date).toBe("2026-12-05");
    const owner = await (async () => {
      for (const organization of await system.platform.listOrganizations()) {
        const found = (await system.users.listByOrganization(organization.id)).find((user) => user.role === "OWNER" && user.email === "rrhh@cooperativa-copan.com");
        if (found) return found;
      }
      return null;
    })();
    const context = { organizationId: owner!.organizationId, actorId: owner!.id };

    const aplicada = await system.services.payrollQueries.preview(context, "2026-11-30");
    expect(aplicada.rows.map((row) => row.employeeCode)).toEqual(["EMP-0101", "EMP-0102", "EMP-0103", "EMP-0104", "EMP-0105", "EMP-0106"]);
    expect(aplicada.rows.every((row) => row.applied && row.installments.join() === "1" && row.receiptFolio !== null)).toBe(true);
    expect(await system.services.payrollQueries.runs(context)).toEqual([expect.objectContaining({ payDate: "2026-11-30", count: 6 })]);
    // La próxima quincena tiene la segunda cuota de todos; el contrato lleva la cláusula de deducción.
    const siguiente = await system.services.payrollQueries.preview(context, "2026-12-15");
    expect(siguiente.rows.map((row) => [row.installments, row.applied])).toEqual(Array.from({ length: 6 }, () => [[2], false]));
    const contrato = await system.services.contractQueries.forLoan(context, siguiente.rows[0]!.loanId);
    expect(contrato.payrollDeduction).toEqual({ employeeCode: "EMP-0101" });
  });

  it("la quincena anterior es el 15 o el último día del mes", () => {
    expect(quincenaAnterior("2026-12-05")).toBe("2026-11-30");
    expect(quincenaAnterior("2026-12-15")).toBe("2026-11-30");
    expect(quincenaAnterior("2026-12-16")).toBe("2026-12-15");
    expect(quincenaAnterior("2027-01-10")).toBe("2026-12-31");
    expect(quincenaAnterior("2027-03-01")).toBe("2027-02-28");
  });
});
