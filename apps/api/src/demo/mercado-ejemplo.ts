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
  /**
   * Reloj que se mueve a mano (el mismo con el que se armaron los servicios). Si viene, cada prestamista trae su historial desde
   * septiembre: créditos ya pagados completos, con sus cobros en cada fecha. Así el ranking tiene números de verdad que mostrar.
   */
  reloj?: { date: string };
}

/** Cuántos créditos pagados completos trae cada prestamista del ejemplo (en el mismo orden que PRESTAMISTAS). */
const CREDITOS_PAGADOS = [6, 11] as const;
/** DNI ficticio de quien pide el crédito en el ejemplo (formato válido, número inventado). */
export const DNI_DEL_SOLICITANTE = "0000-1990-05001";
/** Una imagen PNG de 1 × 1 píxel: hace de foto del DNI y de selfie en el ejemplo (la plataforma la «revisa» en vivo). */
const FOTO_DE_EJEMPLO = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

const sumarDias = (fecha: string, dias: number) => new Date(Date.parse(`${fecha}T12:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10);

/**
 * Historial de un prestamista del ejemplo: N clientes ficticios con un préstamo de 4 cuotas semanales, cada cuota cobrada el día que
 * vence. Todo pasa por los casos de uso del sistema (recibos, contabilidad y bitácora coherentes).
 */
async function cargarHistorial(services: Services, reloj: { date: string }, context: RequestContext, prestamista: number, creditos: number): Promise<void> {
  for (let i = 0; i < creditos; i += 1) {
    const inicio = sumarDias("2026-09-02", i * 6);
    reloj.date = inicio;
    const numero = String(prestamista * 100 + i + 1).padStart(5, "0");
    const borrower = await services.createBorrower.execute(context, {
      fullName: `Cliente de ejemplo ${numero}`,
      nationalId: `0000-1985-${numero}`,
      phone: `98${numero.slice(-2)}${String(prestamista).padStart(2, "0")}${String(i).padStart(2, "0")}`,
      privacyConsent: true,
    });
    const loan = await services.approveLoan.execute(context, {
      borrowerId: borrower.id,
      terms: { principal: Money.fromLempiras("3000"), rateBp: 400, ratePeriod: "MONTHLY", paymentFrequency: "WEEKLY", installments: 4, interestMethod: "FLAT", startDate: inicio },
      lateFee: { type: "NONE" },
      graceDays: 2,
    });
    await services.disburseLoan.execute(context, { loanId: loan.id, method: "CASH" });
    for (let cuota = 1; cuota <= 4; cuota += 1) {
      reloj.date = sumarDias(inicio, cuota * 7);
      const detalle = await services.loanQueries.get(context, loan.id);
      const fila = detalle.installmentsDetail.find((item) => item.number === cuota)!;
      await services.registerPayment.execute(context, {
        loanId: loan.id,
        amount: Money.fromCents(fila.outstandingCents),
        method: "CASH",
        receivedOn: reloj.date,
        idempotencyKey: `mercado-${detalle.code}-${prestamista}-${cuota}`,
      });
    }
  }
}

export async function cargarMercadoDeEjemplo(services: Services, deps: DependenciasDelMercado): Promise<ResumenDelMercado> {
  const prestamistas: PrestamistaDeEjemplo[] = [];
  const ofertas: Array<{ context: RequestContext; body: CreditOfferRequest; resumen: PrestamistaDeEjemplo }> = [];

  const hoy = deps.reloj?.date;
  for (const [indice, plan] of PRESTAMISTAS.entries()) {
    if (deps.reloj) deps.reloj.date = "2026-09-01";
    const { id } = await services.submitLenderApplication.execute(plan.aplicacion);
    const verificado = await services.verifyLenderApplication.execute(deps.admin, id);
    const context = { organizationId: verificado.organizationId, actorId: await deps.duenoDe(verificado.organizationId) };
    // Capital propio para poder prestar (si no, no podría atender a quien lo elija).
    await services.recordCapitalMovement.execute(context, { type: "CONTRIBUTION", amount: Money.fromLempiras(plan.capitalLempiras), method: "CASH" });
    if (deps.reloj && hoy) {
      await cargarHistorial(services, deps.reloj, context, indice + 1, CREDITOS_PAGADOS[indice] ?? 5);
      deps.reloj.date = hoy;
    }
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
  const contextoDelSolicitante = { organizationId: PLATFORM_ORGANIZATION_ID, actorId: solicitante.id };
  // Para publicar hace falta la identidad: la envía y la plataforma la verifica.
  await services.applicantIdentities.submit(contextoDelSolicitante, { nationalId: DNI_DEL_SOLICITANTE, documentPhotoBase64: FOTO_DE_EJEMPLO, selfiePhotoBase64: FOTO_DE_EJEMPLO, consent: true });
  await services.applicantIdentities.review(deps.admin, solicitante.id, { decision: "VERIFIED" });
  const solicitudId = (await services.publishCreditRequest.execute(contextoDelSolicitante, SOLICITUD)).id;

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

