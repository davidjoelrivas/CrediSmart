import {
  Money,
  parseLateFeeConfig,
  type Frequency,
  type InstallmentBalance,
  type InterestMethod,
} from "@app/domain";
import type { LoanRepository } from "../../application/ports";
import type { Loan, LoanStatus } from "../../domain/loan";
import {
  asNullableString,
  asNumber,
  asString,
  runStatement,
  selectRows,
  type Executor,
  type Row,
} from "../../../../shared/infrastructure/postgres/sql";

const LOAN_COLUMNS = `id, organization_id, borrower_id, code, principal, rate_bp, rate_period, payment_frequency,
  installments_count, interest_method, start_date, apr_bp, apr_cap_override_reason, status,
  approved_on, disbursed_on, closed_on, late_fee_policy, grace_days`;

function balanceOf(row: Row): InstallmentBalance {
  return {
    number: asNumber(row.number),
    dueDate: asString(row.due_date),
    principalDue: Money.fromCents(asNumber(row.principal_due)),
    interestDue: Money.fromCents(asNumber(row.interest_due)),
    lateFeeDue: Money.fromCents(asNumber(row.late_fee_due)),
    principalPaid: Money.fromCents(asNumber(row.principal_paid)),
    interestPaid: Money.fromCents(asNumber(row.interest_paid)),
    lateFeePaid: Money.fromCents(asNumber(row.late_fee_paid)),
  };
}

function loanOf(row: Row, balances: InstallmentBalance[]): Loan {
  return {
    id: asString(row.id),
    organizationId: asString(row.organization_id),
    borrowerId: asString(row.borrower_id),
    code: asString(row.code),
    terms: {
      principal: Money.fromCents(asNumber(row.principal)),
      rateBp: asNumber(row.rate_bp),
      ratePeriod: asString(row.rate_period) as Frequency,
      paymentFrequency: asString(row.payment_frequency) as Frequency,
      installments: asNumber(row.installments_count),
      interestMethod: asString(row.interest_method) as InterestMethod,
      startDate: asString(row.start_date),
    },
    aprBp: asNumber(row.apr_bp),
    aprCapOverrideReason: asNullableString(row.apr_cap_override_reason),
    lateFee: parseLateFeeConfig(row.late_fee_policy),
    graceDays: asNumber(row.grace_days),
    status: asString(row.status) as LoanStatus,
    balances,
    approvedOn: asString(row.approved_on),
    disbursedOn: asNullableString(row.disbursed_on),
    closedOn: asNullableString(row.closed_on),
  };
}

/**
 * Préstamos en Postgres. Cuando se usa dentro de una transacción (`lockRows`), leer un préstamo
 * bloquea su fila (`FOR UPDATE`): dos pagos simultáneos sobre el mismo préstamo se atienden uno tras otro.
 */
export class PostgresLoanRepository implements LoanRepository {
  constructor(
    private readonly db: Executor,
    private readonly lockRows: boolean,
  ) {}

  async save(loan: Loan): Promise<void> {
    const terms = loan.terms;
    // Las condiciones pactadas no cambian: al volver a guardar solo se actualiza el estado.
    await runStatement(
      this.db,
      `INSERT INTO loans (${LOAN_COLUMNS})
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
       ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, disbursed_on = EXCLUDED.disbursed_on,
         closed_on = EXCLUDED.closed_on`,
      [
        loan.id,
        loan.organizationId,
        loan.borrowerId,
        loan.code,
        terms.principal.toCents(),
        terms.rateBp,
        terms.ratePeriod,
        terms.paymentFrequency,
        terms.installments,
        terms.interestMethod ?? "FLAT",
        terms.startDate,
        loan.aprBp,
        loan.aprCapOverrideReason,
        loan.status,
        loan.approvedOn,
        loan.disbursedOn,
        loan.closedOn,
        JSON.stringify(loan.lateFee),
        loan.graceDays,
      ],
    );

    for (const balance of loan.balances) {
      await runStatement(
        this.db,
        `INSERT INTO installments
           (loan_id, number, organization_id, due_date, principal_due, interest_due, late_fee_due,
            principal_paid, interest_paid, late_fee_paid)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT (loan_id, number) DO UPDATE SET due_date = EXCLUDED.due_date, interest_due = EXCLUDED.interest_due, late_fee_due = EXCLUDED.late_fee_due,
           principal_paid = EXCLUDED.principal_paid, interest_paid = EXCLUDED.interest_paid,
           late_fee_paid = EXCLUDED.late_fee_paid`,
        [
          loan.id,
          balance.number,
          loan.organizationId,
          balance.dueDate,
          balance.principalDue.toCents(),
          balance.interestDue.toCents(),
          balance.lateFeeDue.toCents(),
          balance.principalPaid.toCents(),
          balance.interestPaid.toCents(),
          balance.lateFeePaid.toCents(),
        ],
      );
    }
  }

