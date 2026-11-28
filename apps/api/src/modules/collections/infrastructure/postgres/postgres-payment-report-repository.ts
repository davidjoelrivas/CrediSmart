import { Money, type PaymentMethod } from "@app/domain";
import {
  asNullableString,
  asNumber,
  asString,
  runStatement,
  selectRows,
  type Executor,
  type Row,
} from "../../../../shared/infrastructure/postgres/sql";
import type { PaymentReportRepository } from "../../application/ports";
import type { PaymentReport, PaymentReportStatus } from "../../domain/payment-report";

const COLUMNS = `id, organization_id, loan_id, reported_by, amount, method, reference, paid_on, note, status,
  decided_by, decided_on, decision_note, payment_id,
  to_char(created_at AT TIME ZONE 'America/Tegucigalpa', 'YYYY-MM-DD') AS created_on`;

function reportOf(row: Row): PaymentReport {
  return {
    id: asString(row.id),
    organizationId: asString(row.organization_id),
    loanId: asString(row.loan_id),
    reportedBy: asString(row.reported_by),
    amount: Money.fromCents(asNumber(row.amount)),
    method: asString(row.method) as PaymentMethod,
    reference: asNullableString(row.reference),
    paidOn: asString(row.paid_on),
    note: asNullableString(row.note),
    status: asString(row.status) as PaymentReportStatus,
    decidedBy: asNullableString(row.decided_by),
    decidedOn: asNullableString(row.decided_on),
    decisionNote: asNullableString(row.decision_note),
    paymentId: asNullableString(row.payment_id),
    createdOn: asString(row.created_on),
  };
}

export class PostgresPaymentReportRepository implements PaymentReportRepository {
  constructor(private readonly db: Executor) {}

  async save(report: PaymentReport): Promise<void> {
    await runStatement(
      this.db,
      `INSERT INTO reported_payments
         (id, organization_id, loan_id, reported_by, amount, method, reference, paid_on, note, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::date, $9, 'PENDING')`,
      [report.id, report.organizationId, report.loanId, report.reportedBy, report.amount.toCents(), report.method, report.reference, report.paidOn, report.note],
    );
  }

  async findById(organizationId: string, id: string): Promise<PaymentReport | null> {
    const [row] = await selectRows(
      this.db,
      `SELECT ${COLUMNS} FROM reported_payments WHERE organization_id = $1 AND id = $2 FOR UPDATE`,
      [organizationId, id],
    );
    return row ? reportOf(row) : null;
  }

  async list(
    organizationId: string,
    filter: { status?: PaymentReportStatus; reportedBy?: string; loanId?: string },
  ): Promise<PaymentReport[]> {
    const rows = await selectRows(
      this.db,
      `SELECT ${COLUMNS} FROM reported_payments
       WHERE organization_id = $1 AND ($2::text IS NULL OR status = $2)
         AND ($3::text IS NULL OR reported_by::text = $3) AND ($4::text IS NULL OR loan_id::text = $4)
       ORDER BY created_at DESC, id DESC LIMIT 200`,
      [organizationId, filter.status ?? null, filter.reportedBy ?? null, filter.loanId ?? null],
    );
    return rows.map(reportOf);
  }

  async markApproved(
    organizationId: string,
    id: string,
    decision: { decidedBy: string; decidedOn: string; note: string | null; paymentId: string },
  ): Promise<void> {
    await runStatement(
      this.db,
      `UPDATE reported_payments
         SET status = 'APPROVED', decided_by = $3, decided_on = $4::date, decision_note = $5, payment_id = $6
       WHERE organization_id = $1 AND id = $2 AND status = 'PENDING'`,
      [organizationId, id, decision.decidedBy, decision.decidedOn, decision.note, decision.paymentId],
    );
  }

  async markRejected(
    organizationId: string,
    id: string,
    decision: { decidedBy: string; decidedOn: string; note: string },
  ): Promise<void> {
    await runStatement(
      this.db,
      `UPDATE reported_payments
         SET status = 'REJECTED', decided_by = $3, decided_on = $4::date, decision_note = $5
       WHERE organization_id = $1 AND id = $2 AND status = 'PENDING'`,
      [organizationId, id, decision.decidedBy, decision.decidedOn, decision.note],
    );
  }
}
