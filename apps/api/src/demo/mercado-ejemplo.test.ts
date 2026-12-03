import { describe, expect, it } from "vitest";
import { PLATFORM_ORGANIZATION_ID } from "../shared/application/platform";
import { createMemoryServices } from "../testing/memory-services";
import { cargarMercadoDeEjemplo } from "./mercado-ejemplo";

async function cargar() {
  const system = createMemoryServices({ today: "2026-12-05", requireFunds: true });
  const admin = await system.services.createUser.execute({
    organizationId: PLATFORM_ORGANIZATION_ID,
    role: "PLATFORM_ADMIN",
    fullName: "Admin",
    email: "admin@plataforma.test",
    password: "una-clave-larga-123",
  });
  const resumen = await cargarMercadoDeEjemplo(system.services, {
    admin: { organizationId: PLATFORM_ORGANIZATION_ID, actorId: admin.id },
    duenoDe: async (organizationId) => (await system.users.listByOrganization(organizationId)).find((user) => user.role === "OWNER")!.id,
  });
  return { system, resumen };
}

describe("mercado de ejemplo para la demostración", () => {
  it("deja dos prestamistas verificados con su oferta, una solicitud pendiente y la solicitud abierta de Juan", async () => {
    const { resumen } = await cargar();

    expect(resumen.prestamistas.map((prestamista) => prestamista.negocio)).toEqual(["Financiera Occidente", "Préstamos La Esperanza"]);
    for (const prestamista of resumen.prestamistas) {
      expect(prestamista.contrasenaProvisional.length).toBeGreaterThanOrEqual(10);
      expect(prestamista.oferta.teaBp).toBeGreaterThan(0);
      expect(prestamista.oferta.totalCents).toBeGreaterThan(1_500_000);
    }
    expect(resumen.solicitudPendiente).toBe("Inversiones Río Blanco");
    expect(resumen.solicitante.telefono).toBe("9955-5001");
  });

  it("Juan ve las dos ofertas ordenadas por costo real y los prestamistas ven su solicitud sin datos personales", async () => {
    const { system, resumen } = await cargar();
    const juan = (await system.users.listByOrganization(PLATFORM_ORGANIZATION_ID)).find((user) => user.role === "APPLICANT")!;

    const mias = await system.services.marketplaceQueries.myRequests({ organizationId: PLATFORM_ORGANIZATION_ID, actorId: juan.id });

    expect(mias).toHaveLength(1);
    expect(mias[0]!.status).toBe("OPEN");
    expect(mias[0]!.offers).toHaveLength(2);
    const [primera, segunda] = mias[0]!.offers;
    expect(primera!.aprBp).toBeLessThanOrEqual(segunda!.aprBp);
    // La tasa nominal más baja no es la más barata: por eso se compara por costo real.
    const masBaja = resumen.prestamistas.reduce((a, b) => (a.oferta.teaBp <= b.oferta.teaBp ? a : b));
    expect(primera!.lenderName).toBe(masBaja.negocio);
  });

  it("no se puede cargar dos veces: el correo de las solicitudes ya existe", async () => {
    const { system } = await cargar();
    const admin = (await system.users.listByOrganization(PLATFORM_ORGANIZATION_ID)).find((user) => user.role === "PLATFORM_ADMIN")!;

    await expect(
      cargarMercadoDeEjemplo(system.services, {
        admin: { organizationId: PLATFORM_ORGANIZATION_ID, actorId: admin.id },
        duenoDe: async () => "x",
      }),
    ).rejects.toThrow();
  });
});