  async findById(organizationId: string, id: string): Promise<Loan | null> {
    const lock = this.lockRows ? " FOR UPDATE" : "";
    const [row] = await selectRows(
      this.db,
      `SELECT ${LOAN_COLUMNS} FROM loans WHERE organization_id = $1 AND id = $2${lock}`,
      [organizationId, id],
    );
    if (!row) {
      return null;
    }
    const installments = await selectRows(
      this.db,
      `SELECT number, due_date, principal_due, interest_due, late_fee_due, principal_paid,
              interest_paid, late_fee_paid
       FROM installments WHERE loan_id = $1 ORDER BY number`,
      [id],
    );
    return loanOf(row, installments.map(balanceOf));
  }

  async listByOrganization(organizationId: string): Promise<Loan[]> {
    const loans = await selectRows(
      this.db,
      `SELECT ${LOAN_COLUMNS} FROM loans WHERE organization_id = $1 ORDER BY created_at, code`,
      [organizationId],
    );
    const installments = await selectRows(
      this.db,
      `SELECT loan_id, number, due_date, principal_due, interest_due, late_fee_due, principal_paid,
              interest_paid, late_fee_paid
       FROM installments WHERE organization_id = $1 ORDER BY loan_id, number`,
      [organizationId],
    );

    const byLoan = new Map<string, InstallmentBalance[]>();
    for (const row of installments) {
      const loanId = asString(row.loan_id);
      byLoan.set(loanId, [...(byLoan.get(loanId) ?? []), balanceOf(row)]);
    }
    return loans.map((row) => loanOf(row, byLoan.get(asString(row.id)) ?? []));
  }
  /** Una página de préstamos (los más nuevos primero), con su total, sin cargar los demás. */
  async listPage(
    organizationId: string,
    filter: { status?: LoanStatus; borrowerId?: string; collectorId?: string },
    limit: number,
    offset: number,
  ): Promise<{ loans: Loan[]; total: number }> {
    const params = [organizationId, filter.status ?? null, filter.borrowerId ?? null, filter.collectorId ?? null];
    // Con cobrador ($4): solo los préstamos de los clientes de su cartera.
    const [count] = await selectRows(
      this.db,
      `SELECT count(*)::int AS total FROM loans WHERE organization_id = $1 AND ($2::text IS NULL OR status = $2) AND ($3::uuid IS NULL OR borrower_id = $3) AND ($4::uuid IS NULL OR borrower_id IN (SELECT id FROM borrowers WHERE organization_id = $1 AND collector_id = $4))`,
      params,
    );
    const loans = await selectRows(
      this.db,
      `SELECT ${LOAN_COLUMNS} FROM loans
       WHERE organization_id = $1 AND ($2::text IS NULL OR status = $2) AND ($3::uuid IS NULL OR borrower_id = $3) AND ($4::uuid IS NULL OR borrower_id IN (SELECT id FROM borrowers WHERE organization_id = $1 AND collector_id = $4))
       ORDER BY code DESC LIMIT $5 OFFSET $6`,
      [...params, limit, offset],
    );
    if (loans.length === 0) {
      return { loans: [], total: asNumber(count?.total ?? 0) };
    }
    const installments = await selectRows(
      this.db,
      `SELECT loan_id, number, due_date, principal_due, interest_due, late_fee_due, principal_paid,
              interest_paid, late_fee_paid
       FROM installments WHERE organization_id = $1 AND loan_id = ANY($2::uuid[]) ORDER BY loan_id, number`,
      [organizationId, loans.map((row) => asString(row.id))],
    );
    const byLoan = new Map<string, InstallmentBalance[]>();
    for (const row of installments) {
      const loanId = asString(row.loan_id);
      byLoan.set(loanId, [...(byLoan.get(loanId) ?? []), balanceOf(row)]);
    }
    return { loans: loans.map((row) => loanOf(row, byLoan.get(asString(row.id)) ?? [])), total: asNumber(count?.total ?? 0) };
  }
}
