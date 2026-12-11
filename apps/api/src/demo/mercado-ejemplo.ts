import { randomBytes } from "node:crypto";
import { Money } from "@app/domain";
import type { ApplicantProfile, BusinessType, CreditOfferRequest, CreditRequestRequest, LenderApplicationRequest, LenderPlan, ProductView } from "@app/contracts";
import type { Services } from "../http/services";
import type { RequestContext } from "../shared/application/ports";
import { PLATFORM_ORGANIZATION_ID } from "../shared/application/platform";

/**
 * Carga el mercado de ofertas para la demostración, usando los mismos casos de uso que usa el sistema (nada se inserta «a mano»).
 * Viene en dos partes, para poder agregar la segunda en una base donde la primera ya se cargó:
 *  - BASE: dos prestamistas de Copán verificados, una solicitud de acceso pendiente, Juan Pérez pidiendo dinero y las dos ofertas.
 *  - AMPLIACIÓN: otro prestamista y una casa comercial de Copán, María López pidiendo una refrigeradora a plazos (la oferta es de la
 *    casa comercial) y Ana Rodríguez pidiendo dinero (la oferta es del prestamista nuevo). Con esto hay tres ofertas reales de dinero
 *    en Copán, lo mínimo para que la calculadora de la portada muestre cuánto cuesta un crédito.
 *  - EMPRESA: la Cooperativa Empleados Copán, que presta a sus colaboradores y les cobra por planilla: seis colaboradores con su
 *    código de empleado y su crédito de cuotas quincenales, y la planilla de la quincena anterior ya aplicada (con sus recibos).
 * NO elige ninguna oferta ni responde por Crédito Inteligente: eso se hace en vivo, durante la presentación.
 */

export type ParteDelMercado = "base" | "ampliacion" | "empresa";
export const PARTES_DEL_MERCADO: readonly ParteDelMercado[] = ["base", "ampliacion", "empresa"];

export interface PrestamistaDeEjemplo {
  negocio: string;
  tipo: BusinessType;
  slug: string;
  correo: string;
  contrasenaProvisional: string;
  creditosPagados: number;
  /** La oferta que hizo en el mercado; null si no oferta (la empresa le presta solo a su gente). */
  oferta: { para: string; tasa: string; teaBp: number; totalCents: number } | null;
  /** Solo la empresa: cuántos colaboradores tienen crédito y qué planilla quedó aplicada. */
  planilla: { colaboradores: number; aplicada: string } | null;
}

export interface SolicitanteDeEjemplo {
  nombre: string;
  telefono: string;
  contrasena: string;
  solicitudId: string;
  /** Lo que pide, en palabras («L 15,000 en 6 cuotas quincenales»). */
  pide: string;
}

export interface ResumenDelMercado {
  partes: ParteDelMercado[];
  prestamistas: PrestamistaDeEjemplo[];
  solicitudPendiente: string | null;
  solicitantes: SolicitanteDeEjemplo[];
}

interface PlanDePrestamista {
  aplicacion: LenderApplicationRequest;
  capitalLempiras: string;
  creditosPagados: number;
  /** Número fijo de cada prestamista del ejemplo: los clientes de su historial llevan DNI y teléfono únicos gracias a él. */
  numero: number;
  /** El plan que le pone la plataforma; sin esto queda en el de prueba (hasta 3 créditos abiertos). */
  plan?: LenderPlan;
  /** Clave del solicitante a quien le ofrece, su oferta y la tasa en palabras. La empresa no oferta en el mercado. */
  ofrece: { a: string; oferta: CreditOfferRequest; tasa: string } | null;
}

interface PlanDeSolicitante {
  clave: string;
  nombre: string;
  telefono: string;
  dni: string;
  solicitud: CreditRequestRequest;
  pide: string;
}

export interface Parte {
  prestamistas: PlanDePrestamista[];
  pendiente: LenderApplicationRequest | null;
  solicitantes: PlanDeSolicitante[];
}

const APLICACION_BASE = { acceptTerms: true, portfolioSize: "11 a 50 préstamos" } as const;

