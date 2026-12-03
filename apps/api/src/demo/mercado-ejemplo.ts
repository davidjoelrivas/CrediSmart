import { randomBytes } from "node:crypto";
import { Money } from "@app/domain";
import type { CreditOfferRequest, CreditRequestRequest, LenderApplicationRequest } from "@app/contracts";
import type { Services } from "../http/services";
import type { RequestContext } from "../shared/application/ports";
import { PLATFORM_ORGANIZATION_ID } from "../shared/application/platform";

/**
 * Carga el mercado de ofertas para la demostración, usando los mismos casos de uso que usa el sistema (nada se inserta «a mano»):
 * dos prestamistas del piloto que pasan por la verificación de la plataforma, una solicitud que sigue pendiente de revisión,
 * una persona que pide un crédito y las ofertas de esos dos prestamistas. NO elige ninguna oferta ni responde por Crédito Inteligente:
 * eso se hace en vivo, durante la presentación.
 */

export interface PrestamistaDeEjemplo {
  negocio: string;
  slug: string;
  correo: string;
  contrasenaProvisional: string;
  oferta: { tasa: string; teaBp: number; totalCents: number };
}

export interface ResumenDelMercado {
  prestamistas: PrestamistaDeEjemplo[];
  solicitudPendiente: string;
  solicitante: { nombre: string; telefono: string; contrasena: string };
  solicitudId: string;
}

const APLICACION_BASE = { acceptTerms: true, portfolioSize: "11 a 50 préstamos" } as const;

/** Correos de las solicitudes que carga el ejemplo: sirven para saber si ya se cargó. */
export const CORREOS_DEL_EJEMPLO = ["gerencia@financiera-occidente.com", "contacto@prestamos-esperanza.com", "gerencia@inversiones-rioblanco.com"] as const;
export const TELEFONO_DEL_SOLICITANTE = "9955-5001";

const PRESTAMISTAS: Array<{ aplicacion: LenderApplicationRequest; capitalLempiras: string; oferta: CreditOfferRequest; tasa: string }> = [
  {
    aplicacion: {
      ...APLICACION_BASE,
      businessName: "Financiera Occidente",
      ownerName: "Marta Elena Cruz",
      email: CORREOS_DEL_EJEMPLO[0],
      phone: "9955-1001",
      rtn: "05011980123457",
      department: "Copán",
      municipality: "Santa Rita",
    },
    capitalLempiras: "250000",
    // Tasa «baja» pero sobre el monto original: parece barata y el sistema muestra que no lo es tanto.
    oferta: { rateBp: 350, ratePeriod: "MONTHLY", interestMethod: "FLAT", installments: 6, paymentFrequency: "BIWEEKLY", requirements: "DNI y recibo de agua o luz" },
    tasa: "3.5 % mensual sobre el monto",
  },
  {
    aplicacion: {
      ...APLICACION_BASE,
      businessName: "Préstamos La Esperanza",
      ownerName: "Roberto Alvarado",
      email: CORREOS_DEL_EJEMPLO[1],
      phone: "9955-1002",
      rtn: "05011975654321",
      department: "Copán",
      municipality: "Copán Ruinas",
    },
    capitalLempiras: "180000",
    // Tasa más alta, pero sobre saldo: al final puede costar menos.
    oferta: { rateBp: 500, ratePeriod: "MONTHLY", interestMethod: "DECLINING", installments: 6, paymentFrequency: "BIWEEKLY", requirements: "DNI y una referencia personal" },
    tasa: "5 % mensual sobre saldo",
  },
];

const PENDIENTE: LenderApplicationRequest = {
  ...APLICACION_BASE,
  portfolioSize: "1 a 10 préstamos",
  businessName: "Inversiones Río Blanco",
  ownerName: "Karla Mejía",
  email: CORREOS_DEL_EJEMPLO[2],
  phone: "9955-1003",
  department: "Santa Bárbara",
  municipality: "Santa Bárbara",
};

const SOLICITUD: CreditRequestRequest = {
  amountCents: 1_500_000,
  installments: 6,
  paymentFrequency: "BIWEEKLY",
  purpose: "Capital de trabajo para mi pulpería",
  department: "Copán",
  municipality: "Santa Rita",
  consent: true,
};

export interface DependenciasDelMercado {
  /** Cuenta de administrador de plataforma que verifica a los prestamistas. */
  admin: RequestContext;
  /** Dueño de un negocio recién verificado (para actuar en su nombre). */
  duenoDe: (organizationId: string) => Promise<string>;
}

export async function cargarMercadoDeEjemplo(services: Services, deps: DependenciasDelMercado): Promise<ResumenDelMercado> {
  const prestamistas: PrestamistaDeEjemplo[] = [];
  const ofertas: Array<{ context: RequestContext; body: CreditOfferRequest; resumen: PrestamistaDeEjemplo }> = [];

  for (const plan of PRESTAMISTAS) {
    const { id } = await services.submitLenderApplication.execute(plan.aplicacion);
    const verificado = await services.verifyLenderApplication.execute(deps.admin, id);
    const context = { organizationId: verificado.organizationId, actorId: await deps.duenoDe(verificado.organizationId) };
    // Capital propio para poder prestar (si no, no podría atender a quien lo elija).
    await services.recordCapitalMovement.execute(context, { type: "CONTRIBUTION", amount: Money.fromLempiras(plan.capitalLempiras), method: "CASH" });
    const resumen: PrestamistaDeEjemplo = {
      negocio: plan.aplicacion.businessName,
      slug: verificado.slug,
      correo: verificado.ownerEmail,
      contrasenaProvisional: verificado.temporaryPassword,
      oferta: { tasa: plan.tasa, teaBp: 0, totalCents: 0 },
    };
    prestamistas.push(resumen);
    ofertas.push({ context, body: plan.oferta, resumen });
  }

  // Queda pendiente: así la bandeja de la plataforma tiene algo por revisar durante la demostración.
  await services.submitLenderApplication.execute(PENDIENTE);

  // La persona que pide el crédito.
  const contrasena = `Juan-${randomBytes(6).toString("base64url")}`;
  const solicitante = await services.registerApplicant.execute({ fullName: "Juan Pérez", phone: TELEFONO_DEL_SOLICITANTE, password: contrasena, acceptTerms: true });
  const solicitudId = (await services.publishCreditRequest.execute({ organizationId: PLATFORM_ORGANIZATION_ID, actorId: solicitante.id }, SOLICITUD)).id;

  for (const item of ofertas) {
    const oferta = await services.submitOffer.execute(item.context, solicitudId, item.body);
    item.resumen.oferta.teaBp = oferta.aprBp;
    item.resumen.oferta.totalCents = oferta.totalToPayCents;
  }

  return {
    prestamistas,
    solicitudPendiente: PENDIENTE.businessName,
    solicitante: { nombre: "Juan Pérez", telefono: TELEFONO_DEL_SOLICITANTE, contrasena },
    solicitudId,
  };
}

