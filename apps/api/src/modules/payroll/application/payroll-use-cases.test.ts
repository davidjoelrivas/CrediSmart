import { ACCOUNT_CODES, InvalidPayrollError, Money, statusOf } from "@app/domain";
import { describe, expect, it } from "vitest";
import { contextOf, createHarness, standardTerms } from "../../../testing/harness";
import { RegisterPayment } from "../../collections/application/register-payment";
import { ApplyPayroll, PayrollQueries, payrollIdempotencyKey } from "./payroll-use-cases";

type Harness = ReturnType<typeof createHarness>;

/** Una empresa con dos colaboradores con crédito: «borrower-1» (EMP-002) y «b-1» (EMP-001). Cuotas quincenales de L 2,750. */
async function company(today = "2026-12-01") {
  const harness = createHarness({ today });
  const borrowers = harness.repositories.borrowers;
  await borrowers.save({ ...(await borrowers.findById("org-1", "borrower-1"))!, fullName: "Ana Pérez", employeeCode: "EMP-002" });
  await borrowers.save({ ...(await borrowers.findById("org-1", "b-1"))!, fullName: "Luis Gómez", employeeCode: "EMP-001" });
  const loans = [];
  for (const borrowerId of ["borrower-1", "b-1"]) {
    const loan = await harness.approveLoan.execute(contextOf(), { borrowerId, terms: standardTerms() });
    await harness.disburseLoan.execute(contextOf(), { loanId: loan.id, method: "CASH" });
    loans.push((await harness.repositories.loans.findById("org-1", loan.id))!);
  }
  const queries = new PayrollQueries({ unitOfWork: harness.unitOfWork, clock: harness.clock });
  const apply = new ApplyPayroll({ unitOfWork: harness.unitOfWork, clock: harness.clock, registerPayment: harness.registerPayment });
  return { harness, queries, apply, ana: loans[0]!, luis: loans[1]! };
}

const firstDue = (loan: { balances: ReadonlyArray<{ dueDate: string }> }) => loan.balances[0]!.dueDate;
const secondDue = (loan: { balances: ReadonlyArray<{ dueDate: string }> }) => loan.balances[1]!.dueDate;
const moveTo = (harness: Harness, date: string) => {
  harness.clock.date = date;
};

describe("PayrollQueries: la planilla de una fecha de pago", () => {
  it("lista lo vencido hasta ese día por colaborador, ordenado por código de empleado; antes del día no se puede aplicar", async () => {
    const { queries, ana } = await company();
    const payDate = firstDue(ana);

    const preview = await queries.preview(contextOf(), payDate);

    expect(preview.rows.map((row) => [row.employeeCode, row.borrowerName, row.installments, row.amountCents, row.applied])).toEqual([
      ["EMP-001", "Luis Gómez", [1], 275_000, false],
      ["EMP-002", "Ana Pérez", [1], 275_000, false],
    ]);
    expect(preview.rows[0]).toMatchObject({ principalCents: 250_000, interestCents: 25_000, lateFeeCents: 0, receiptFolio: null });
    expect(preview).toMatchObject({ pendingCount: 2, pendingCents: 550_000, appliedCount: 0, appliedCents: 0, canApply: false });
  });

  it("un día antes del primer vencimiento no hay nada que descontar; dos vencimientos juntos se descuentan en una sola línea", async () => {
    const { queries, ana } = await company();

    const before = await queries.preview(contextOf(), "2026-12-02");
    expect(before.rows).toEqual([]);
    expect(before.canApply).toBe(false);

    const both = await queries.preview(contextOf(), secondDue(ana));
    expect(both.rows.map((row) => [row.installments, row.amountCents])).toEqual([
      [[1, 2], 550_000],
      [[1, 2], 550_000],
    ]);
  });

  it("lo ya pagado no se vuelve a descontar (un abono parcial deja solo lo que falta)", async () => {
    const { harness, queries, ana } = await company();
    moveTo(harness, firstDue(ana));
    await harness.registerPayment.execute(contextOf(), { loanId: ana.id, amount: Money.fromLempiras("1000"), method: "CASH", idempotencyKey: "abono" });

    const preview = await queries.preview(contextOf(), firstDue(ana));

    expect(preview.rows.find((row) => row.loanId === ana.id)?.amountCents).toBe(175_000);
  });

  it("rechaza una fecha inválida y no muestra lo de otro negocio", async () => {
    const { queries, ana } = await company();

    await expect(queries.preview(contextOf(), "2026-02-30")).rejects.toThrow(InvalidPayrollError);
    expect((await queries.preview(contextOf("org-2"), secondDue(ana))).rows).toEqual([]);
  });
});

