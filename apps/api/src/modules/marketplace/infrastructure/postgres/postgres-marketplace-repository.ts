import type { Pool } from "pg";
import { asNullableString, asNumber, asString, runStatement, selectRows, type Row } from "../../../../shared/infrastructure/postgres/sql";
import { newUuidV7 } from "../../../../shared/infrastructure/postgres/uuid";
import type { CreditOffer, CreditRequest, CreditRequestStatus, OfferStatus } from "../../domain/credit-request";
import type { HandoffInfo, LenderInfo, LenderTarget, MarketplaceRepository, NewNotification, NotificationRecord } from "../../application/ports";

/** Una zona muy activa no debe devolver una lista sin fin: se muestran las más recientes. */
const MAX_OPEN_REQUESTS = 200;

const REQUEST_COLUMNS = `id, applicant_user_id, amount, installments, payment_frequency, purpose, department, municipality, status,
  consent_at, consent_version, created_at, expires_at, accepted_offer_id, to_char(accepted_on, 'YYYY-MM-DD') AS accepted_on, handoff_loan_request_id`;
const OFFER_COLUMNS = `id, request_id, lender_organization_id, offered_by, rate_bp, rate_period, interest_method, installments,
  payment_frequency, apr_bp, first_installment, total_to_pay, requirements, status, created_at, revised_at`;

const dateOf = (value: unknown) => new Date(value as string | Date);

function requestOf(row: Row): CreditRequest {
  return {
    id: asString(row.id),
    applicantUserId: asString(row.applicant_user_id),
    amountCents: asNumber(row.amount),
    installments: asNumber(row.installments),
    paymentFrequency: asString(row.payment_frequency) as CreditRequest["paymentFrequency"],
    purpose: asNullableString(row.purpose),
    department: asString(row.department),
    municipality: asNullableString(row.municipality),
    status: asString(row.status) as CreditRequestStatus,
    consentAt: dateOf(row.consent_at),
    consentVersion: asString(row.consent_version),
    createdAt: dateOf(row.created_at),
    expiresAt: dateOf(row.expires_at),
    acceptedOfferId: asNullableString(row.accepted_offer_id),
    acceptedOn: asNullableString(row.accepted_on),
    handoffLoanRequestId: asNullableString(row.handoff_loan_request_id),
  };
}

function offerOf(row: Row): CreditOffer {
  return {
    id: asString(row.id),
    requestId: asString(row.request_id),
    lenderOrganizationId: asString(row.lender_organization_id),
    offeredBy: asString(row.offered_by),
    rateBp: asNumber(row.rate_bp),
    ratePeriod: asString(row.rate_period) as CreditOffer["ratePeriod"],
    interestMethod: asString(row.interest_method) as CreditOffer["interestMethod"],
    installments: asNumber(row.installments),
    paymentFrequency: asString(row.payment_frequency) as CreditOffer["paymentFrequency"],
    aprBp: asNumber(row.apr_bp),
    firstInstallmentCents: asNumber(row.first_installment),
    totalToPayCents: asNumber(row.total_to_pay),
    requirements: asNullableString(row.requirements),
    status: asString(row.status) as OfferStatus,
    createdAt: dateOf(row.created_at),
    revisedAt: row.revised_at ? dateOf(row.revised_at) : null,
  };
}

export class PostgresMarketplaceRepository implements MarketplaceRepository {
  constructor(private readonly pool: Pool) {}

  async saveRequest(request: CreditRequest): Promise<void> {
    await runStatement(
      this.pool,
      `INSERT INTO credit_requests (id, applicant_user_id, amount, installments, payment_frequency, purpose, department, municipality, status,
         consent_at, consent_version, created_at, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'OPEN', $9, $10, $11, $12)`,
      [request.id, request.applicantUserId, request.amountCents, request.installments, request.paymentFrequency, request.purpose, request.department, request.municipality, request.consentAt, request.consentVersion, request.createdAt, request.expiresAt],
    );
  }

  async findRequest(id: string): Promise<CreditRequest | null> {
    const [row] = await selectRows(this.pool, `SELECT ${REQUEST_COLUMNS} FROM credit_requests WHERE id = $1`, [id]);
    return row ? requestOf(row) : null;
  }

  async openRequestOfApplicant(userId: string): Promise<CreditRequest | null> {
    const [row] = await selectRows(this.pool, `SELECT ${REQUEST_COLUMNS} FROM credit_requests WHERE applicant_user_id = $1 AND status = 'OPEN'`, [userId]);
    return row ? requestOf(row) : null;
  }