const PERFIL_DE_JUAN: ApplicantProfile = {
  purposeCategory: "BUSINESS",
  employment: "BUSINESS_OWNER",
  tenure: "OVER_3Y",
  incomeRange: "15K_30K",
  hasOtherDebts: false,
  otherDebtsMonthlyCents: null,
  dependents: 2,
  canProvideGuarantor: true,
};

const PERFIL_DE_MARIA: ApplicantProfile = {
  purposeCategory: "HOME",
  employment: "EMPLOYEE",
  tenure: "1_TO_3Y",
  incomeRange: "8K_15K",
  hasOtherDebts: true,
  otherDebtsMonthlyCents: 80_000,
  dependents: 3,
  canProvideGuarantor: false,
};

const PERFIL_DE_ANA: ApplicantProfile = {
  purposeCategory: "HEALTH",
  employment: "SELF_EMPLOYED",
  tenure: "OVER_3Y",
  incomeRange: "8K_15K",
  hasOtherDebts: false,
  otherDebtsMonthlyCents: null,
  dependents: 1,
  canProvideGuarantor: true,
};

export const PARTES: Record<ParteDelMercado, Parte> = {
  base: {
    prestamistas: [
      {
        aplicacion: {
          ...APLICACION_BASE,
          businessName: "Financiera Occidente",
          ownerName: "Marta Elena Cruz",
          email: "gerencia@financiera-occidente.com",
          phone: "9955-1001",
          rtn: "05011980123457",
          department: "Copán",
          municipality: "Santa Rita",
          businessType: "LENDER",
        },
        capitalLempiras: "250000",
        creditosPagados: 6,
        numero: 1,
        // Tasa «baja» pero sobre el monto original: parece barata y el sistema muestra que no lo es tanto.
        ofrece: { a: "juan", oferta: { rateBp: 350, ratePeriod: "MONTHLY", interestMethod: "FLAT", installments: 6, paymentFrequency: "BIWEEKLY", requirements: "DNI y recibo de agua o luz" }, tasa: "3.5 % mensual sobre el monto" },
      },
      {
        aplicacion: {
          ...APLICACION_BASE,
          businessName: "Préstamos La Esperanza",
          ownerName: "Roberto Alvarado",
          email: "contacto@prestamos-esperanza.com",
          phone: "9955-1002",
          rtn: "05011975654321",
          department: "Copán",
          municipality: "Copán Ruinas",
          businessType: "LENDER",
        },
        capitalLempiras: "180000",
        creditosPagados: 11,
        numero: 2,
        // Tasa más alta, pero sobre saldo: al final puede costar menos.
        ofrece: { a: "juan", oferta: { rateBp: 500, ratePeriod: "MONTHLY", interestMethod: "DECLINING", installments: 6, paymentFrequency: "BIWEEKLY", requirements: "DNI y una referencia personal" }, tasa: "5 % mensual sobre saldo" },
      },
    ],
    pendiente: {
      ...APLICACION_BASE,
      portfolioSize: "1 a 10 préstamos",
      businessName: "Inversiones Río Blanco",
      ownerName: "Karla Mejía",
      email: "gerencia@inversiones-rioblanco.com",
      phone: "9955-1003",
      department: "Santa Bárbara",
      municipality: "Santa Bárbara",
    },
    solicitantes: [
      {
        clave: "juan",
        nombre: "Juan Pérez",
        telefono: "9955-5001",
        dni: "0000-1990-05001",
        pide: "L 15,000 en 6 cuotas quincenales, para su pulpería",
        solicitud: {
          kind: "MONEY",
          amountCents: 1_500_000,
          installments: 6,
          paymentFrequency: "BIWEEKLY",
          purpose: "Capital de trabajo para mi pulpería",
          profile: PERFIL_DE_JUAN,
          department: "Copán",
          municipality: "Santa Rita",
          consent: true,
        },
      },
    ],
  },
  ampliacion: {
    prestamistas: [
      {
        aplicacion: {
          ...APLICACION_BASE,
          businessName: "Créditos El Roble",
          ownerName: "Juan Carlos Paz",
          email: "gerencia@creditos-elroble.com",
          phone: "9955-1004",
          rtn: "04011982246810",
          department: "Copán",
          municipality: "Santa Rosa de Copán",
          businessType: "LENDER",
        },
        capitalLempiras: "200000",
        creditosPagados: 5,
        numero: 3,
        ofrece: { a: "ana", oferta: { rateBp: 400, ratePeriod: "MONTHLY", interestMethod: "DECLINING", installments: 4, paymentFrequency: "MONTHLY", requirements: "DNI y recibo de luz" }, tasa: "4 % mensual sobre saldo" },
      },
      {
        aplicacion: {
          ...APLICACION_BASE,
          businessName: "Comercial La Económica",
          ownerName: "Sandra Ramos",
          email: "ventas@comercial-laeconomica.com",
          phone: "9955-1005",
          rtn: "04011978135790",
          department: "Copán",
          municipality: "Santa Rosa de Copán",
          businessType: "COMMERCE",
        },
        capitalLempiras: "300000",
        creditosPagados: 7,
        numero: 4,
        ofrece: {
          a: "maria",
          oferta: {
            rateBp: 250,
            ratePeriod: "MONTHLY",
            interestMethod: "FLAT",
            installments: 12,
            paymentFrequency: "MONTHLY",
            requirements: "DNI y recibo de luz. Entrega a domicilio en Santa Rosa de Copán",
          },
          tasa: "2.5 % mensual sobre el precio",
        },
      },
    ],
    pendiente: null,
    solicitantes: [
      {
        clave: "maria",
        nombre: "María López",
        telefono: "9955-5002",
        dni: "0000-1992-05002",
        pide: "una refrigeradora de L 18,000 en 12 cuotas mensuales",
        solicitud: {
          kind: "ITEM",
          itemDescription: "Refrigeradora de 14 pies",
          amountCents: 1_800_000,
          installments: 12,
          paymentFrequency: "MONTHLY",
          purpose: "La de la casa ya no enfría",
          profile: PERFIL_DE_MARIA,
          department: "Copán",
          municipality: "Santa Rosa de Copán",
          consent: true,
        },
      },
      {
        clave: "ana",
        nombre: "Ana Rodríguez",
        telefono: "9955-5003",
        dni: "0000-1994-05003",
        pide: "L 8,000 en 4 cuotas mensuales, para una operación",
        solicitud: {
          kind: "MONEY",
          amountCents: 800_000,
          installments: 4,
          paymentFrequency: "MONTHLY",
          purpose: "Operación de la vista de mi mamá",
          profile: PERFIL_DE_ANA,
          department: "Copán",
          municipality: "Santa Rosa de Copán",
          consent: true,
        },
      },
    ],
  },
  empresa: {
    prestamistas: [
      {
        aplicacion: {
          ...APLICACION_BASE,
          portfolioSize: "1 a 10 préstamos",
          businessName: "Cooperativa Empleados Copán",
          ownerName: "Patricia Lanza",
          email: "rrhh@cooperativa-copan.com",
          phone: "9955-1006",
          rtn: "04011970112233",
          department: "Copán",
          municipality: "Santa Rosa de Copán",
          businessType: "EMPLOYER",
        },
        capitalLempiras: "150000",
        creditosPagados: 0,
        numero: 5,
        // Seis colaboradores con crédito abierto a la vez: no caben en el plan de prueba.
        plan: "BASICO",
        ofrece: null,
      },
    ],
    pendiente: null,
    solicitantes: [],
  },
};

