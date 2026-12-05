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

/** La fecha (AAAA-MM-DD) de un instante, en la hora de Honduras (UTC-6, sin horario de verano). */
export function hondurasDate(instant: Date): string {
  return new Date(instant.getTime() - 6 * 3_600_000).toISOString().slice(0, 10);
}
