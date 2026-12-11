import { z } from "zod";

/**
 * La solicitud detallada del mercado (asistente de 4 pasos): qué necesita la persona, para qué y su situación.
 * Nada de esto decide por nadie: le da al negocio contexto para hacer una oferta. Sin datos que discriminen (sexo, religión…).
 */

/** Dinero en efectivo o un artículo a plazos. El artículo solo llega a las casas comerciales; el dinero, a los prestamistas. */
export const CREDIT_KINDS = ["MONEY", "ITEM"] as const;
export type CreditKind = (typeof CREDIT_KINDS)[number];
export const CREDIT_KIND_LABELS: Record<CreditKind, string> = { MONEY: "Dinero", ITEM: "Un artículo a plazos" };

export const PURPOSE_CATEGORIES = ["BUSINESS", "HEALTH", "EDUCATION", "HOME", "DEBTS", "VEHICLE", "OTHER"] as const;
export type PurposeCategory = (typeof PURPOSE_CATEGORIES)[number];
export const PURPOSE_LABELS: Record<PurposeCategory, string> = {
  BUSINESS: "Mi negocio",
  HEALTH: "Salud",
  EDUCATION: "Estudios",
  HOME: "Vivienda o mejoras",
  DEBTS: "Pagar otras deudas",
  VEHICLE: "Vehículo o moto",
  OTHER: "Otro",
};

export const EMPLOYMENT_TYPES = ["EMPLOYEE", "SELF_EMPLOYED", "BUSINESS_OWNER", "REMITTANCES", "OTHER"] as const;
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];
export const EMPLOYMENT_LABELS: Record<EmploymentType, string> = {
  EMPLOYEE: "Empleado con salario",
  SELF_EMPLOYED: "Trabajo por mi cuenta",
  BUSINESS_OWNER: "Tengo un negocio",
  REMITTANCES: "Recibo remesas",
  OTHER: "Otro",
};

export const TENURES = ["UNDER_1Y", "1_TO_3Y", "OVER_3Y"] as const;
export type Tenure = (typeof TENURES)[number];
export const TENURE_LABELS: Record<Tenure, string> = { UNDER_1Y: "Menos de 1 año", "1_TO_3Y": "De 1 a 3 años", OVER_3Y: "Más de 3 años" };

/** Ingreso mensual por rango (en lempiras): nadie tiene que decir su sueldo exacto. */
export const INCOME_RANGES = ["UNDER_8K", "8K_15K", "15K_30K", "OVER_30K"] as const;
export type IncomeRange = (typeof INCOME_RANGES)[number];
export const INCOME_LABELS: Record<IncomeRange, string> = {
  UNDER_8K: "Menos de L 8,000",
  "8K_15K": "De L 8,000 a L 15,000",
  "15K_30K": "De L 15,000 a L 30,000",
  OVER_30K: "Más de L 30,000",
};

export const applicantProfile = z
  .object({
    purposeCategory: z.enum(PURPOSE_CATEGORIES, "Elige para qué es"),
    employment: z.enum(EMPLOYMENT_TYPES, "Elige cómo obtienes tus ingresos"),
    tenure: z.enum(TENURES, "Elige cuánto tiempo llevas así"),
    incomeRange: z.enum(INCOME_RANGES, "Elige tu ingreso mensual aproximado"),
    hasOtherDebts: z.boolean(),
    /** Cuánto pagas al mes por otras deudas, en centavos (solo si tienes). */
    otherDebtsMonthlyCents: z.number().int().min(0).max(100_000_000).nullable().optional(),
    dependents: z.number().int().min(0).max(20),
    canProvideGuarantor: z.boolean(),
  })
  .refine((profile) => profile.hasOtherDebts || !profile.otherDebtsMonthlyCents, {
    message: "Si no tienes otras deudas, deja vacía la cuota mensual",
    path: ["otherDebtsMonthlyCents"],
  });
export type ApplicantProfile = z.infer<typeof applicantProfile>;

/** Lo que el negocio ve antes de ofertar: qué respaldo trae la solicitud y qué le falta. */
export interface RequestBacking {
  identityVerified: boolean;
  hasCertificate: boolean;
  hasProfile: boolean;
  canProvideGuarantor: boolean;
}

/** Lo que le falta a una solicitud, en palabras para quien la lee (vacío = completa). */
export function requestGaps(backing: RequestBacking): string[] {
  const gaps: string[] = [];
  if (!backing.identityVerified) gaps.push("Identidad sin verificar");
  if (!backing.hasCertificate) gaps.push("Sin constancia de pagos");
  if (!backing.hasProfile) gaps.push("Sin datos de su situación");
  if (backing.hasProfile && !backing.canProvideGuarantor) gaps.push("Sin fiador");
  return gaps;
}

/** Lo que cuesta un crédito en el mercado, medido con ofertas reales y calculado con el mismo motor de cuotas. */
export interface MarketCostView {
  /** Cuántas ofertas reales se usaron. Con menos de MIN_OFFERS_FOR_ESTIMATE no se estima nada. */
  sample: number;
  totalToPay: { minCents: number; medianCents: number; maxCents: number } | null;
  installment: { minCents: number; medianCents: number; maxCents: number } | null;
  aprBp: { min: number; median: number; max: number } | null;
}

export const MIN_OFFERS_FOR_ESTIMATE = 3;