/** Correos de las solicitudes de acceso de cada parte: sirven para saber si esa parte ya se cargó. */
export function correosDe(parte: ParteDelMercado): string[] {
  const { prestamistas, pendiente } = PARTES[parte];
  return [...prestamistas.map((plan) => plan.aplicacion.email), ...(pendiente ? [pendiente.email] : [])];
}

/** Correos de los negocios de cada parte, sin la solicitud que se deja pendiente. */
export function negociosDe(parte: ParteDelMercado): string[] {
  return PARTES[parte].prestamistas.map((plan) => plan.aplicacion.email);
}

/** Correo de la solicitud que la parte deja pendiente de revisar, si tiene una. */
export function pendienteDe(parte: ParteDelMercado): string | null {
  return PARTES[parte].pendiente?.email ?? null;
}

/** Teléfonos de quienes piden crédito en cada parte (con guion, como se escriben). */
export function telefonosDe(parte: ParteDelMercado): string[] {
  return PARTES[parte].solicitantes.map((plan) => plan.telefono);
}

/** Lo de antes, por compatibilidad: los correos y el teléfono de la parte base. */
export const CORREOS_DEL_EJEMPLO = correosDe("base");
export const TELEFONO_DEL_SOLICITANTE = "9955-5001";
export const DNI_DEL_SOLICITANTE = "0000-1990-05001";

