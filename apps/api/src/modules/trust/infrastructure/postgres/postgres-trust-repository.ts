import type { BusinessKindName, DefaultAlertStatus, IdentityStatus } from "@app/contracts";
import type { AlertLoanStatus } from "@app/domain";
import type { Pool } from "pg";
import { asNullableString, asNumber, asString, runStatement, selectRows, type Row } from "../../../../shared/infrastructure/postgres/sql";
import type { FieldCipher } from "../../../../shared/infrastructure/crypto/field-cipher";
import type {
  ApplicantIdentityRecord,
  DefaultAlertRecord,
  IdentityPhoto,
  LoanAlertSnapshot,
  NationalIdProtector,
  RankingRow,
  TrustRepository,
} from "../../application/ports";

/** La huella y el cifrado del DNI con las llaves del servidor: las mismas que usan los clientes de todos los negocios. */
export class CipherNationalIdProtector implements NationalIdProtector {
  constructor(private readonly cipher: FieldCipher) {}

  hash(nationalId: string): string {
    return this.cipher.searchHash(nationalId);
  }

  encrypt(nationalId: string): Uint8Array {
    return this.cipher.encrypt(nationalId);
  }
}

const ALERT_COLUMNS = `a.id, a.national_id_hash, a.organization_id, a.loan_id, a.borrower_id, a.amount_due, a.days_overdue, a.status, a.reported_by,
  a.reported_at, to_char(a.expires_on, 'YYYY-MM-DD') AS expires_on, a.closed_at, a.dispute_reason, a.disputed_at, a.review_note, a.reviewed_by`;

const dateOrNull = (value: unknown): Date | null => (value === null || value === undefined ? null : new Date(value as string | Date));

function alertOf(row: Row): DefaultAlertRecord {
  return {
    id: asString(row.id),
    nationalIdHash: asString(row.national_id_hash),
    organizationId: asString(row.organization_id),
    loanId: asString(row.loan_id),
    borrowerId: asString(row.borrower_id),
    amountDueCents: asNumber(row.amount_due),
    daysOverdue: asNumber(row.days_overdue),
    status: asString(row.status) as DefaultAlertStatus,
    reportedBy: asString(row.reported_by),
    reportedAt: new Date(row.reported_at as string | Date),
    expiresOn: asString(row.expires_on),
    closedAt: dateOrNull(row.closed_at),
    disputeReason: asNullableString(row.dispute_reason),
    disputedAt: dateOrNull(row.disputed_at),
    reviewNote: asNullableString(row.review_note),
    reviewedBy: asNullableString(row.reviewed_by),
  };
}

const IDENTITY_COLUMNS = "user_id, national_id_hash, national_id_enc, status, submitted_at, review_note";

export class PostgresTrustRepository implements TrustRepository {
  constructor(
    private readonly pool: Pool,
    private readonly cipher: FieldCipher,
  ) {}

  private identityOf(row: Row): ApplicantIdentityRecord {
    let lastDigits = "????";
    try {
      lastDigits = this.cipher.decrypt(row.national_id_enc as Buffer).slice(-4);
    } catch {
      // Con otra llave no se puede leer: se muestra enmascarado sin dígitos.
    }
    return {
      userId: asString(row.user_id),
      nationalIdHash: asString(row.national_id_hash),
      lastDigits,
      status: asString(row.status) as IdentityStatus,
      submittedAt: new Date(row.submitted_at as string | Date),
      reviewNote: asNullableString(row.review_note),
    };
  }

