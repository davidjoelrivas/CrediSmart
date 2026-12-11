import { createHmac, randomBytes } from "node:crypto";
import type {
  ApplicantIdentityRecord,
  DefaultAlertRecord,
  IdentityPhoto,
  LoanAlertSnapshot,
  NationalIdProtector,
  RankingRow,
  TrustRepository,
} from "../../application/ports";

/** Llave al azar por proceso: las pruebas solo necesitan que la misma cédula dé la misma huella. */
const TEST_KEY = randomBytes(32);

/** Huella y «cifrado» de prueba: misma normalización que el cifrador real (sin espacios ni guiones). */
export class InMemoryNationalIdProtector implements NationalIdProtector {
  hash(nationalId: string): string {
    return createHmac("sha256", TEST_KEY).update(nationalId.replace(/[\s-]/g, "").toUpperCase()).digest("hex");
  }

  encrypt(nationalId: string): Uint8Array {
    return Buffer.from(`cifrado:${nationalId}`);
  }
}

interface StoredIdentity extends ApplicantIdentityRecord {
  documentPhoto: IdentityPhoto | null;
  selfiePhoto: IdentityPhoto | null;
}

/** La red de confianza en memoria, para las pruebas rápidas. Los datos de préstamos y personas llegan por funciones. */
export class InMemoryTrustRepository implements TrustRepository {
  readonly alerts: DefaultAlertRecord[] = [];
  readonly acknowledgements: Array<{ organizationId: string; nationalIdHash: string; actorId: string; reason: string }> = [];
  readonly identities = new Map<string, StoredIdentity>();
  readonly ratings = new Map<string, { organizationId: string; stars: number }>();
  /** Filas del ranking que la prueba quiera simular. */
  rows: RankingRow[] = [];
  offerAprs: number[] = [];

  constructor(
    private readonly sources: {
      loanSnapshot: (organizationId: string, loanId: string) => Promise<LoanAlertSnapshot | null>;
      /** Préstamos pagados por completo (para resolver alertas solas). */
      isPaidOff: (organizationId: string, loanId: string) => Promise<boolean>;
      organizationName: (organizationId: string) => Promise<string | null>;
      person: (userId: string) => Promise<{ fullName: string; phone: string | null } | null>;
      acceptedLenderOf?: (requestId: string, applicantUserId: string) => Promise<{ organizationId: string; approved: boolean } | null>;
    },
  ) {}

  loanSnapshot(organizationId: string, loanId: string): Promise<LoanAlertSnapshot | null> {
    return this.sources.loanSnapshot(organizationId, loanId);
  }

  async openAlertOfLoan(organizationId: string, loanId: string): Promise<DefaultAlertRecord | null> {
    return this.alerts.find((alert) => alert.organizationId === organizationId && alert.loanId === loanId && (alert.status === "ACTIVE" || alert.status === "DISPUTED")) ?? null;
  }

  async saveAlert(alert: DefaultAlertRecord): Promise<void> {
    this.alerts.push({ ...alert });
  }

  async updateAlert(alert: DefaultAlertRecord): Promise<void> {
    const index = this.alerts.findIndex((item) => item.id === alert.id);
    if (index >= 0) this.alerts[index] = { ...alert };
  }

  async findAlert(id: string): Promise<DefaultAlertRecord | null> {
    const found = this.alerts.find((alert) => alert.id === id);
    return found ? { ...found } : null;
  }

  async openAlertsByHash(nationalIdHash: string): Promise<DefaultAlertRecord[]> {
    return this.alerts.filter((alert) => alert.nationalIdHash === nationalIdHash && (alert.status === "ACTIVE" || alert.status === "DISPUTED")).map((alert) => ({ ...alert }));
  }

  async alertsByHash(nationalIdHash: string): Promise<DefaultAlertRecord[]> {
    return this.alerts.filter((alert) => alert.nationalIdHash === nationalIdHash).map((alert) => ({ ...alert }));
  }

  async alertsOfOrganization(organizationId: string): Promise<Array<DefaultAlertRecord & { borrowerName: string }>> {
    const mine = this.alerts.filter((alert) => alert.organizationId === organizationId).reverse();
    const result: Array<DefaultAlertRecord & { borrowerName: string }> = [];
    for (const alert of mine) {
      const snapshot = await this.sources.loanSnapshot(organizationId, alert.loanId);
      result.push({ ...alert, borrowerName: snapshot?.borrowerName ?? "Cliente" });
    }
    return result;
  }

  async disputedAlerts(): Promise<Array<DefaultAlertRecord & { borrowerName: string; organizationName: string }>> {
    const result: Array<DefaultAlertRecord & { borrowerName: string; organizationName: string }> = [];
    for (const alert of this.alerts.filter((item) => item.status === "DISPUTED")) {
      const snapshot = await this.sources.loanSnapshot(alert.organizationId, alert.loanId);
      result.push({ ...alert, borrowerName: snapshot?.borrowerName ?? "Cliente", organizationName: (await this.sources.organizationName(alert.organizationId)) ?? "Negocio" });
    }
    return result;
  }