export interface DependenciasDelMercado {
  /** Cuenta de administrador de plataforma que verifica a los prestamistas y las identidades. */
  admin: RequestContext;
  /** Dueño de un negocio recién verificado (para actuar en su nombre). */
  duenoDe: (organizationId: string) => Promise<string>;
  /**
   * Reloj que se mueve a mano (el mismo con el que se armaron los servicios). Si viene, cada prestamista trae su historial desde
   * septiembre: créditos ya pagados completos, con sus cobros en cada fecha. Así el ranking tiene números de verdad que mostrar.
   */
  reloj?: { date: string };
  /**
   * Lo que ya existe de una carga anterior (por ejemplo, una que se cortó a la mitad). Si viene, la parte se completa sin repetir:
   * una solicitud pendiente se verifica, un negocio ya verificado se reutiliza y solo recibe su historial si no tiene créditos, y
   * no se vuelve a crear a quien ya pide crédito.
   */
  previo?: LoQueYaEstaba;
}

/** Estado de un negocio del ejemplo en la base, por el correo de su solicitud. */
export interface NegocioPrevio {
  applicationId: string | null;
  organizationId: string | null;
  slug: string | null;
  ownerId: string | null;
  conCreditos: boolean;
}

export interface LoQueYaEstaba {
  negocio(email: string): Promise<NegocioPrevio | null>;
  telefonoRegistrado(phone: string): Promise<boolean>;
  solicitudRegistrada(email: string): Promise<boolean>;
}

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

/** Lo que vende la casa comercial del ejemplo (precios en lempiras). */
const CATALOGO_DE_EJEMPLO = [
  { name: "Refrigeradora de 14 pies", sku: "REF-14", lempiras: "18000", costo: "13000" },
  { name: "Lavadora de 18 libras", sku: "LAV-18", lempiras: "12500", costo: "9000" },
  { name: "Televisor de 50 pulgadas", sku: "TV-50", lempiras: "14000", costo: "10200" },
  { name: "Motocicleta 125 cc", sku: "MOTO-125", lempiras: "45000", costo: "36000" },
  // Sin costo a propósito: el reporte de margen dice cuántas ventas quedaron fuera por no saberlo.
  { name: "Celular de gama media", sku: "CEL-MED", lempiras: "6000", costo: null },
] as const;

/**
 * Historial de la casa comercial: su catálogo y ventas a plazos de verdad (vender, entregar el artículo con su prima y cobrar
 * cada cuota sin interés). Además deja una venta entregada que se está pagando y otra que espera la entrega, para la demostración.
 */
