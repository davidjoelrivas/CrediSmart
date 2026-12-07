import type { NoticeMethod, NoticeStatus } from "@app/contracts";
import type { Pool } from "pg";
import { asNullableString, asNumber, asString, runStatement, selectRows, type Row } from "../../../../shared/infrastructure/postgres/sql";
import type { NoticeVoucher, PaymentNotice, PaymentNoticeDetail } from "../../domain/notice";
import type { PaymentNoticeRepository } from "../../application/ports";

/** Código de Postgres para "ya existe" (aquí: ya hay un aviso pendiente de esa factura). */
const UNIQUE_VIOLATION = "23505";

const NOTICE_COLUMNS = `n.id, n.organization_id, o.name AS organization_name, n.invoice_id, i.period, n.reported_by, n.amount, n.method, n.reference,
  to_char(n.paid_on, 'YYYY-MM-DD') AS paid_on, n.note, n.status, n.decided_by, to_char(n.decided_on, 'YYYY-MM-DD') AS decided_on,
  n.decision_note, to_char(n.created_at AT TIME ZONE 'America/Tegucigalpa', 'YYYY-MM-DD') AS created_on, (n.voucher IS NOT NULL) AS has_voucher`;

function noticeOf(row: Row): PaymentNoticeDetail {
  return {
    id: asString(row.id),
    organizationId: asString(row.organization_id),
    organizationName: asString(row.organization_name),
    invoiceId: asString(row.invoice_id),
    period: asString(row.period),
    reportedBy: asString(row.reported_by),
    amountCents: asNumber(row.amount),
    method: asString(row.method) as NoticeMethod,
    reference: asString(row.reference),
    paidOn: asString(row.paid_on),
    note: asNullableString(row.note),
    status: asString(row.status) as NoticeStatus,
    decidedBy: asNullableString(row.decided_by),
    decidedOn: asNullableString(row.decided_on),
    decisionNote: asNullableString(row.decision_note),
    createdOn: asString(row.created_on),
    hasVoucher: row.has_voucher === true,
  };
}

export class PostgresNoticeRepository implements PaymentNoticeRepository {
  constructor(private readonly pool: Pool) {}

  async save(notice: PaymentNotice, voucher: NoticeVoucher | null): Promise<boolean> {
    try {
      await runStatement(
        this.pool,
        `INSERT INTO subscription_payment_notices
           (id, organization_id, invoice_id, reported_by, amount, method, reference, paid_on, note, voucher, voucher_filename, voucher_content_type)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::date, $9, $10, $11, $12)`,
        [notice.id, notice.organizationId, notice.invoiceId, notice.reportedBy, notice.amountCents, notice.method, notice.reference, notice.paidOn, notice.note, voucher?.content ?? null, voucher?.filename ?? null, voucher?.contentType ?? null],
      );
      return true;
    } catch (error) {
      if ((error as { code?: string }).code === UNIQUE_VIOLATION) {
        return false;
      }
      throw error;
    }
  }

  async find(id: string): Promise<PaymentNoticeDetail | null> {
    const [row] = await selectRows(this.pool, `SELECT ${NOTICE_COLUMNS} FROM subscription_payment_notices n JOIN organizations o ON o.id = n.organization_id JOIN subscription_invoices i ON i.id = n.invoice_id WHERE n.id = $1`, [id]);
    return row ? noticeOf(row) : null;
  }

  async list(filter: { organizationId?: string; status?: NoticeStatus }, limit: number, offset: number): Promise<{ notices: PaymentNoticeDetail[]; total: number }> {
    const params = [filter.organizationId ?? null, filter.status ?? null];
    const [count] = await selectRows(this.pool, "SELECT count(*)::int AS total FROM subscription_payment_notices n WHERE ($1::uuid IS NULL OR n.organization_id = $1) AND ($2::text IS NULL OR n.status = $2)", params);
    const rows = await selectRows(
      this.pool,
      `SELECT ${NOTICE_COLUMNS} FROM subscription_payment_notices n JOIN organizations o ON o.id = n.organization_id JOIN subscription_invoices i ON i.id = n.invoice_id
       WHERE ($1::uuid IS NULL OR n.organization_id = $1) AND ($2::text IS NULL OR n.status = $2)
       ORDER BY n.created_at DESC LIMIT $3 OFFSET $4`,
      [...params, limit, offset],
    );
    return { notices: rows.map(noticeOf), total: asNumber(count?.total ?? 0) };
  }

  async decide(id: string, decision: { status: Exclude<NoticeStatus, "PENDING">; decidedBy: string; decidedOn: string; note: string | null }): Promise<boolean> {
    return (
      (await runStatement(
        this.pool,
        "UPDATE subscription_payment_notices SET status = $2, decided_by = $3, decided_on = $4::date, decision_note = $5 WHERE id = $1 AND status = 'PENDING'",
        [id, decision.status, decision.decidedBy, decision.decidedOn, decision.note],
      )) === 1
    );
  }

  async voucher(id: string): Promise<NoticeVoucher | null> {
    const [row] = await selectRows(this.pool, "SELECT voucher, voucher_filename, voucher_content_type FROM subscription_payment_notices WHERE id = $1 AND voucher IS NOT NULL", [id]);
    return row ? { filename: asString(row.voucher_filename), contentType: asString(row.voucher_content_type), content: row.voucher as Buffer } : null;
  }

  async adminUserIds(): Promise<string[]> {
    return (await selectRows(this.pool, "SELECT id FROM users WHERE role = 'PLATFORM_ADMIN' AND status = 'ACTIVE'")).map((row) => asString(row.id));
  }

  async ownerUserIds(organizationId: string): Promise<string[]> {
    return (await selectRows(this.pool, "SELECT id FROM users WHERE organization_id = $1 AND role = 'OWNER' AND status = 'ACTIVE'", [organizationId])).map((row) => asString(row.id));
  }
}
