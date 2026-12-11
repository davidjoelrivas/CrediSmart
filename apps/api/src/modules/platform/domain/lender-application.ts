import type { BusinessType } from "@app/contracts";
export type LenderApplicationStatus = "REQUESTED" | "IN_REVIEW" | "VERIFIED" | "REJECTED";

/** Solicitud de acceso de un prestamista. Todavía no es un negocio: lo será cuando un administrador de plataforma la verifique. */
export interface LenderApplication {
  id: string;
  businessName: string;
  ownerName: string;
  email: string;
  phone: string;
  rtn: string | null;
  permitNumber: string | null;
  department: string;
  municipality: string | null;
  portfolioSize: string | null;
  businessType: BusinessType;
  notes: string | null;
  status: LenderApplicationStatus;
  createdOn: string;
  acceptedTermsAt: Date;
  reviewedBy: string | null;
  reviewedOn: string | null;
  reviewNote: string | null;
  organizationId: string | null;
}

/** Las solicitudes que todavía esperan una decisión. */
export const OPEN_STATUSES: readonly LenderApplicationStatus[] = ["REQUESTED", "IN_REVIEW"];

/** El RTN hondureño tiene 14 dígitos; se acepta con guiones o espacios y se guarda solo con números. */
export function normalizeRtn(value: string | undefined): string | null {
  const digits = (value ?? "").replace(/\D/g, "");
  if (digits === "") {
    return null;
  }
  return digits;
}

/** «Créditos Hermanos Pérez» → «creditos-hermanos-perez»: es lo que va en la dirección `/l/…` de ese prestamista. */
export function slugify(name: string): string {
  const base = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
  return base === "" ? "prestamista" : base;
}

/** Palabras que no se pueden usar como dirección de un prestamista porque son rutas del sistema. */
export const RESERVED_SLUGS: ReadonlySet<string> = new Set([
  "plataforma",
  "admin",
  "api",
  "login",
  "planes",
  "credito",
  "prestamistas",
  "aplicar",
  "privacidad",
  "verificar",
  "portal",
  "l",
]);
