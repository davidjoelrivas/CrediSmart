import { isBalanced } from "@app/domain";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CreateBorrower, UpdateBorrower } from "../../../borrowers/application/borrower-use-cases";
import { RegisterPayment } from "../../../collections/application/register-payment";
import { ApproveLoan } from "../../../lending/application/approve-loan";
import { DisburseLoan } from "../../../lending/application/disburse-loan";
import { PostgresLegalCapProvider } from "../../../lending/infrastructure/postgres/postgres-loan-support";
import type { RequestContext } from "../../../../shared/application/ports";
import { RandomVerificationCodes } from "../../../../shared/infrastructure/crypto/random-verification-codes";
import { FixedClock } from "../../../../shared/infrastructure/memory/in-memory-database";
import { createPool } from "../../../../shared/infrastructure/postgres/connection";
import { PostgresDatabase } from "../../../../shared/infrastructure/postgres/postgres-database";
import { runStatement, selectRows } from "../../../../shared/infrastructure/postgres/sql";
import { newUuidV7, UuidV7Generator } from "../../../../shared/infrastructure/postgres/uuid";
import { standardTerms } from "../../../../testing/harness";
import { seedOrganization, testCipher, testDatabaseConfig } from "../../../../testing/postgres/test-database";
import { ApplyPayroll, PayrollQueries } from "../../application/payroll-use-cases";
import { PostgresPayrollRepository } from "./postgres-payroll-repository";

let pool: Pool;
let database: PostgresDatabase;

beforeAll(() => {
  pool = createPool(testDatabaseConfig());
  database = new PostgresDatabase(pool, testCipher);
});

afterAll(async () => {
  await database.close();
});

/** Una empresa con su dueña y un colaborador con crédito desembolsado (4 cuotas quincenales de L 2,750). */
async function company() {
  const { organizationId, borrowerId } = await seedOrganization(pool);
  const ownerId = newUuidV7();
  await runStatement(pool, "INSERT INTO users (id, organization_id, role, full_name, email, password_hash) VALUES ($1, $2, 'OWNER', 'Dueña', $3, 'x')", [ownerId, organizationId, `d-${ownerId}@prueba.test`]);
  await runStatement(pool, "UPDATE borrowers SET employee_code = 'EMP-001' WHERE id = $1", [borrowerId]);
  const context: RequestContext = { organizationId, actorId: ownerId };
  const unitOfWork = database.unitOfWork();
  const clock = new FixedClock("2026-12-01");
  const ids = new UuidV7Generator();
  const legalCap = new PostgresLegalCapProvider(pool);
  const loan = await new ApproveLoan({ unitOfWork, clock, ids, legalCap, requireFunds: false }).execute(context, { borrowerId, terms: standardTerms() });
  await new DisburseLoan({ unitOfWork, clock, requireFunds: false }).execute(context, { loanId: loan.id, method: "CASH" });
  const registerPayment = new RegisterPayment({ unitOfWork, clock, ids, verificationCodes: new RandomVerificationCodes() });
  const payDate = loan.balances[0]!.dueDate;
  clock.date = payDate;
  return {
    organizationId,
    borrowerId,
    context,
    loan,
    payDate,
    queries: new PayrollQueries({ unitOfWork, clock }),
    apply: new ApplyPayroll({ unitOfWork, clock, registerPayment }),
  };
}