  async sweep(today: string, now: Date): Promise<number> {
    let closed = 0;
    for (const alert of this.alerts) {
      if (alert.status !== "ACTIVE" && alert.status !== "DISPUTED") continue;
      if (await this.sources.isPaidOff(alert.organizationId, alert.loanId)) {
        alert.status = "RESOLVED";
        alert.closedAt = now;
        closed += 1;
      } else if (alert.expiresOn <= today) {
        alert.status = "EXPIRED";
        alert.closedAt = now;
        closed += 1;
      }
    }
    return closed;
  }

  async saveAcknowledgement(input: { id: string; organizationId: string; nationalIdHash: string; actorId: string; reason: string; at: Date }): Promise<void> {
    this.acknowledgements.push({ organizationId: input.organizationId, nationalIdHash: input.nationalIdHash, actorId: input.actorId, reason: input.reason });
  }

  async identityOfUser(userId: string): Promise<ApplicantIdentityRecord | null> {
    const found = this.identities.get(userId);
    return found ? strip(found) : null;
  }

  async identityByHash(nationalIdHash: string): Promise<ApplicantIdentityRecord | null> {
    const found = [...this.identities.values()].find((identity) => identity.nationalIdHash === nationalIdHash);
    return found ? strip(found) : null;
  }

  async saveIdentity(input: { userId: string; nationalIdHash: string; nationalIdEncrypted: Uint8Array; lastDigits: string; documentPhoto: IdentityPhoto; selfiePhoto: IdentityPhoto; at: Date }): Promise<void> {
    this.identities.set(input.userId, {
      userId: input.userId,
      nationalIdHash: input.nationalIdHash,
      lastDigits: input.lastDigits,
      status: "PENDING",
      submittedAt: input.at,
      reviewNote: null,
      documentPhoto: input.documentPhoto,
      selfiePhoto: input.selfiePhoto,
    });
  }

  async reviewIdentity(input: { userId: string; status: "VERIFIED" | "REJECTED"; note: string | null; reviewerId: string; at: Date }): Promise<void> {
    const found = this.identities.get(input.userId);
    if (found) {
      found.status = input.status;
      found.reviewNote = input.note;
    }
  }

  async pendingIdentities(): Promise<Array<ApplicantIdentityRecord & { fullName: string; phone: string | null }>> {
    const result: Array<ApplicantIdentityRecord & { fullName: string; phone: string | null }> = [];
    for (const identity of this.identities.values()) {
      if (identity.status !== "PENDING") continue;
      const person = await this.sources.person(identity.userId);
      result.push({ ...strip(identity), fullName: person?.fullName ?? "Persona", phone: person?.phone ?? null });
    }
    return result;
  }

  async identityPhoto(userId: string, which: "document" | "selfie"): Promise<IdentityPhoto | null> {
    const found = this.identities.get(userId);
    return (which === "document" ? found?.documentPhoto : found?.selfiePhoto) ?? null;
  }

  async purgeIdentityPhotos(userId: string): Promise<void> {
    const found = this.identities.get(userId);
    if (found) {
      found.documentPhoto = null;
      found.selfiePhoto = null;
    }
  }

  async rankingRows(): Promise<RankingRow[]> {
    return this.rows.map((row) => ({ ...row, ratings: [...row.ratings, ...[...this.ratings.values()].filter((rating) => rating.organizationId === row.organizationId).map((rating) => rating.stars)] }));
  }

  async allOfferAprsBp(): Promise<number[]> {
    return [...this.offerAprs];
  }

  async acceptedLenderOf(requestId: string, applicantUserId: string): Promise<{ organizationId: string; approved: boolean } | null> {
    return (await this.sources.acceptedLenderOf?.(requestId, applicantUserId)) ?? null;
  }

  async saveRating(input: { requestId: string; organizationId: string; stars: number; at: Date }): Promise<void> {
    this.ratings.set(input.requestId, { organizationId: input.organizationId, stars: input.stars });
  }

  async ratingOf(requestId: string): Promise<number | null> {
    return this.ratings.get(requestId)?.stars ?? null;
  }

  organizationName(organizationId: string): Promise<string | null> {
    return this.sources.organizationName(organizationId);
  }

  async publicStats(): Promise<{ verifiedBusinesses: number; requestsAnswered: number; receiptsIssued: number; completedLoans: number }> {
    return { verifiedBusinesses: this.rows.length, requestsAnswered: 0, receiptsIssued: 0, completedLoans: this.rows.reduce((sum, row) => sum + row.completedLoans, 0) };
  }
}

function strip(identity: StoredIdentity): ApplicantIdentityRecord {
  return {
    userId: identity.userId,
    nationalIdHash: identity.nationalIdHash,
    lastDigits: identity.lastDigits,
    status: identity.status,
    submittedAt: identity.submittedAt,
    reviewNote: identity.reviewNote,
  };
}
