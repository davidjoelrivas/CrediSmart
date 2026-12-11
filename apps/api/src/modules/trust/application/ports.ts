import type { AlertLoanStatus } from "@app/domain";
import type { BusinessKindName, DefaultAlertStatus, IdentityStatus } from "@app/contracts";

/** Lo que la alerta necesita saber de un préstamo para decidir si se puede reportar. */
export interface LoanAlertSnapshot {
  loanId: string;
  borrowerId: string;
  borrowerName: string;
  status: AlertLoanStatus;
  nationalIdHash: string;
  outstandingCents: number;
  /** Vencimiento de la cuota impaga más antigua (AAAA-MM-DD). */
  oldestUnpaidDueDate: string | null;
  privacyConsented: boolean;
}

export interface DefaultAlertRecord {
  id: string;
  nationalIdHash: string;
  organizationId: string;
  loanId: string;
  borrowerId: string;
  amountDueCents: number;
  daysOverdue: number;
  status: DefaultAlertStatus;
  reportedBy: string;
  reportedAt: Date;
  expiresOn: string;
  closedAt: Date | null;
  disputeReason: string | null;
  disputedAt: Date | null;
  reviewNote: string | null;
  reviewedBy: string | null;
}

export interface ApplicantIdentityRecord {
  userId: string;
  nationalIdHash: string;
  /** Últimos 4 dígitos, para mostrar enmascarado. */
  lastDigits: string;
  status: IdentityStatus;
  submittedAt: Date;
  reviewNote: string | null;
}

export interface IdentityPhoto {
  bytes: Uint8Array;
  contentType: "image/jpeg" | "image/png";
}

/** Una fila del ranking antes de calcular el índice: números crudos de un negocio verificado. */
export interface RankingRow {
  organizationId: string;
  name: string;
  slug: string | null;
  kind: BusinessKindName;
  department: string | null;
  municipality: string | null;
  verifiedSince: string | null;
  completedLoans: number;
  activeClients: number;
  /** TEA de cada oferta que envió (puntos base). */
  offerAprsBp: number[];
  /** Horas entre la solicitud y cada una de sus ofertas. */
  responseHours: number[];
  acceptedOffers: number;
  fulfilledOffers: number;
  ratings: number[];
}

/** Calcula la huella y el cifrado del DNI con las MISMAS llaves que los clientes de los negocios (así se encuentran entre sí). */
export interface NationalIdProtector {
  hash(nationalId: string): string;
  encrypt(nationalId: string): Uint8Array;
}

/** Avisos de la campana (la implementa el mercado). */
export interface TrustNotifier {
  addNotifications(items: Array<{ userId: string; kind: string; title: string; body?: string | null; link?: string | null }>, at: Date): Promise<void>;
}

export interface TrustRepository {
  // ---- Alerta de incumplimiento
  loanSnapshot(organizationId: string, loanId: string): Promise<LoanAlertSnapshot | null>;
  openAlertOfLoan(organizationId: string, loanId: string): Promise<DefaultAlertRecord | null>;
  saveAlert(alert: DefaultAlertRecord): Promise<void>;
  /** Reemplaza estado, disputa y revisión de una alerta. */
  updateAlert(alert: DefaultAlertRecord): Promise<void>;
  findAlert(id: string): Promise<DefaultAlertRecord | null>;
  /** Alertas abiertas (activas o en disputa) de un DNI, en toda la red. */
  openAlertsByHash(nationalIdHash: string): Promise<DefaultAlertRecord[]>;
  /** Todas las alertas de un DNI (para que la persona vea su historial). */
  alertsByHash(nationalIdHash: string): Promise<DefaultAlertRecord[]>;
  alertsOfOrganization(organizationId: string): Promise<Array<DefaultAlertRecord & { borrowerName: string }>>;
  disputedAlerts(): Promise<Array<DefaultAlertRecord & { borrowerName: string; organizationName: string }>>;
  /** Cierra las alertas cuyos préstamos ya se pagaron (RESOLVED) y las vencidas (EXPIRED). Devuelve cuántas cerró. */
  sweep(today: string, now: Date): Promise<number>;
  saveAcknowledgement(input: { id: string; organizationId: string; nationalIdHash: string; actorId: string; reason: string; at: Date }): Promise<void>;

  // ---- Identidad de quien pide crédito
  identityOfUser(userId: string): Promise<ApplicantIdentityRecord | null>;
  identityByHash(nationalIdHash: string): Promise<ApplicantIdentityRecord | null>;
  /** Guarda (o reemplaza, si fue rechazada) la identidad con sus fotos; queda en revisión. */
  saveIdentity(input: { userId: string; nationalIdHash: string; nationalIdEncrypted: Uint8Array; lastDigits: string; documentPhoto: IdentityPhoto; selfiePhoto: IdentityPhoto; at: Date }): Promise<void>;
  reviewIdentity(input: { userId: string; status: "VERIFIED" | "REJECTED"; note: string | null; reviewerId: string; at: Date }): Promise<void>;
  pendingIdentities(): Promise<Array<ApplicantIdentityRecord & { fullName: string; phone: string | null }>>;
  identityPhoto(userId: string, which: "document" | "selfie"): Promise<IdentityPhoto | null>;
  /** Borra las fotos (al eliminar la cuenta). La huella se conserva: un DNI con alerta no puede abrir otra cuenta. */
  purgeIdentityPhotos(userId: string): Promise<void>;

  // ---- Ranking y calificaciones
  rankingRows(): Promise<RankingRow[]>;
  allOfferAprsBp(): Promise<number[]>;
  /** El negocio que atendió una solicitud aceptada y si su pedido ya se aprobó. */
  acceptedLenderOf(requestId: string, applicantUserId: string): Promise<{ organizationId: string; approved: boolean } | null>;
  saveRating(input: { requestId: string; organizationId: string; stars: number; at: Date }): Promise<void>;
  ratingOf(requestId: string): Promise<number | null>;
  organizationName(organizationId: string): Promise<string | null>;
  publicStats(): Promise<{ verifiedBusinesses: number; requestsAnswered: number; receiptsIssued: number; completedLoans: number }>;
}
