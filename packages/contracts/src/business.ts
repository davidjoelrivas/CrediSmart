import { z } from "zod";

/**
 * Tipo de negocio y módulos («Arma tu sistema»). Mismas reglas y palabras en el navegador y en el servidor.
 */

export const BUSINESS_TYPES = ["LENDER", "COMMERCE", "EMPLOYER"] as const;
export type BusinessType = (typeof BUSINESS_TYPES)[number];

export const BUSINESS_TYPE_LABELS: Record<BusinessType, string> = {
  LENDER: "Prestamista o financiera",
  COMMERCE: "Casa comercial (vende a plazos)",
  EMPLOYER: "Empresa que presta a sus colaboradores",
};

/** Las palabras que cambian según el tipo de negocio. El resto del sistema es igual para todos. */
export interface Vocabulary {
  /** «Préstamo», «Venta a plazos», «Crédito». */
  loan: string;
  loans: string;
  /** «Nuevo préstamo», «Nueva venta a plazos». */
  newLoan: string;
  /** «Cliente», «Colaborador». */
  borrower: string;
  borrowers: string;
  newBorrower: string;
  /** «Desembolsar», «Entregar». */
  disburse: string;
  /** «Cartera», «Cuentas por cobrar». */
  portfolio: string;
  /** Cómo se llama el negocio a sí mismo en textos generales. */
  business: string;
}

export const VOCABULARY: Record<BusinessType, Vocabulary> = {
  LENDER: {
    loan: "Préstamo",
    loans: "Préstamos",
    newLoan: "Nuevo préstamo",
    borrower: "Cliente",
    borrowers: "Clientes",
    newBorrower: "Nuevo cliente",
    disburse: "Desembolsar",
    portfolio: "Cartera",
    business: "prestamista",
  },
  COMMERCE: {
    loan: "Venta a plazos",
    loans: "Ventas a plazos",
    newLoan: "Nueva venta a plazos",
    borrower: "Cliente",
    borrowers: "Clientes",
    newBorrower: "Nuevo cliente",
    disburse: "Entregar",
    portfolio: "Cuentas por cobrar",
    business: "casa comercial",
  },
  EMPLOYER: {
    loan: "Crédito",
    loans: "Créditos",
    newLoan: "Nuevo crédito",
    borrower: "Colaborador",
    borrowers: "Colaboradores",
    newBorrower: "Nuevo colaborador",
    disburse: "Desembolsar",
    portfolio: "Cartera",
    business: "empresa",
  },
};

export function vocabularyOf(type: BusinessType | null | undefined): Vocabulary {
  return VOCABULARY[type ?? "LENDER"];
}

// ---------- Módulos ----------

/** Lo que se puede encender o apagar. El núcleo (clientes, préstamos, cobros, recibos, tablero, portal y red de confianza) siempre va. */
export const MODULE_KEYS = ["TEAM", "ACCOUNTING", "PRESCREENING", "MARKETPLACE", "CATALOG", "PAYROLL", "BRANDING", "API"] as const;
export type ModuleKey = (typeof MODULE_KEYS)[number];
/** Lo que tiene precio: el núcleo y cada módulo. */
export type PricedModule = "CORE" | ModuleKey;
export const PRICED_MODULES: readonly PricedModule[] = ["CORE", ...MODULE_KEYS];

export interface ModuleInfo {
  label: string;
  /** Qué trae, en una frase. */
  description: string;
  /** Precio sugerido al mes en centavos de dólar (punto de partida; la plataforma fija el real). */
  suggestedPriceCents: number;
}

