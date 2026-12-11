import type { ApplicantProfile, BusinessType, CreditKind } from "@app/contracts";
import type { Frequency, InterestMethod } from "@app/domain";

export type CreditRequestStatus = "OPEN" | "ACCEPTED" | "EXPIRED" | "CANCELLED";
export type OfferStatus = "SENT" | "ACCEPTED" | "DECLINED" | "WITHDRAWN";

/** Cuántos días queda abierta una solicitud antes de caducar. */
export const REQUEST_DAYS = 7;
/** Versión del texto de consentimiento que aceptó la persona (queda guardada con su solicitud). */
export const CONSENT_VERSION = "2026-12-borrador";
export const MIN_REQUEST_CENTS = 50_000; // L 500

/** Lo que publica quien necesita un crédito. No lleva nombre, teléfono ni DNI: eso solo se entrega al prestamista que elija. */
export interface CreditRequest {
  id: string;
  applicantUserId: string;
  /** Dinero o un artículo a plazos (desde la migración 0035; antes, dinero). */
  kind: CreditKind;
  itemDescription: string | null;
  /** Su situación por rangos (asistente de 4 pasos); null en las solicitudes anteriores. */
  profile: ApplicantProfile | null;
  amountCents: number;
  installments: number;
  paymentFrequency: Frequency;
  purpose: string | null;
  department: string;
  municipality: string | null;
  status: CreditRequestStatus;
  consentAt: Date;
  consentVersion: string;
  createdAt: Date;
  expiresAt: Date;
  acceptedOfferId: string | null;
  acceptedOn: string | null;
  /** El pedido que se creó en el negocio del prestamista elegido (desde la migración 0023; antes queda vacío). */
  handoffLoanRequestId: string | null;
}

export interface CreditOffer {
  id: string;
  requestId: string;
  lenderOrganizationId: string;
  offeredBy: string;
  rateBp: number;
  ratePeriod: Frequency;
  interestMethod: InterestMethod;
  installments: number;
  paymentFrequency: Frequency;
  aprBp: number;
  firstInstallmentCents: number;
  totalToPayCents: number;
  requirements: string | null;
  status: OfferStatus;
  createdAt: Date;
  /** Si el prestamista la corrigió (o la volvió a enviar después de retirarla), cuándo. */
  revisedAt: Date | null;
}

/**
 * A quién le llega cada solicitud: el dinero a los prestamistas y el artículo a plazos a las casas comerciales.
 * Una empresa que presta a sus colaboradores no atiende al público.
 */
const AUDIENCE: Record<CreditKind, BusinessType> = { MONEY: "LENDER", ITEM: "COMMERCE" };

export function audienceOf(kind: CreditKind): BusinessType {
  return AUDIENCE[kind];
}

/** Qué tipo de solicitudes atiende un negocio (null = ninguna). */
export function kindServedBy(businessType: BusinessType): CreditKind | null {
  if (businessType === "LENDER") return "MONEY";
  if (businessType === "COMMERCE") return "ITEM";
  return null;
}

/** La fecha (AAAA-MM-DD) de un instante, en la hora de Honduras (UTC-6, sin horario de verano). */
export function hondurasDate(instant: Date): string {
  return new Date(instant.getTime() - 6 * 3_600_000).toISOString().slice(0, 10);
}
