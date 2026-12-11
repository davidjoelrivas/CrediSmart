import type { BusinessType, CreditKind, MarketMetricsView } from "@app/contracts";
import type { Frequency, InterestMethod } from "@app/domain";
import type { CreditOffer, CreditRequest, CreditRequestStatus, OfferStatus } from "../domain/credit-request";

/** Un prestamista verificado de una zona y las personas de su negocio que reciben los avisos. */
export interface LenderTarget {
  organizationId: string;
  name: string;
  ownerUserIds: string[];
}

export interface LenderInfo {
  name: string;
  department: string | null;
  municipality: string | null;
  /** Falso si está suspendido. */
  active: boolean;
  /** Desde cuándo está en la plataforma (AAAA-MM-DD). */
  verifiedSince: string | null;
  businessType: BusinessType;
}

/** Las condiciones de una oferta real (sin datos de la persona ni del negocio), para la calculadora pública. */
export interface OfferTerms {
  rateBp: number;
  ratePeriod: Frequency;
  interestMethod: InterestMethod;
}

/** En qué va el pedido que se creó en el negocio del prestamista elegido. */
export interface HandoffInfo {
  status: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
  decidedOn: string | null;
  note: string | null;
}

export interface NewNotification {
  userId: string;
  kind: string;
  title: string;
  body?: string | null;
  link?: string | null;
}

export interface NotificationRecord {
  id: string;
  kind: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: Date | null;
  createdAt: Date;
}

export interface MarketplaceRepository {
  saveRequest(request: CreditRequest): Promise<void>;
  findRequest(id: string): Promise<CreditRequest | null>;
  openRequestOfApplicant(userId: string): Promise<CreditRequest | null>;
  /** Más recientes primero. */
  requestsOfApplicant(userId: string): Promise<CreditRequest[]>;
  /** Solicitudes abiertas y vigentes de un departamento y de un tipo (dinero o artículo). */
  openRequestsInDepartment(department: string, kind: CreditKind, now: Date): Promise<CreditRequest[]>;
  /** Marca como caducadas las solicitudes abiertas que ya vencieron. */
  expireOverdue(now: Date): Promise<void>;
  /** Cancela la solicitud y deja sin efecto sus ofertas pendientes. */
  cancelRequest(id: string): Promise<void>;

  saveOffer(offer: CreditOffer): Promise<void>;
  findOffer(id: string): Promise<CreditOffer | null>;
  offersOfRequest(requestId: string): Promise<CreditOffer[]>;
  /** Las ofertas de varias solicitudes en una sola consulta (para las listas). */
  offersOfRequests(requestIds: string[]): Promise<CreditOffer[]>;
  /** Cambia las condiciones de una oferta (corrección, o reenvío de una retirada): queda como enviada y con fecha de corrección. */
  reviseOffer(offer: CreditOffer): Promise<void>;
  offerOfLender(requestId: string, organizationId: string): Promise<CreditOffer | null>;
  setOfferStatus(id: string, status: OfferStatus): Promise<void>;
  /** Acepta una oferta de forma atómica: la solicitud queda aceptada, la oferta aceptada y las demás rechazadas. */
  acceptOffer(input: { requestId: string; offerId: string; today: string; handoffLoanRequestId: string }): Promise<void>;
  /** El estado del pedido creado en el negocio del prestamista (solo lectura). */
  handoffStatus(lenderOrganizationId: string, loanRequestId: string): Promise<HandoffInfo | null>;

  /** Negocios verificados de la zona, del tipo indicado y con el módulo del mercado encendido. */
  lendersInDepartment(department: string, businessType: BusinessType): Promise<LenderTarget[]>;
  /** Condiciones de ofertas reales recientes (no retiradas) para un tipo de solicitud y, si se indica, un departamento. */
  recentOfferTerms(kind: CreditKind, department: string | undefined, since: Date, limit: number): Promise<OfferTerms[]>;
  lenderInfo(organizationId: string): Promise<LenderInfo | null>;
  /** Varios prestamistas en una sola consulta. */
  lenderInfos(organizationIds: string[]): Promise<Map<string, LenderInfo>>;

  addNotifications(notifications: NewNotification[], at: Date): Promise<void>;
  /** Los números agregados del mercado (sin datos de personas). */
  metrics(now: Date, since: Date): Promise<Omit<MarketMetricsView, "generatedAt">>;
  /** Solicitudes para moderar, más recientes primero, con el nombre de quien la publicó. */
  requestsForModeration(status: CreditRequestStatus | undefined, limit: number): Promise<Array<CreditRequest & { applicantName: string; offersCount: number }>>;
  /** Borra todos los avisos de una persona (al eliminar su cuenta). */
  deleteNotificationsOf(userId: string): Promise<void>;
  notificationsOf(userId: string, limit: number): Promise<NotificationRecord[]>;
  unreadCount(userId: string): Promise<number>;
  /** Sin ids, marca todas las de la persona. */
  markRead(userId: string, ids: string[] | undefined, at: Date): Promise<void>;
}