export const MODULE_INFO: Record<PricedModule, ModuleInfo> = {
  CORE: {
    label: "Núcleo",
    description: "Clientes, créditos con plan de pagos, cobros con recibo y QR, mora, tablero, portal del cliente y red de confianza.",
    suggestedPriceCents: 1500,
  },
  TEAM: { label: "Equipo y cobradores", description: "Más personas en tu negocio: cobradores con su cartera y ruta del día, y un contador.", suggestedPriceCents: 1000 },
  ACCOUNTING: { label: "Contabilidad y conciliación", description: "Libro diario, balance, estado de resultados y cruce con el estado de cuenta del banco.", suggestedPriceCents: 800 },
  PRESCREENING: { label: "Precalificación por enlace", description: "Tus preguntas por WhatsApp con un enlace, reglas y un resultado que orienta (tú decides).", suggestedPriceCents: 500 },
  MARKETPLACE: { label: "Mercado de solicitudes", description: "Recibe solicitudes de personas de tu zona y envíales ofertas.", suggestedPriceCents: 1000 },
  CATALOG: { label: "Catálogo y venta a plazos", description: "Tus artículos con su precio; los vendes a plazos con prima y cuotas, y entregas sin sacar dinero de caja.", suggestedPriceCents: 800 },
  PAYROLL: {
    label: "Planilla de deducciones",
    description: "Las cuotas de tus colaboradores por día de pago, en CSV para Recursos Humanos, y aplicadas en lote con su recibo.",
    suggestedPriceCents: 1500,
  },
  BRANDING: { label: "Marca propia", description: "Tu nombre comercial, tu logo y tu color en el panel, el portal, tu entrada y los PDF.", suggestedPriceCents: 500 },
  API: { label: "API de solo lectura", description: "Claves para que tus otros sistemas lean tus datos.", suggestedPriceCents: 1500 },
};

/** Los módulos de un negocio: encendido o apagado. */
export type ModuleStates = Record<ModuleKey, boolean>;

/** De la lista de módulos apagados a «encendido o apagado» por módulo. */
export function moduleStates(disabled: readonly string[]): ModuleStates {
  return Object.fromEntries(MODULE_KEYS.map((key) => [key, !disabled.includes(key)])) as ModuleStates;
}

/**
 * Con qué módulos apagados nace un negocio. El catálogo solo tiene sentido para quien vende artículos y la planilla para quien
 * presta a sus colaboradores: cada negocio empieza sin lo que no es suyo (la plataforma lo enciende si lo pide).
 */
export function defaultDisabledModules(type: BusinessType): ModuleKey[] {
  const off: ModuleKey[] = [];
  if (type !== "COMMERCE") off.push("CATALOG");
  if (type !== "EMPLOYER") off.push("PAYROLL");
  return off;
}

/** El negocio tal como lo ve su propio personal (encabezado, vocabulario y «Mi sistema»). */
export interface BusinessProfileView {
  name: string;
  /** Nombre comercial; si es null se usa `name`. Solo cuenta con el módulo de marca propia. */
  displayName: string | null;
  businessType: BusinessType;
  slug: string | null;
  color: string | null;
  hasLogo: boolean;
  modules: ModuleStates;
}

/** Precio mensual de cada parte en centavos de dólar; null = «a confirmar». */
export type ModulePricesView = Record<PricedModule, number | null>;

export const setModulesRequest = z.object({
  /** Los módulos que quedan encendidos; los demás se apagan. */
  enabled: z.array(z.enum(MODULE_KEYS)).max(MODULE_KEYS.length),
});
export type SetModulesRequest = z.infer<typeof setModulesRequest>;

export const setBusinessTypeRequest = z.object({ businessType: z.enum(BUSINESS_TYPES) });

/** Cómo se le cobra la suscripción a un negocio: por el precio de su plan (paquete) o por el núcleo más sus módulos. */
export const BILLING_MODELS = ["PLAN", "MODULES"] as const;
export type BillingModel = (typeof BILLING_MODELS)[number];
export const BILLING_MODEL_LABELS: Record<BillingModel, string> = {
  PLAN: "Por plan (paquete)",
  MODULES: "Por módulos (núcleo y los que tenga encendidos)",
};
export const setBillingModelRequest = z.object({ billingModel: z.enum(BILLING_MODELS) });

export const setDisplayNameRequest = z.object({
  displayName: z.string().trim().max(80, "Máximo 80 caracteres").refine((value) => value === "" || value.length >= 2, "Al menos 2 letras"),
});

export const setModulePriceRequest = z.object({
  /** null quita el precio («a confirmar»). */
  priceCents: z.number().int().min(0).max(100_000).nullable(),
});

export const requestModuleRequest = z.object({ module: z.enum(MODULE_KEYS) });