async function cargarVentas(services: Services, reloj: { date: string }, context: RequestContext, comercio: number, ventas: number, conHistorial = true): Promise<void> {
  const productos: ProductView[] = [];
  for (const item of CATALOGO_DE_EJEMPLO) {
    const creado = await services.productCatalog.create(context, {
      name: item.name,
      sku: item.sku,
      priceCents: Money.fromLempiras(item.lempiras).toCents(),
      costCents: item.costo === null ? null : Money.fromLempiras(item.costo).toCents(),
      trackStock: true,
    });
    // Llega mercadería: así se puede vender y cada entrega descuenta una unidad.
    productos.push(await services.stockKeeper.record(context, creado.id, { kind: "RECEIPT", units: 12, note: "Existencia inicial del ejemplo" }));
  }
  const vender = async (i: number, inicio: string, cuotas: number) => {
    reloj.date = inicio;
    const numero = String(comercio * 100 + i + 1).padStart(5, "0");
    const borrower = await services.createBorrower.execute(context, {
      fullName: `Cliente de ejemplo ${numero}`,
      nationalId: `0000-1985-${numero}`,
      phone: `98${numero.slice(-2)}${String(comercio).padStart(2, "0")}${String(i).padStart(2, "0")}`,
      privacyConsent: true,
    });
    const producto = productos[i % productos.length]!;
    return services.createInstallmentSale.execute(context, {
      productId: producto.id,
      borrowerId: borrower.id,
      // Prima del 20 % del precio.
      downPaymentCents: Math.round(producto.priceCents / 5),
      rateBp: 0,
      ratePeriod: "MONTHLY",
      paymentFrequency: "WEEKLY",
      installments: cuotas,
      interestMethod: "FLAT",
      startDate: inicio,
      lateFee: { type: "NONE" },
      graceDays: 2,
    });
  };
  const cobrar = async (loanId: string, inicio: string, desde: number, hasta: number) => {
    for (let cuota = desde; cuota <= hasta; cuota += 1) {
      reloj.date = sumarDias(inicio, cuota * 7);
      const detalle = await services.loanQueries.get(context, loanId);
      const fila = detalle.installmentsDetail.find((item) => item.number === cuota)!;
      await services.registerPayment.execute(context, {
        loanId,
        amount: Money.fromCents(fila.outstandingCents),
        method: "CASH",
        receivedOn: reloj.date,
        idempotencyKey: `mercado-${detalle.code}-${comercio}-${cuota}`,
      });
    }
  };

  for (let i = 0; conHistorial && i < ventas; i += 1) {
    const inicio = sumarDias("2026-09-02", i * 6);
    const venta = await vender(i, inicio, 4);
    await services.deliverSale.execute(context, venta.id, { downPaymentMethod: "CASH" });
    await cobrar(venta.id, inicio, 1, 4);
  }
  // Una venta entregada a mitad de pago y otra que espera que el cliente firme y se lleve el artículo.
  const enCurso = await vender(ventas, "2026-11-20", 8);
  await services.deliverSale.execute(context, enCurso.id, { downPaymentMethod: "TRANSFER" });
  await cobrar(enCurso.id, "2026-11-20", 1, 2);
  await vender(ventas + 1, "2026-12-08", 6);
}

/** Los colaboradores de la empresa del ejemplo, con su código de empleado y el monto de su crédito (nombres inventados). */
const COLABORADORES_DE_EJEMPLO = [
  { nombre: "Daniel Orellana", codigo: "EMP-0101", lempiras: "8000" },
  { nombre: "Lucía Hernández", codigo: "EMP-0102", lempiras: "12000" },
  { nombre: "Pedro Castillo", codigo: "EMP-0103", lempiras: "5000" },
  { nombre: "Gabriela Romero", codigo: "EMP-0104", lempiras: "15000" },
  { nombre: "Óscar Villeda", codigo: "EMP-0105", lempiras: "10000" },
  { nombre: "Rosa Aguilar", codigo: "EMP-0106", lempiras: "6000" },
] as const;

/** La última fecha de pago de quincena (día 15 o último del mes) antes de `fecha`. */
export function quincenaAnterior(fecha: string): string {
  const [anio, mes, dia] = fecha.split("-").map(Number) as [number, number, number];
  const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const ultimo = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
  if (dia > 15) {
    return iso(anio, mes, 15);
  }
  return mes === 1 ? iso(anio - 1, 12, 31) : iso(anio, mes - 1, ultimo(anio, mes - 1));
}

/**
 * La empresa del ejemplo: seis colaboradores con su código de empleado y un crédito de 6 cuotas quincenales al 2 % mensual, sin mora.
 * La primera cuota de cada uno venció en la quincena anterior y esa planilla ya está aplicada (un pago con su recibo por persona); la
 * segunda vence en los días que siguen, así que la planilla de «hoy» o de la próxima quincena tiene algo que aplicar en vivo.
 */