  async loanSnapshot(organizationId: string, loanId: string): Promise<LoanAlertSnapshot | null> {
    const rows = await selectRows(
      this.pool,
      `SELECT l.id, l.borrower_id, b.full_name, l.status, b.national_id_hash, (b.privacy_consent_at IS NOT NULL) AS consented,
              COALESCE(sum((i.principal_due + i.interest_due + i.late_fee_due) - (i.principal_paid + i.interest_paid + i.late_fee_paid)), 0) AS outstanding,
              to_char(min(i.due_date) FILTER (WHERE (i.principal_due + i.interest_due + i.late_fee_due) > (i.principal_paid + i.interest_paid + i.late_fee_paid)), 'YYYY-MM-DD') AS oldest
         FROM loans l
         JOIN borrowers b ON b.organization_id = l.organization_id AND b.id = l.borrower_id
         LEFT JOIN installments i ON i.organization_id = l.organization_id AND i.loan_id = l.id
        WHERE l.organization_id = $1 AND l.id = $2
        GROUP BY l.id, l.borrower_id, b.full_name, l.status, b.national_id_hash, b.privacy_consent_at`,
      [organizationId, loanId],
    );
    const row = rows[0];
    if (!row) {
      return null;
    }
    return {
      loanId: asString(row.id),
      borrowerId: asString(row.borrower_id),
      borrowerName: asString(row.full_name),
      status: asString(row.status) as AlertLoanStatus,
      nationalIdHash: asString(row.national_id_hash),
      outstandingCents: asNumber(row.outstanding),
      oldestUnpaidDueDate: asNullableString(row.oldest),
      privacyConsented: Boolean(row.consented),
    };
  }

  async openAlertOfLoan(organizationId: string, loanId: string): Promise<DefaultAlertRecord | null> {
    const rows = await selectRows(this.pool, `SELECT ${ALERT_COLUMNS} FROM default_alerts a WHERE a.organization_id = $1 AND a.loan_id = $2 AND a.status IN ('ACTIVE', 'DISPUTED')`, [
      organizationId,
      loanId,
    ]);
    return rows[0] ? alertOf(rows[0]) : null;
  }

