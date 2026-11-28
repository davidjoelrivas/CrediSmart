import { Money } from "@app/domain";
import { describe, expect, it } from "vitest";
import { ConflictError, NotFoundError, ValidationError } from "../../../shared/application/errors";
import { contextOf, createHarness, standardTerms } from "../../../testing/harness";

/** Vencimientos: 15 y 29 dic, 12 y 26 ene. Hoy es 20 dic: la primera cuota ya está vencida y con mora. */
async function overdueLoan() {
  const harness = createHarness({ today: "2026-12-01" });
  const loan = await harness.approveLoan.execute(contextOf(), {
    borrowerId: "b-1",
    terms: standardTerms(),
    lateFee: { type: "PERCENT_OF_OVERDUE", rateBp: 500 },
    graceDays: 0,
  });
  await harness.disburseLoan.execute(contextOf(), { loanId: loan.id, method: "CASH" });
  harness.clock.date = "2026-12-20";
  await harness.accrueLateFees.execute(contextOf());
  return { harness, loan };
}

describe("ExtendLoan", () => {
  it("corre las fechas, no cambia lo que se debe y deja el motivo en la bitácora", async () => {
    const { harness, loan } = await overdueLoan();
    const before = await harness.loanQueries.get(contextOf(), loan.id);

    const updated = await harness.extendLoan.execute(contextOf("org-1", "owner-3"), { loanId: loan.id, fromInstallment: 1, days: 14, waiveLateFees: false, reason: "El cliente tuvo una emergencia" });

    expect(updated.balances.map((balance) => balance.dueDate)).toEqual(["2025-12-29".replace("2025", "2026"), "2027-01-12", "2027-01-26", "2027-02-09"]);
    const after = await harness.loanQueries.get(contextOf(), loan.id);
    expect(after.outstandingCents).toBe(before.outstandingCents);
    const records = await harness.repositories.audit.recordsOf("org-1");
    expect(records.at(-1)).toMatchObject({ action: "LOAN_EXTENDED", actorId: "owner-3", details: { days: 14, shifted: 4, reason: "El cliente tuvo una emergencia" } });
  });

  it("después de la prórroga la cuota ya no aparece atrasada", async () => {
    const { harness, loan } = await overdueLoan();
    expect((await harness.loanQueries.get(contextOf(), loan.id)).daysOverdue).toBe(5);

    await harness.extendLoan.execute(contextOf(), { loanId: loan.id, fromInstallment: 1, days: 14, waiveLateFees: false, reason: "Acuerdo con el cliente" });

    expect((await harness.loanQueries.get(contextOf(), loan.id)).daysOverdue).toBe(0);
  });

  it("puede perdonar la mora acumulada o dejarla, según se decida", async () => {
    const { harness, loan } = await overdueLoan();
    const mora = (await harness.repositories.loans.findById("org-1", loan.id))!.balances[0]!.lateFeeDue.toCents();
    expect(mora).toBeGreaterThan(0);

    const kept = await harness.extendLoan.execute(contextOf(), { loanId: loan.id, fromInstallment: 1, days: 7, waiveLateFees: false, reason: "Primera prórroga" });
    expect(kept.balances[0]!.lateFeeDue.toCents()).toBe(mora);

    const waived = await harness.extendLoan.execute(contextOf(), { loanId: loan.id, fromInstallment: 1, days: 7, waiveLateFees: true, reason: "Se perdona la mora" });
    expect(waived.balances[0]!.lateFeeDue.toCents()).toBe(0);
  });

  it("exige motivo y valida cuotas, días y estado del préstamo", async () => {
    const { harness, loan } = await overdueLoan();
    const extend = (overrides: object) =>
      harness.extendLoan.execute(contextOf(), { loanId: loan.id, fromInstallment: 1, days: 7, waiveLateFees: false, reason: "Motivo válido", ...overrides });

    await expect(extend({ reason: "no" })).rejects.toBeInstanceOf(ValidationError);
    await expect(extend({ days: 200 })).rejects.toBeInstanceOf(ValidationError);
    await expect(extend({ fromInstallment: 9 })).rejects.toBeInstanceOf(ValidationError);
    const pending = await harness.approveLoan.execute(contextOf(), { borrowerId: "b-1", terms: standardTerms() });
    await expect(harness.extendLoan.execute(contextOf(), { loanId: pending.id, fromInstallment: 1, days: 7, waiveLateFees: false, reason: "Motivo válido" })).rejects.toBeInstanceOf(ConflictError);
    await expect(harness.extendLoan.execute(contextOf("org-2"), { loanId: loan.id, fromInstallment: 1, days: 7, waiveLateFees: false, reason: "Motivo válido" })).rejects.toBeInstanceOf(NotFoundError);
  });

  it("una cuota ya pagada no se puede correr", async () => {
    const { harness, loan } = await overdueLoan();
    await harness.registerPayment.execute(contextOf(), { loanId: loan.id, amount: Money.fromLempiras("3000"), method: "CASH", idempotencyKey: "pago-uno-1" });

    await expect(
      harness.extendLoan.execute(contextOf(), { loanId: loan.id, fromInstallment: 1, days: 7, waiveLateFees: false, reason: "Motivo válido" }),
    ).rejects.toThrow(/ya está pagada/);
  });
});