async function cargarColaboradores(services: Services, reloj: { date: string }, context: RequestContext, empresa: number, hoy: string): Promise<{ colaboradores: number; aplicada: string }> {
  const aplicada = quincenaAnterior(hoy);
  for (const [i, colaborador] of COLABORADORES_DE_EJEMPLO.entries()) {
    const inicio = sumarDias(aplicada, -(14 + 2 * i));
    reloj.date = inicio;
    const numero = String(empresa * 100 + i + 1).padStart(5, "0");
    const borrower = await services.createBorrower.execute(context, {
      fullName: colaborador.nombre,
      nationalId: `0000-1988-${numero}`,
      phone: `97${numero.slice(-2)}${String(empresa).padStart(2, "0")}${String(i).padStart(2, "0")}`,
      privacyConsent: true,
      employeeCode: colaborador.codigo,
    });
    const loan = await services.approveLoan.execute(context, {
      borrowerId: borrower.id,
      terms: { principal: Money.fromLempiras(colaborador.lempiras), rateBp: 200, ratePeriod: "MONTHLY", paymentFrequency: "BIWEEKLY", installments: 6, interestMethod: "FLAT", startDate: inicio },
      lateFee: { type: "NONE" },
      graceDays: 0,
    });
    await services.disburseLoan.execute(context, { loanId: loan.id, method: "TRANSFER" });
  }
  reloj.date = aplicada;
  await services.applyPayroll.execute(context, aplicada);
  return { colaboradores: COLABORADORES_DE_EJEMPLO.length, aplicada };
}

async function cargarParte(services: Services, deps: DependenciasDelMercado, parte: Parte, resumen: ResumenDelMercado): Promise<void> {
  const ofertas: Array<{ context: RequestContext; plan: PlanDePrestamista; resumen: PrestamistaDeEjemplo }> = [];

  const hoy = deps.reloj?.date;
  for (const plan of parte.prestamistas) {
    const antes = deps.previo ? await deps.previo.negocio(plan.aplicacion.email) : null;
    if (antes?.organizationId && antes.conCreditos) {
      // Ya estaba completo: no se toca.
      continue;
    }
    if (deps.reloj) deps.reloj.date = "2026-09-01";
    let verificado: { organizationId: string; slug: string; ownerEmail: string; temporaryPassword: string };
    if (antes?.organizationId && antes.ownerId) {
      // Verificado en una carga que se cortó antes de su historial: se reutiliza y su dueño recibe una contraseña provisional nueva.
      const nueva = await services.resetAccountPassword.execute(deps.admin, antes.ownerId);
      verificado = { organizationId: antes.organizationId, slug: antes.slug ?? "", ownerEmail: plan.aplicacion.email, temporaryPassword: nueva.temporaryPassword };
    } else {
      const id = antes?.applicationId ?? (await services.submitLenderApplication.execute(plan.aplicacion)).id;
      verificado = await services.verifyLenderApplication.execute(deps.admin, id);
    }
    const context = { organizationId: verificado.organizationId, actorId: await deps.duenoDe(verificado.organizationId) };
    if (plan.plan) {
      await services.setLenderPlan.execute(deps.admin, verificado.organizationId, plan.plan);
    }
    // Capital propio para poder prestar o vender a plazos (si no, no podría atender a quien lo elija).
    await services.recordCapitalMovement.execute(context, { type: "CONTRIBUTION", amount: Money.fromLempiras(plan.capitalLempiras), method: "CASH" });
    let planilla: PrestamistaDeEjemplo["planilla"] = null;
    if (deps.reloj && hoy) {
      if (plan.aplicacion.businessType === "COMMERCE") {
        await cargarVentas(services, deps.reloj, context, plan.numero, plan.creditosPagados);
      } else if (plan.aplicacion.businessType === "EMPLOYER") {
        planilla = await cargarColaboradores(services, deps.reloj, context, plan.numero, hoy);
      } else {
        await cargarHistorial(services, deps.reloj, context, plan.numero, plan.creditosPagados);
      }
      deps.reloj.date = hoy;
    }
    const item: PrestamistaDeEjemplo = {
      negocio: plan.aplicacion.businessName,
      tipo: plan.aplicacion.businessType ?? "LENDER",
      slug: verificado.slug,
      correo: verificado.ownerEmail,
      contrasenaProvisional: verificado.temporaryPassword,
      creditosPagados: deps.reloj ? plan.creditosPagados : 0,
      oferta: null,
      planilla,
    };
    resumen.prestamistas.push(item);
    ofertas.push({ context, plan, resumen: item });
  }

  // Queda pendiente: así la bandeja de la plataforma tiene algo por revisar durante la demostración.
  if (parte.pendiente && !(deps.previo && (await deps.previo.solicitudRegistrada(parte.pendiente.email)))) {
    await services.submitLenderApplication.execute(parte.pendiente);
    resumen.solicitudPendiente = parte.pendiente.businessName;
  }

  const solicitudes = new Map<string, { id: string; nombre: string }>();
  const yaPedian = new Set<string>();
  for (const plan of parte.solicitantes) {
    if (deps.previo && (await deps.previo.telefonoRegistrado(plan.telefono))) {
      // Ya pide crédito desde una carga anterior (con sus ofertas): no se repite.
      yaPedian.add(plan.clave);
      continue;
    }
    // Sin tildes: se escribe en la feria, en el teléfono de quien mira.
    const nombreSinTildes = plan.nombre.split(" ")[0]!.normalize("NFD").replace(/\p{Diacritic}/gu, "");
    const contrasena = `${nombreSinTildes}-${randomBytes(6).toString("base64url")}`;
    const cuenta = await services.registerApplicant.execute({ fullName: plan.nombre, phone: plan.telefono, password: contrasena, acceptTerms: true });
    const context = { organizationId: PLATFORM_ORGANIZATION_ID, actorId: cuenta.id };
    // Para publicar hace falta la identidad: la envía y la plataforma la verifica.
    await services.applicantIdentities.submit(context, { nationalId: plan.dni, documentPhotoBase64: FOTO_DE_EJEMPLO, selfiePhotoBase64: FOTO_DE_EJEMPLO, consent: true });
    await services.applicantIdentities.review(deps.admin, cuenta.id, { decision: "VERIFIED" });
    const { id } = await services.publishCreditRequest.execute(context, plan.solicitud);
    solicitudes.set(plan.clave, { id, nombre: plan.nombre });
    resumen.solicitantes.push({ nombre: plan.nombre, telefono: plan.telefono, contrasena, solicitudId: id, pide: plan.pide });
  }

  for (const item of ofertas) {
    const ofrece = item.plan.ofrece;
    if (!ofrece) {
      continue;
    }
    const destino = solicitudes.get(ofrece.a);
    if (!destino && yaPedian.has(ofrece.a)) {
      // Su solicitud ya tenía esta oferta desde la carga anterior.
      continue;
    }
    if (!destino) {
      throw new Error(`El ejemplo está mal armado: ${item.resumen.negocio} le ofrece a «${ofrece.a}», que no está en la misma parte.`);
    }
    const oferta = await services.submitOffer.execute(item.context, destino.id, ofrece.oferta);
    item.resumen.oferta = { para: destino.nombre, tasa: ofrece.tasa, teaBp: oferta.aprBp, totalCents: oferta.totalToPayCents };
  }
}