describe("PostgreSQL: planilla de deducciones", () => {
  it("aplica la planilla con su pago, recibo y asiento, y la deducción no se puede modificar ni borrar", async () => {
    const { organizationId, context, loan, payDate, queries, apply } = await company();

    const preview = await queries.preview(context, payDate);
    expect(preview.rows).toEqual([expect.objectContaining({ employeeCode: "EMP-001", installments: [1], amountCents: 275_000, applied: false })]);

    expect(await apply.execute(context, payDate)).toEqual({ payDate, applied: 1, appliedCents: 275_000, alreadyApplied: 0 });

    const after = await queries.preview(context, payDate);
    expect(after.rows[0]).toMatchObject({ applied: true, installments: [1], principalCents: 250_000, interestCents: 25_000, lateFeeCents: 0 });
    expect(after.rows[0]?.receiptFolio).toMatch(/^REC-\d{6}$/);
    expect(isBalanced(await database.repositories().ledger.entriesOf(organizationId))).toBe(true);
    expect(await queries.runs(context)).toEqual([expect.objectContaining({ payDate, count: 1, totalCents: 275_000 })]);

    await expect(runStatement(pool, "UPDATE payroll_deductions SET amount_cents = 1 WHERE loan_id = $1", [loan.id])).rejects.toThrow();
    await expect(runStatement(pool, "DELETE FROM payroll_deductions WHERE loan_id = $1", [loan.id])).rejects.toThrow();
  });

  it("dos personas aplicando la misma planilla a la vez cobran una sola vez", async () => {
    const { organizationId, context, loan, payDate, apply } = await company();

    const results = await Promise.all([apply.execute(context, payDate), apply.execute(context, payDate)]);

    expect(results.map((result) => result.applied).sort()).toEqual([0, 1]);
    const [row] = await selectRows(pool, "SELECT count(*) AS payments FROM payments WHERE organization_id = $1 AND loan_id = $2", [organizationId, loan.id]);
    expect(Number(row?.payments)).toBe(1);
  });

  it("la llave (negocio, fecha, crédito) no admite una segunda deducción y un pago de otro negocio no se puede enlazar", async () => {
    const mine = await company();
    const other = await company();
    await mine.apply.execute(mine.context, mine.payDate);
    const repository = new PostgresPayrollRepository(pool);
    const [payment] = await selectRows(pool, "SELECT id FROM payments WHERE organization_id = $1", [mine.organizationId]);
    const base = {
      payDate: mine.payDate,
      installmentNumbers: [1],
      principalCents: 250_000,
      interestCents: 25_000,
      lateFeeCents: 0,
      amountCents: 275_000,
    };

    await expect(
      repository.record({ ...base, organizationId: mine.organizationId, loanId: mine.loan.id, paymentId: String(payment?.id), appliedBy: mine.context.actorId }),
    ).rejects.toThrow();
    // El crédito es del otro negocio, pero el pago no: la llave compuesta lo rechaza.
    await expect(
      repository.record({ ...base, organizationId: other.organizationId, loanId: other.loan.id, paymentId: String(payment?.id), appliedBy: other.context.actorId }),
    ).rejects.toThrow();
    // Un monto que no cuadra con su desglose tampoco entra.
    await other.apply.execute(other.context, other.payDate);
    const [otherPayment] = await selectRows(pool, "SELECT id FROM payments WHERE organization_id = $1", [other.organizationId]);
    await expect(
      runStatement(
        pool,
        `INSERT INTO payroll_deductions (organization_id, pay_date, loan_id, payment_id, installment_numbers, principal_cents, interest_cents, late_fee_cents, amount_cents, applied_by)
         VALUES ($1, '2026-12-31', $2, $3, '{2}', 250000, 25000, 0, 999, $4)`,
        [other.organizationId, other.loan.id, String(otherPayment?.id), other.context.actorId],
      ),
    ).rejects.toThrow(/ck_payroll_deductions_amount/);
    expect(await repository.isApplied(other.organizationId, "2026-12-31", other.loan.id)).toBe(false);
    expect((await repository.appliedOn(mine.organizationId, mine.payDate)).size).toBe(1);
  });

  it("el código de empleado es único por negocio sin importar mayúsculas", async () => {
    const mine = await company();
    const other = await company();
    const repositories = database.repositories();

    expect(await repositories.borrowers.employeeCodeTaken(mine.organizationId, "emp-001", null)).toBe(true);
    expect(await repositories.borrowers.employeeCodeTaken(mine.organizationId, "EMP-001", mine.borrowerId)).toBe(false);
    expect((await repositories.borrowers.collaboratorsByIds(other.organizationId, [mine.borrowerId])).size).toBe(0);
    expect((await repositories.borrowers.collaboratorsByIds(mine.organizationId, [mine.borrowerId])).get(mine.borrowerId)).toEqual({ fullName: "Cliente de prueba", employeeCode: "EMP-001" });
    // Se guarda y se cambia con los casos de uso de siempre.
    const deps = { unitOfWork: database.unitOfWork(), clock: new FixedClock("2026-12-01"), ids: new UuidV7Generator() };
    const created = await new CreateBorrower(deps).execute(mine.context, { fullName: "Rosa Díaz", nationalId: "0801-1990-55555", privacyConsent: true, employeeCode: "EMP-777" });
    expect((await repositories.borrowers.findById(mine.organizationId, created.id))?.employeeCode).toBe("EMP-777");
    await new UpdateBorrower(deps).execute(mine.context, { borrowerId: created.id, employeeCode: "EMP-778" });
    expect((await repositories.borrowers.findById(mine.organizationId, created.id))?.employeeCode).toBe("EMP-778");
    await expect(new UpdateBorrower(deps).execute(mine.context, { borrowerId: created.id, employeeCode: "emp-001" })).rejects.toThrow("Ya tienes a alguien con el código de empleado");
    await expect(
      runStatement(pool, "INSERT INTO borrowers (id, organization_id, full_name, national_id_enc, national_id_hash, employee_code) VALUES ($1, $2, 'Otra', '\\x00', $3, 'Emp-001')", [newUuidV7(), mine.organizationId, newUuidV7()]),
    ).rejects.toThrow();
  });
});