describe("ApplyPayroll: aplicar la planilla", () => {
  it("registra un pago con su recibo por colaborador, en Bancos y con la referencia de la planilla", async () => {
    const { harness, queries, apply, ana, luis } = await company();
    const payDate = firstDue(ana);
    moveTo(harness, payDate);

    const result = await apply.execute(contextOf(), payDate);

    expect(result).toEqual({ payDate, applied: 2, appliedCents: 550_000, alreadyApplied: 0 });
    const payment = await harness.repositories.payments.findByIdempotencyKey("org-1", payrollIdempotencyKey(payDate, ana.id));
    expect(payment).toMatchObject({ method: "TRANSFER", reference: `Planilla ${payDate}`, receivedOn: payDate, receivedBy: "owner-1" });
    expect(await harness.repositories.receipts.findByPaymentId("org-1", payment!.id)).not.toBeNull();
    const saved = await harness.repositories.loans.findById("org-1", luis.id);
    expect(statusOf(saved!.balances[0]!)).toBe("PAID");
    expect(statusOf(saved!.balances[1]!)).toBe("PENDING");
    // El dinero entra a Bancos (lo retuvo la empresa del salario).
    const entries = await harness.repositories.ledger.entriesOf("org-1");
    const bankDebits = entries.flatMap((entry) => entry.lines).filter((line) => line.accountCode === ACCOUNT_CODES.BANK && !line.debit.isZero());
    expect(bankDebits.reduce((sum, line) => sum + line.debit.toCents(), 0)).toBe(550_000);

    const preview = await queries.preview(contextOf(), payDate);
    expect(preview.rows.every((row) => row.applied && row.receiptFolio?.startsWith("REC-"))).toBe(true);
    expect(preview).toMatchObject({ pendingCount: 0, appliedCount: 2, appliedCents: 550_000, canApply: false });
    const audit = await harness.repositories.audit.recordsOf("org-1");
    expect(audit.filter((record) => record.action === "PAYMENT_REGISTERED")).toHaveLength(2);
    expect(audit.find((record) => record.action === "PAYROLL_APPLIED")).toMatchObject({ entity: "payroll", entityId: payDate, details: { applied: 2, appliedCents: 550_000 } });
  });

  it("es idempotente: aplicarla otra vez no cobra dos veces y solo aplica lo que faltaba", async () => {
    const { harness, queries, apply, ana } = await company();
    const payDate = firstDue(ana);
    moveTo(harness, payDate);
    await apply.execute(contextOf(), payDate);

    const again = await apply.execute(contextOf(), payDate);

    expect(again).toEqual({ payDate, applied: 0, appliedCents: 0, alreadyApplied: 2 });
    expect(await harness.repositories.payments.listByLoan("org-1", ana.id)).toHaveLength(1);
    expect((await harness.repositories.audit.recordsOf("org-1")).filter((record) => record.action === "PAYROLL_APPLIED")).toHaveLength(1);
    expect(await queries.runs(contextOf())).toEqual([expect.objectContaining({ payDate, count: 2, totalCents: 550_000 })]);
  });

  it("es todo o nada: si un pago falla, no queda ninguno aplicado", async () => {
    const { harness, apply, ana } = await company();
    const payDate = firstDue(ana);
    moveTo(harness, payDate);
    let calls = 0;
    const failing = new RegisterPayment({ unitOfWork: harness.unitOfWork, clock: harness.clock, ids: { newId: () => `p-${++calls}` }, verificationCodes: { newCode: () => `c-${calls}` } });
    const original = failing.registerWithin.bind(failing);
    failing.registerWithin = async (...args) => {
      if (calls >= 1) {
        throw new Error("se cayó la conexión");
      }
      return original(...args);
    };
    const flaky = new ApplyPayroll({ unitOfWork: harness.unitOfWork, clock: harness.clock, registerPayment: failing });

    await expect(flaky.execute(contextOf(), payDate)).rejects.toThrow("se cayó la conexión");

    expect(await harness.repositories.payments.listRecent("org-1", 10)).toEqual([]);
    expect(await harness.repositories.payroll.appliedOn("org-1", payDate)).toEqual(new Map());
    // Después del corte, se aplica completa.
    expect((await apply.execute(contextOf(), payDate)).applied).toBe(2);
  });

  it("si a alguien se le descontó menos: se revierte su pago, se registra lo real y aplicarla otra vez no lo vuelve a cobrar", async () => {
    const { harness, queries, apply, ana } = await company();
    const payDate = firstDue(ana);
    moveTo(harness, payDate);
    await apply.execute(contextOf(), payDate);
    const payrollPayment = await harness.repositories.payments.findByIdempotencyKey("org-1", payrollIdempotencyKey(payDate, ana.id));

    await harness.reversePayment.execute(contextOf(), { paymentId: payrollPayment!.id, reason: "Recursos Humanos descontó L 1,000" });
    await harness.registerPayment.execute(contextOf(), { loanId: ana.id, amount: Money.fromLempiras("1000"), method: "TRANSFER", idempotencyKey: "lo-real" });
    const again = await apply.execute(contextOf(), payDate);

    expect(again).toEqual({ payDate, applied: 0, appliedCents: 0, alreadyApplied: 2 });
    const saved = await harness.repositories.loans.findById("org-1", ana.id);
    expect(saved!.balances[0]!.principalPaid.toCents() + saved!.balances[0]!.interestPaid.toCents()).toBe(100_000);
    // La planilla sigue diciendo lo que se descontó en esa fecha; lo pendiente va a la siguiente.
    expect((await queries.preview(contextOf(), payDate)).rows.find((row) => row.loanId === ana.id)?.applied).toBe(true);
    const next = await queries.preview(contextOf(), secondDue(ana));
    expect(next.rows.find((row) => row.loanId === ana.id)).toMatchObject({ installments: [1, 2], amountCents: 450_000, applied: false });
  });

  it("no se aplica antes del día de pago ni con una fecha inválida", async () => {
    const { apply, ana } = await company();

    await expect(apply.execute(contextOf(), firstDue(ana))).rejects.toThrow("La planilla se aplica el día de pago o después");
    await expect(apply.execute(contextOf(), "2026-13-01")).rejects.toThrow(InvalidPayrollError);
  });

  it("la última cuota cancela el crédito y la planilla lo sigue mostrando como aplicado", async () => {
    const { harness, queries, apply, ana } = await company();
    const last = ana.balances.at(-1)!.dueDate;
    moveTo(harness, last);

    const result = await apply.execute(contextOf(), last);

    expect(result.applied).toBe(2);
    expect((await harness.repositories.loans.findById("org-1", ana.id))?.status).toBe("PAID_OFF");
    const preview = await queries.preview(contextOf(), last);
    expect(preview.rows.map((row) => [row.installments, row.amountCents, row.applied])).toEqual([
      [[1, 2, 3, 4], 1_100_000, true],
      [[1, 2, 3, 4], 1_100_000, true],
    ]);
  });
});

describe("PayrollQueries: archivo para Recursos Humanos", () => {
  it("una fila por crédito con su total, y sin fórmulas ejecutables", async () => {
    const { harness, queries, ana } = await company();
    const borrowers = harness.repositories.borrowers;
    await borrowers.save({ ...(await borrowers.findById("org-1", "b-1"))!, fullName: "=HYPERLINK(\"x\")" });

    const file = await queries.csv(contextOf(), firstDue(ana));

    expect(file.filename).toBe(`planilla-${firstDue(ana)}.csv`);
    const lines = file.content.replace(/^﻿/, "").trim().split("\r\n");
    expect(lines[0]).toBe("Código de empleado,Colaborador,Crédito,Cuotas,Capital (L),Interés (L),Mora (L),Deducción (L),Estado,Recibo");
    expect(lines[1]).toContain(`EMP-001,"'=HYPERLINK(""x"")"`);
    expect(lines[1]).toContain("2500.00,250.00,0.00,2750.00,Por aplicar,");
    expect(lines.at(-1)).toBe(",Total,,,,,,5500.00,,");
  });
});
