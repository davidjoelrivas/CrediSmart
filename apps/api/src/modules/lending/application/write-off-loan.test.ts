import { Money, isBalanced, summarize } from "@app/domain";
import { describe, expect, it } from "vitest";
import { ConflictError, NotFoundError, ValidationError } from "../../../shared/application/errors";
import { contextOf, createHarness, standardTerms } from "../../../testing/harness";

async function activeLoan() {
  const harness = createHarness({ today: "2026-12-01" });
  await harness.recordCapitalMovement.execute(contextOf(), { type: "CONTRIBUTION", amount: Money.fromLempiras("100000"), method: "CASH" });
  const loan = await harness.approveLoan.execute(contextOf(), { borrowerId: "borrower-1", terms: standardTerms() });
  await harness.disburseLoan.execute(contextOf(), { loanId: loan.id, method: "CASH" });
  return { harness, loan };
}

describe("WriteOffLoan", () => {
  it("saca el capital pendiente de la cartera y lo registra como pérdida, sin descuadrar la contabilidad", async () => {
    const { harness, loan } = await activeLoan();
    // Se cobró una cuota: L 2,500 de capital y L 250 de interés.
    await harness.registerPayment.execute(contextOf(), { loanId: loan.id, amount: Money.fromLempiras("2750"), method: "CASH", receivedOn: "2026-12-01", idempotencyKey: "castigo-1" });

    const written = await harness.writeOffLoan.execute(contextOf(), { loanId: loan.id, reason: "El cliente se fue del país" });

    expect(written.status).toBe("WRITTEN_OFF");
    expect(written.closedOn).toBe("2026-12-01");
    const entries = await harness.repositories.ledger.entriesOf("org-1");
    const summary = summarize(entries);
    expect(summary.portfolio.toCents()).toBe(0);
    expect(summary.badDebtExpense.toCents()).toBe(750_000);
    // Ganó L 250 de interés y perdió L 7,500 de capital.
    expect(summary.netIncome.toCents()).toBe(25_000 - 750_000);
    expect(isBalanced(entries)).toBe(true);
  });

  it("deja el motivo y el monto en la bitácora", async () => {
    const { harness, loan } = await activeLoan();

    await harness.writeOffLoan.execute(contextOf("org-1", "owner-7"), { loanId: loan.id, reason: "Incobrable tras seis meses" });

    const records = await harness.repositories.audit.recordsOf("org-1");
    expect(records.at(-1)).toMatchObject({
      action: "LOAN_WRITTEN_OFF",
      actorId: "owner-7",
      entityId: loan.id,
      details: { principalCents: 1_000_000, reason: "Incobrable tras seis meses" },
    });
  });

  it("exige un motivo", async () => {
    const { harness, loan } = await activeLoan();

    await expect(harness.writeOffLoan.execute(contextOf(), { loanId: loan.id, reason: "  no " })).rejects.toThrow(ValidationError);
    expect((await harness.repositories.loans.findById("org-1", loan.id))?.status).toBe("ACTIVE");
  });

  it("no se castiga dos veces ni un préstamo que no está activo, y no duplica el asiento", async () => {
    const { harness, loan } = await activeLoan();
    const pending = await harness.approveLoan.execute(contextOf(), { borrowerId: "borrower-1", terms: standardTerms() });
    await harness.writeOffLoan.execute(contextOf(), { loanId: loan.id, reason: "Incobrable de verdad" });

    await expect(harness.writeOffLoan.execute(contextOf(), { loanId: loan.id, reason: "Otra vez, por error" })).rejects.toThrow(ConflictError);
    await expect(harness.writeOffLoan.execute(contextOf(), { loanId: pending.id, reason: "Todavía sin desembolsar" })).rejects.toThrow(ConflictError);

    expect((await harness.repositories.ledger.entriesOf("org-1")).filter((entry) => entry.description.startsWith("Castigo"))).toHaveLength(1);
  });

  it("un préstamo castigado ya no recibe pagos", async () => {
    const { harness, loan } = await activeLoan();
    await harness.writeOffLoan.execute(contextOf(), { loanId: loan.id, reason: "Incobrable de verdad" });

    await expect(
      harness.registerPayment.execute(contextOf(), { loanId: loan.id, amount: Money.fromLempiras("100"), method: "CASH", receivedOn: "2026-12-01", idempotencyKey: "tarde-1" }),
    ).rejects.toThrow();
  });

  it("no castiga el préstamo de otra organización", async () => {
    const { harness, loan } = await activeLoan();

    await expect(harness.writeOffLoan.execute(contextOf("org-2"), { loanId: loan.id, reason: "No es mío" })).rejects.toThrow(NotFoundError);
  });

  it("el tablero ya no cuenta el préstamo castigado como cartera en riesgo", async () => {
    const { harness, loan } = await activeLoan();
    harness.clock.date = "2027-03-01";
    const before = await harness.getDashboard.execute(contextOf());
    await harness.writeOffLoan.execute(contextOf(), { loanId: loan.id, reason: "Incobrable de verdad" });

    const after = await harness.getDashboard.execute(contextOf());

    expect(before.risk.par30Bp).toBeGreaterThan(0);
    expect(after.risk.par30Bp).toBe(0);
    expect(after.capital.portfolioCents).toBe(0);
  });
});
