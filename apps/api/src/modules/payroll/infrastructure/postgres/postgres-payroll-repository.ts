import { asNullableString, asNumber, asString, runStatement, selectRows, type Executor, type Row } from "../../../../shared/infrastructure/postgres/sql";
import type { PayrollRepository } from "../../application/ports";
import type { AppliedDeduction, PayrollDeductionRecord, PayrollRunSummary } from "../../domain/payroll";

const DEDUCTION_COLUMNS = `d.organization_id, d.pay_date, d.loan_id, d.payment_id, d.installment_numbers, d.principal_cents, d.interest_cents,
  d.late_fee_cents, d.amount_cents, d.applied_by`;

function appliedOf(row: Row): AppliedDeduction {
  const folio = asNullableString(row.folio);
  return {
    organizationId: asString(row.organization_id),
    payDate: asString(row.pay_date),
    loanId: asString(row.loan_id),
    paymentId: asString(row.payment_id),
    installmentNumbers: (row.installment_numbers as unknown[]).map(asNumber),
    principalCents: asNumber(row.principal_cents),
    interestCents: asNumber(row.interest_cents),
    lateFeeCents: asNumber(row.late_fee_cents),
    amountCents: asNumber(row.amount_cents),
    appliedBy: asString(row.applied_by),
    receiptFolio: folio === null ? null : asNumber(folio),
  };
}

/** Deducciones de planilla en Postgres. Siempre filtrado por negocio; la tabla no admite cambios ni borrados (trigger). */
export class PostgresPayrollRepository implements PayrollRepository {
  constructor(private readonly db: Executor) {}

  async record(deduction: PayrollDeductionRecord): Promise<void> {
    await runStatement(
      this.db,
      `INSERT INTO payroll_deductions
         (organization_id, pay_date, loan_id, payment_id, installment_numbers, principal_cents, interest_cents, late_fee_cents, amount_cents, applied_by)
       VALUES ($1, $2::date, $3, $4, $5::integer[], $6, $7, $8, $9, $10)`,
      [
        deduction.organizationId,
        deduction.payDate,
        deduction.loanId,
        deduction.paymentId,
        deduction.installmentNumbers,
        deduction.principalCents,
        deduction.interestCents,
        deduction.lateFeeCents,
        deduction.amountCents,
        deduction.appliedBy,
      ],
    );
  }

  async isApplied(organizationId: string, payDate: string, loanId: string): Promise<boolean> {
    const [row] = await selectRows(
      this.db,
      "SELECT 1 AS applied FROM payroll_deductions WHERE organization_id = $1 AND pay_date = $2::date AND loan_id = $3",
      [organizationId, payDate, loanId],
    );
    return Boolean(row);
  }

  async appliedOn(organizationId: string, payDate: string): Promise<Map<string, AppliedDeduction>> {
    const rows = await selectRows(
      this.db,
      `SELECT ${DEDUCTION_COLUMNS}, r.folio
         FROM payroll_deductions d
         LEFT JOIN receipts r ON r.organization_id = d.organization_id AND r.payment_id = d.payment_id
        WHERE d.organization_id = $1 AND d.pay_date = $2::date`,
      [organizationId, payDate],
    );
    return new Map(rows.map((row) => [asString(row.loan_id), appliedOf(row)]));
  }

  async runs(organizationId: string, limit: number): Promise<PayrollRunSummary[]> {
    const rows = await selectRows(
      this.db,
      `SELECT pay_date, count(*) AS count, sum(amount_cents) AS total_cents, max(created_at) AS last_applied_at
         FROM payroll_deductions
        WHERE organization_id = $1
        GROUP BY pay_date
        ORDER BY pay_date DESC
        LIMIT $2`,
      [organizationId, limit],
    );
    return rows.map((row) => ({
      payDate: asString(row.pay_date),
      count: asNumber(row.count),
      totalCents: asNumber(row.total_cents),
      lastAppliedAt: new Date(row.last_applied_at as Date).toISOString(),
    }));
  }
}