  async saveAlert(alert: DefaultAlertRecord): Promise<void> {
    await runStatement(
      this.pool,
      `INSERT INTO default_alerts (id, national_id_hash, organization_id, loan_id, borrower_id, amount_due, days_overdue, status, reported_by, reported_at, expires_on)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [alert.id, alert.nationalIdHash, alert.organizationId, alert.loanId, alert.borrowerId, alert.amountDueCents, alert.daysOverdue, alert.status, alert.reportedBy, alert.reportedAt, alert.expiresOn],
    );
  }

  async updateAlert(alert: DefaultAlertRecord): Promise<void> {
    await runStatement(
      this.pool,
      `UPDATE default_alerts SET status = $2, closed_at = $3, dispute_reason = $4, disputed_at = $5, review_note = $6, reviewed_by = $7 WHERE id = $1`,
      [alert.id, alert.status, alert.closedAt, alert.disputeReason, alert.disputedAt, alert.reviewNote, alert.reviewedBy],
    );
  }

  async findAlert(id: string): Promise<DefaultAlertRecord | null> {
    const rows = await selectRows(this.pool, `SELECT ${ALERT_COLUMNS} FROM default_alerts a WHERE a.id = $1`, [id]);
    return rows[0] ? alertOf(rows[0]) : null;
  }

  async openAlertsByHash(nationalIdHash: string): Promise<DefaultAlertRecord[]> {
    const rows = await selectRows(this.pool, `SELECT ${ALERT_COLUMNS} FROM default_alerts a WHERE a.national_id_hash = $1 AND a.status IN ('ACTIVE', 'DISPUTED')`, [nationalIdHash]);
    return rows.map(alertOf);
  }

  async alertsByHash(nationalIdHash: string): Promise<DefaultAlertRecord[]> {
    const rows = await selectRows(this.pool, `SELECT ${ALERT_COLUMNS} FROM default_alerts a WHERE a.national_id_hash = $1 ORDER BY a.reported_at DESC`, [nationalIdHash]);
    return rows.map(alertOf);
  }

  async alertsOfOrganization(organizationId: string): Promise<Array<DefaultAlertRecord & { borrowerName: string }>> {
    const rows = await selectRows(
      this.pool,
      `SELECT ${ALERT_COLUMNS}, b.full_name FROM default_alerts a
         JOIN borrowers b ON b.organization_id = a.organization_id AND b.id = a.borrower_id
        WHERE a.organization_id = $1 ORDER BY a.reported_at DESC LIMIT 200`,
      [organizationId],
    );
    return rows.map((row) => ({ ...alertOf(row), borrowerName: asString(row.full_name) }));
  }

  async disputedAlerts(): Promise<Array<DefaultAlertRecord & { borrowerName: string; organizationName: string }>> {
    const rows = await selectRows(
      this.pool,
      `SELECT ${ALERT_COLUMNS}, b.full_name, o.name AS organization_name FROM default_alerts a
         JOIN borrowers b ON b.organization_id = a.organization_id AND b.id = a.borrower_id
         JOIN organizations o ON o.id = a.organization_id
        WHERE a.status = 'DISPUTED' ORDER BY a.disputed_at`,
    );
    return rows.map((row) => ({ ...alertOf(row), borrowerName: asString(row.full_name), organizationName: asString(row.organization_name) }));
  }

  async sweep(today: string, now: Date): Promise<number> {
    const resolved = await runStatement(
      this.pool,
      `UPDATE default_alerts a SET status = 'RESOLVED', closed_at = $1
         FROM loans l
        WHERE a.status IN ('ACTIVE', 'DISPUTED') AND l.organization_id = a.organization_id AND l.id = a.loan_id AND l.status = 'PAID_OFF'`,
      [now],
    );
    const expired = await runStatement(this.pool, `UPDATE default_alerts SET status = 'EXPIRED', closed_at = $2 WHERE status IN ('ACTIVE', 'DISPUTED') AND expires_on <= $1`, [today, now]);
    return resolved + expired;
  }

  async saveAcknowledgement(input: { id: string; organizationId: string; nationalIdHash: string; actorId: string; reason: string; at: Date }): Promise<void> {
    await runStatement(this.pool, `INSERT INTO alert_acknowledgements (id, organization_id, national_id_hash, acknowledged_by, reason, created_at) VALUES ($1, $2, $3, $4, $5, $6)`, [
      input.id,
      input.organizationId,
      input.nationalIdHash,
      input.actorId,
      input.reason,
      input.at,
    ]);
  }

  async identityOfUser(userId: string): Promise<ApplicantIdentityRecord | null> {
    const rows = await selectRows(this.pool, `SELECT ${IDENTITY_COLUMNS} FROM applicant_identities WHERE user_id = $1`, [userId]);
    return rows[0] ? this.identityOf(rows[0]) : null;
  }

  async identityByHash(nationalIdHash: string): Promise<ApplicantIdentityRecord | null> {
    const rows = await selectRows(this.pool, `SELECT ${IDENTITY_COLUMNS} FROM applicant_identities WHERE national_id_hash = $1`, [nationalIdHash]);
    return rows[0] ? this.identityOf(rows[0]) : null;
  }

  async saveIdentity(input: { userId: string; nationalIdHash: string; nationalIdEncrypted: Uint8Array; lastDigits: string; documentPhoto: IdentityPhoto; selfiePhoto: IdentityPhoto; at: Date }): Promise<void> {
    await runStatement(
      this.pool,
      `INSERT INTO applicant_identities (user_id, national_id_hash, national_id_enc, document_photo, document_type, selfie_photo, selfie_type, status, submitted_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'PENDING', $8)
       ON CONFLICT (user_id) DO UPDATE SET national_id_hash = EXCLUDED.national_id_hash, national_id_enc = EXCLUDED.national_id_enc,
         document_photo = EXCLUDED.document_photo, document_type = EXCLUDED.document_type, selfie_photo = EXCLUDED.selfie_photo,
         selfie_type = EXCLUDED.selfie_type, status = 'PENDING', submitted_at = EXCLUDED.submitted_at, reviewed_at = NULL, reviewed_by = NULL, review_note = NULL`,
      [
        input.userId,
        input.nationalIdHash,
        Buffer.from(input.nationalIdEncrypted),
        Buffer.from(input.documentPhoto.bytes),
        input.documentPhoto.contentType,
        Buffer.from(input.selfiePhoto.bytes),
        input.selfiePhoto.contentType,
        input.at,
      ],
    );
  }

  async reviewIdentity(input: { userId: string; status: "VERIFIED" | "REJECTED"; note: string | null; reviewerId: string; at: Date }): Promise<void> {
    await runStatement(this.pool, `UPDATE applicant_identities SET status = $2, review_note = $3, reviewed_by = $4, reviewed_at = $5 WHERE user_id = $1`, [
      input.userId,
      input.status,
      input.note,
      input.reviewerId,
      input.at,
    ]);
  }

  async pendingIdentities(): Promise<Array<ApplicantIdentityRecord & { fullName: string; phone: string | null }>> {
    const rows = await selectRows(
      this.pool,
      `SELECT i.user_id, i.national_id_hash, i.national_id_enc, i.status, i.submitted_at, i.review_note, u.full_name, u.phone
         FROM applicant_identities i JOIN users u ON u.id = i.user_id
        WHERE i.status = 'PENDING' ORDER BY i.submitted_at LIMIT 100`,
    );
    return rows.map((row) => ({ ...this.identityOf(row), fullName: asString(row.full_name), phone: asNullableString(row.phone) }));
  }

  async identityPhoto(userId: string, which: "document" | "selfie"): Promise<IdentityPhoto | null> {
    const sql =
      which === "document"
        ? "SELECT document_photo AS photo, document_type AS type FROM applicant_identities WHERE user_id = $1"
        : "SELECT selfie_photo AS photo, selfie_type AS type FROM applicant_identities WHERE user_id = $1";
    const rows = await selectRows(this.pool, sql, [userId]);
    const row = rows[0];
    if (!row || !row.photo) {
      return null;
    }
    return { bytes: new Uint8Array(row.photo as Buffer), contentType: asString(row.type) as IdentityPhoto["contentType"] };
  }

  async purgeIdentityPhotos(userId: string): Promise<void> {
    await runStatement(this.pool, `UPDATE applicant_identities SET document_photo = NULL, document_type = NULL, selfie_photo = NULL, selfie_type = NULL WHERE user_id = $1`, [userId]);
  }

  async rankingRows(): Promise<RankingRow[]> {
    const rows = await selectRows(
      this.pool,
      `WITH valid_payments AS (
         SELECT p.organization_id, p.loan_id, p.received_on FROM payments p
          WHERE p.reverses_payment_id IS NULL AND NOT EXISTS (SELECT 1 FROM payments r WHERE r.reverses_payment_id = p.id)
       ),
       completed AS (
         SELECT l.organization_id, count(*)::int AS total FROM loans l
          WHERE l.status = 'PAID_OFF'
            AND (SELECT count(DISTINCT v.received_on) FROM valid_payments v WHERE v.organization_id = l.organization_id AND v.loan_id = l.id) >= 3
          GROUP BY l.organization_id
       ),
       clients AS (
         SELECT organization_id, count(DISTINCT borrower_id)::int AS total FROM loans WHERE status = 'ACTIVE' GROUP BY organization_id
       ),
       offers AS (
         SELECT o.lender_organization_id AS organization_id,
                array_agg(o.apr_bp) FILTER (WHERE o.status <> 'WITHDRAWN') AS aprs,
                array_agg(EXTRACT(EPOCH FROM (o.created_at - r.created_at)) / 3600.0) AS hours,
                count(*) FILTER (WHERE o.status = 'ACCEPTED')::int AS accepted,
                count(*) FILTER (WHERE o.status = 'ACCEPTED' AND lr.status = 'APPROVED')::int AS fulfilled
           FROM credit_offers o
           JOIN credit_requests r ON r.id = o.request_id
           LEFT JOIN loan_requests lr ON lr.organization_id = o.lender_organization_id AND lr.id = r.handoff_loan_request_id
          GROUP BY o.lender_organization_id
       ),
       ratings AS (
         SELECT organization_id, array_agg(stars) AS stars FROM lender_ratings GROUP BY organization_id
       )
       SELECT o.id, CASE WHEN 'BRANDING' = ANY(o.disabled_modules) THEN o.name ELSE COALESCE(o.display_name, o.name) END AS name,
              o.slug, o.business_type AS kind, o.department, o.municipality,
              to_char(o.created_at AT TIME ZONE 'America/Tegucigalpa', 'YYYY-MM-DD') AS since,
              COALESCE(c.total, 0) AS completed, COALESCE(cl.total, 0) AS clients,
              f.aprs, f.hours, COALESCE(f.accepted, 0) AS accepted, COALESCE(f.fulfilled, 0) AS fulfilled, rt.stars
         FROM organizations o
         LEFT JOIN completed c ON c.organization_id = o.id
         LEFT JOIN clients cl ON cl.organization_id = o.id
         LEFT JOIN offers f ON f.organization_id = o.id
         LEFT JOIN ratings rt ON rt.organization_id = o.id
        WHERE o.kind <> 'PLATFORM' AND o.verification_status = 'VERIFIED' AND o.show_in_ranking`,
    );
    const numbers = (value: unknown): number[] => (Array.isArray(value) ? value.filter((item) => item !== null).map((item) => Number(item)) : []);
    return rows.map((row) => ({
      organizationId: asString(row.id),
      name: asString(row.name),
      slug: asNullableString(row.slug),
      kind: asString(row.kind) as BusinessKindName,
      department: asNullableString(row.department),
      municipality: asNullableString(row.municipality),
      verifiedSince: asNullableString(row.since),
      completedLoans: asNumber(row.completed),
      activeClients: asNumber(row.clients),
      offerAprsBp: numbers(row.aprs),
      responseHours: numbers(row.hours),
      acceptedOffers: asNumber(row.accepted),
      fulfilledOffers: asNumber(row.fulfilled),
      ratings: numbers(row.stars),
    }));
  }

  async allOfferAprsBp(): Promise<number[]> {
    const rows = await selectRows(this.pool, `SELECT apr_bp FROM credit_offers WHERE status <> 'WITHDRAWN'`);
    return rows.map((row) => asNumber(row.apr_bp));
  }

  async acceptedLenderOf(requestId: string, applicantUserId: string): Promise<{ organizationId: string; approved: boolean } | null> {
    const rows = await selectRows(
      this.pool,
      `SELECT o.lender_organization_id, (lr.status = 'APPROVED') AS approved
         FROM credit_requests r
         JOIN credit_offers o ON o.id = r.accepted_offer_id
         LEFT JOIN loan_requests lr ON lr.organization_id = o.lender_organization_id AND lr.id = r.handoff_loan_request_id
        WHERE r.id = $1 AND r.applicant_user_id = $2 AND r.status = 'ACCEPTED'`,
      [requestId, applicantUserId],
    );
    const row = rows[0];
    return row ? { organizationId: asString(row.lender_organization_id), approved: row.approved === true } : null;
  }

  async saveRating(input: { requestId: string; organizationId: string; stars: number; at: Date }): Promise<void> {
    await runStatement(this.pool, `INSERT INTO lender_ratings (request_id, organization_id, stars, created_at) VALUES ($1, $2, $3, $4)`, [input.requestId, input.organizationId, input.stars, input.at]);
  }

  async ratingOf(requestId: string): Promise<number | null> {
    const rows = await selectRows(this.pool, `SELECT stars FROM lender_ratings WHERE request_id = $1`, [requestId]);
    return rows[0] ? asNumber(rows[0].stars) : null;
  }

  async organizationName(organizationId: string): Promise<string | null> {
    const rows = await selectRows(this.pool, `SELECT name FROM organizations WHERE id = $1`, [organizationId]);
    return rows[0] ? asString(rows[0].name) : null;
  }

  async publicStats(): Promise<{ verifiedBusinesses: number; requestsAnswered: number; receiptsIssued: number; completedLoans: number }> {
    const rows = await selectRows(
      this.pool,
      `SELECT (SELECT count(*) FROM organizations WHERE kind <> 'PLATFORM' AND verification_status = 'VERIFIED')::int AS businesses,
              (SELECT count(DISTINCT request_id) FROM credit_offers)::int AS answered,
              (SELECT count(*) FROM payments WHERE reverses_payment_id IS NULL)::int AS receipts,
              (SELECT count(*) FROM loans WHERE status = 'PAID_OFF')::int AS completed`,
    );
    const row = rows[0]!;
    return { verifiedBusinesses: asNumber(row.businesses), requestsAnswered: asNumber(row.answered), receiptsIssued: asNumber(row.receipts), completedLoans: asNumber(row.completed) };
  }
}