  async requestsOfApplicant(userId: string): Promise<CreditRequest[]> {
    return (await selectRows(this.pool, `SELECT ${REQUEST_COLUMNS} FROM credit_requests WHERE applicant_user_id = $1 ORDER BY created_at DESC`, [userId])).map(requestOf);
  }

  async openRequestsInDepartment(department: string, now: Date): Promise<CreditRequest[]> {
    return (
      await selectRows(this.pool, `SELECT ${REQUEST_COLUMNS} FROM credit_requests WHERE department = $1 AND status = 'OPEN' AND expires_at > $2 ORDER BY created_at DESC LIMIT $3`, [department, now, MAX_OPEN_REQUESTS])
    ).map(requestOf);
  }

  async expireOverdue(now: Date): Promise<void> {
    await runStatement(this.pool, "UPDATE credit_requests SET status = 'EXPIRED' WHERE status = 'OPEN' AND expires_at <= $1", [now]);
  }

  async cancelRequest(id: string): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await runStatement(client, "UPDATE credit_requests SET status = 'CANCELLED' WHERE id = $1 AND status = 'OPEN'", [id]);
      await runStatement(client, "UPDATE credit_offers SET status = 'DECLINED' WHERE request_id = $1 AND status = 'SENT'", [id]);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async saveOffer(offer: CreditOffer): Promise<void> {
    await runStatement(
      this.pool,
      `INSERT INTO credit_offers (id, request_id, lender_organization_id, offered_by, rate_bp, rate_period, interest_method, installments,
         payment_frequency, apr_bp, first_installment, total_to_pay, requirements, status, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'SENT', $14)`,
      [offer.id, offer.requestId, offer.lenderOrganizationId, offer.offeredBy, offer.rateBp, offer.ratePeriod, offer.interestMethod, offer.installments, offer.paymentFrequency, offer.aprBp, offer.firstInstallmentCents, offer.totalToPayCents, offer.requirements, offer.createdAt],
    );
  }

  async findOffer(id: string): Promise<CreditOffer | null> {
    const [row] = await selectRows(this.pool, `SELECT ${OFFER_COLUMNS} FROM credit_offers WHERE id = $1`, [id]);
    return row ? offerOf(row) : null;
  }

  async offersOfRequest(requestId: string): Promise<CreditOffer[]> {
    return (await selectRows(this.pool, `SELECT ${OFFER_COLUMNS} FROM credit_offers WHERE request_id = $1 ORDER BY created_at`, [requestId])).map(offerOf);
  }

  async offersOfRequests(requestIds: string[]): Promise<CreditOffer[]> {
    if (requestIds.length === 0) {
      return [];
    }
    return (await selectRows(this.pool, `SELECT ${OFFER_COLUMNS} FROM credit_offers WHERE request_id = ANY($1::uuid[]) ORDER BY created_at`, [requestIds])).map(offerOf);
  }

  async reviseOffer(offer: CreditOffer): Promise<void> {
    await runStatement(
      this.pool,
      `UPDATE credit_offers SET rate_bp = $2, rate_period = $3, interest_method = $4, installments = $5, payment_frequency = $6, apr_bp = $7,
         first_installment = $8, total_to_pay = $9, requirements = $10, offered_by = $11, status = 'SENT', revised_at = $12
       WHERE id = $1 AND status IN ('SENT', 'WITHDRAWN')`,
      [offer.id, offer.rateBp, offer.ratePeriod, offer.interestMethod, offer.installments, offer.paymentFrequency, offer.aprBp, offer.firstInstallmentCents, offer.totalToPayCents, offer.requirements, offer.offeredBy, offer.revisedAt],
    );
  }

  async offerOfLender(requestId: string, organizationId: string): Promise<CreditOffer | null> {
    const [row] = await selectRows(this.pool, `SELECT ${OFFER_COLUMNS} FROM credit_offers WHERE request_id = $1 AND lender_organization_id = $2`, [requestId, organizationId]);
    return row ? offerOf(row) : null;
  }

  async setOfferStatus(id: string, status: OfferStatus): Promise<void> {
    await runStatement(this.pool, "UPDATE credit_offers SET status = $2 WHERE id = $1", [id, status]);
  }

