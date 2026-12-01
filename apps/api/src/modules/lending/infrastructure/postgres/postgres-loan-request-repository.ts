import { Money } from "@app/domain";
import {
  asNullableString,
  asNumber,
  asString,
  runStatement,
  selectRows,
  type Executor,
  type Row,
} from "../../../../shared/infrastructure/postgres/sql";
import type { LoanRequestRepository } from "../../application/ports";
import type { LoanRequest, LoanRequestStatus, RequestFrequency } from "../../domain/loan-request";

const REQUEST_COLUMNS = `id, organization_id, borrower_id, requested_by, amount, installments, payment_frequency, purpose, status,
  decided_by, to_char(decided_on, 'YYYY-MM-DD') AS decided_on, decision_note,
  to_char(created_at AT TIME ZONE 'America/Tegucigalpa', 'YYYY-MM-DD') AS created_on`;

function requestOf(row: Row): LoanRequest {
  return {
    id: asString(row.id),
    organizationId: asString(row.organization_id),
    borrowerId: asString(row.borrower_id),
    requestedBy: asString(row.requested_by),
    amount: Money.fromCents(asNumber(row.amount)),
    installments: asNumber(row.installments),
    paymentFrequency: asString(row.payment_frequency) as RequestFrequency,
    purpose: asNullableString(row.purpose),
    status: asString(row.status) as LoanRequestStatus,
    decidedBy: asNullableString(row.decided_by),
    decidedOn: asNullableString(row.decided_on),
    decisionNote: asNullableString(row.decision_note),
    createdOn: asString(row.created_on),
  };
}

export class PostgresLoanRequestRepository implements LoanRequestRepository {
  constructor(private readonly db: Executor) {}

  async save(request: LoanRequest): Promise<void> {
    await runStatement(
      this.db,
      `INSERT INTO loan_requests (id, organization_id, borrower_id, requested_by, amount, installments, payment_frequency, purpose)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [request.id, request.organizationId, request.borrowerId, request.requestedBy, request.amount.toCents(), request.installments, request.paymentFrequency, request.purpose],
    );
  }

  async findById(organizationId: string, id: string): Promise<LoanRequest | null> {
    const [row] = await selectRows(this.db, `SELECT ${REQUEST_COLUMNS} FROM loan_requests WHERE organization_id = $1 AND id = $2`, [organizationId, id]);
    return row ? requestOf(row) : null;
  }

  async list(organizationId: string, filter: { status?: LoanRequestStatus; requestedBy?: string }): Promise<LoanRequest[]> {
    const rows = await selectRows(
      this.db,
      `SELECT ${REQUEST_COLUMNS} FROM loan_requests
       WHERE organization_id = $1 AND ($2::text IS NULL OR status = $2) AND ($3::text IS NULL OR requested_by::text = $3)
       ORDER BY created_at DESC, id DESC LIMIT 500`,
      [organizationId, filter.status ?? null, filter.requestedBy ?? null],
    );
    return rows.map(requestOf);
  }

  async closeIfPending(
    organizationId: string,
    id: string,
    result: { status: Exclude<LoanRequestStatus, "PENDING">; decidedBy: string | null; decidedOn: string | null; note: string | null },
  ): Promise<boolean> {
    const changed = await runStatement(
      this.db,
      `UPDATE loan_requests SET status = $3, decided_by = $4, decided_on = $5::date, decision_note = $6
       WHERE organization_id = $1 AND id = $2 AND status = 'PENDING'`,
      [organizationId, id, result.status, result.decidedBy, result.decidedOn, result.note],
    );
    return changed === 1;
  }
}