/** Correo del dueño de la casa comercial del ejemplo (para reconocerla si ya estaba cargada). */
export const CORREO_DE_LA_CASA_COMERCIAL = "ventas@comercial-laeconomica.com";

/**
 * Para una casa comercial del ejemplo que se cargó antes de existir el catálogo: agrega sus 5 artículos, una venta entregada a
 * mitad de pago y otra por entregar. No repite su historial (ya tiene sus créditos pagados) y deja el reloj donde estaba.
 */
export async function cargarCatalogoDeEjemplo(services: Services, reloj: { date: string }, context: RequestContext): Promise<void> {
  const plan = PARTES.ampliacion.prestamistas.find((item) => item.aplicacion.email === CORREO_DE_LA_CASA_COMERCIAL)!;
  const hoy = reloj.date;
  await cargarVentas(services, reloj, context, plan.numero, plan.creditosPagados, false);
  reloj.date = hoy;
}

/** Carga las partes pedidas (por defecto, las dos) en orden. Falla si alguna ya estaba: los correos y teléfonos no se repiten. */
export async function cargarMercadoDeEjemplo(
  services: Services,
  deps: DependenciasDelMercado,
  partes: readonly ParteDelMercado[] = PARTES_DEL_MERCADO,
): Promise<ResumenDelMercado> {
  const resumen: ResumenDelMercado = { partes: [...partes], prestamistas: [], solicitudPendiente: null, solicitantes: [] };
  for (const parte of partes) {
    await cargarParte(services, deps, PARTES[parte], resumen);
  }
  return resumen;
}