  async acceptOffer(input: { requestId: string; offerId: string; today: string; handoffLoanRequestId: string }): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      // La oferta se marca primero: la solicitud apunta a ella.
      const offer = await runStatement(client, "UPDATE credit_offers SET status = 'ACCEPTED' WHERE id = $1 AND request_id = $2 AND status = 'SENT'", [input.offerId, input.requestId]);
      const request = await runStatement(client, "UPDATE credit_requests SET status = 'ACCEPTED', accepted_offer_id = $2, accepted_on = $3, handoff_loan_request_id = $4 WHERE id = $1 AND status = 'OPEN'", [input.requestId, input.offerId, input.today, input.handoffLoanRequestId]);
      if (offer !== 1 || request !== 1) {
        throw new Error("La solicitud o la oferta ya no están disponibles");
      }
      await runStatement(client, "UPDATE credit_offers SET status = 'DECLINED' WHERE request_id = $1 AND id <> $2 AND status = 'SENT'", [input.requestId, input.offerId]);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async lendersInDepartment(department: string): Promise<LenderTarget[]> {
    const rows = await selectRows(
      this.pool,
      `SELECT o.id, o.name, array_agg(u.id::text) AS owners
       FROM organizations o
       JOIN users u ON u.organization_id = o.id AND u.role = 'OWNER' AND u.status = 'ACTIVE'
       WHERE o.kind = 'LENDER' AND o.verification_status = 'VERIFIED' AND o.department = $1
       GROUP BY o.id, o.name`,
      [department],
    );
    return rows.map((row) => ({ organizationId: asString(row.id), name: asString(row.name), ownerUserIds: (row.owners as string[]).map(String) }));
  }

  async lenderInfo(organizationId: string): Promise<LenderInfo | null> {
    return (await this.lenderInfos([organizationId])).get(organizationId) ?? null;
  }

  async lenderInfos(organizationIds: string[]): Promise<Map<string, LenderInfo>> {
    const found = new Map<string, LenderInfo>();
    if (organizationIds.length === 0) {
      return found;
    }
    const rows = await selectRows(
      this.pool,
      `SELECT id, name, department, municipality, verification_status, to_char(created_at AT TIME ZONE 'America/Tegucigalpa', 'YYYY-MM-DD') AS since
       FROM organizations WHERE id = ANY($1::uuid[]) AND kind = 'LENDER'`,
      [[...new Set(organizationIds)]],
    );
    for (const row of rows) {
      found.set(asString(row.id), {
        name: asString(row.name),
        department: asNullableString(row.department),
        municipality: asNullableString(row.municipality),
        active: asString(row.verification_status) !== "SUSPENDED",
        verifiedSince: asNullableString(row.since),
      });
    }
    return found;
  }

  async handoffStatus(lenderOrganizationId: string, loanRequestId: string): Promise<HandoffInfo | null> {
    const [row] = await selectRows(
      this.pool,
      "SELECT status, to_char(decided_on, 'YYYY-MM-DD') AS decided_on, decision_note FROM loan_requests WHERE organization_id = $1 AND id = $2",
      [lenderOrganizationId, loanRequestId],
    );
    return row ? { status: asString(row.status) as HandoffInfo["status"], decidedOn: asNullableString(row.decided_on), note: asNullableString(row.decision_note) } : null;
  }

  async addNotifications(notifications: NewNotification[], at: Date): Promise<void> {
    for (const item of notifications) {
      await runStatement(
        this.pool,
        "INSERT INTO notifications (id, user_id, kind, title, body, link, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7)",
        [newUuidV7(), item.userId, item.kind, item.title.slice(0, 160), item.body?.slice(0, 400) ?? null, item.link ?? null, at],
      );
    }
  }

  async notificationsOf(userId: string, limit: number): Promise<NotificationRecord[]> {
    const rows = await selectRows(this.pool, "SELECT id, kind, title, body, link, read_at, created_at FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2", [userId, limit]);
    return rows.map((row) => ({
      id: asString(row.id),
      kind: asString(row.kind),
      title: asString(row.title),
      body: asNullableString(row.body),
      link: asNullableString(row.link),
      readAt: row.read_at ? dateOf(row.read_at) : null,
      createdAt: dateOf(row.created_at),
    }));
  }

  async unreadCount(userId: string): Promise<number> {
    const [row] = await selectRows(this.pool, "SELECT count(*)::int AS total FROM notifications WHERE user_id = $1 AND read_at IS NULL", [userId]);
    return asNumber(row?.total ?? 0);
  }

  async deleteNotificationsOf(userId: string): Promise<void> {
    await runStatement(this.pool, "DELETE FROM notifications WHERE user_id = $1", [userId]);
  }

  async markRead(userId: string, ids: string[] | undefined, at: Date): Promise<void> {
    if (ids === undefined) {
      await runStatement(this.pool, "UPDATE notifications SET read_at = $2 WHERE user_id = $1 AND read_at IS NULL", [userId, at]);
    } else if (ids.length > 0) {
      await runStatement(this.pool, "UPDATE notifications SET read_at = $3 WHERE user_id = $1 AND id = ANY($2::uuid[]) AND read_at IS NULL", [userId, ids, at]);
    }
  }
}
