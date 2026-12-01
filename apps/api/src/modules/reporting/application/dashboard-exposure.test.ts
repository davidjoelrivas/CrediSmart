import { Money } from "@app/domain";
import { describe, expect, it } from "vitest";
import { contextOf, createHarness, standardTerms } from "../../../testing/harness";

async function borrower(harness: ReturnType<typeof createHarness>, name: string, nationalId: string) {
  return harness.createBorrower.execute(contextOf(), { fullName: name, nationalId, privacyConsent: true });
}

async function lend(harness: ReturnType<typeof createHarness>, borrowerId: string, principal: string) {
  const loan = await harness.approveLoan.execute(contextOf(), { borrowerId, terms: standardTerms({ principal: Money.fromLempiras(principal) }) });
  await harness.disburseLoan.execute(contextOf(), { loanId: loan.id, method: "CASH" });
  return loan;
}

describe("tablero: concentración y liquidez", () => {
  it("sin préstamos activos no hay mayor deudor ni liquidez que medir", async () => {
    const harness = createHarness({ today: "2026-12-01" });

    const { exposure } = await harness.getDashboard.execute(contextOf());

    expect(exposure).toEqual({ largestBorrowerName: null, largestBorrowerCents: 0, concentrationBp: 0, liquidityDays: null });
  });

  it("señala al cliente con más capital pendiente y qué parte del capital total representa", async () => {
    const harness = createHarness({ today: "2026-12-01" });
    await harness.recordCapitalMovement.execute(contextOf(), { type: "CONTRIBUTION", amount: Money.fromLempiras("100000"), method: "CASH" });
    const ana = await borrower(harness, "Ana Pérez", "0801199000001");
    const luis = await borrower(harness, "Luis Gómez", "0801199000002");
    await lend(harness, ana.id, "10000");
    await lend(harness, ana.id, "5000");
    await lend(harness, luis.id, "8000");

    const { exposure, capital } = await harness.getDashboard.execute(contextOf());

    // Ana debe L 15,000 de capital entre sus dos préstamos; el capital total sigue siendo L 100,000.
    expect(capital.totalCents).toBe(10_000_000);
    expect(exposure.largestBorrowerName).toBe("Ana Pérez");
    expect(exposure.largestBorrowerCents).toBe(1_500_000);
    expect(exposure.concentrationBp).toBe(1500);
  });

  it("la liquidez es cuántos días de desembolsos cubre la caja al ritmo de los últimos 90 días", async () => {
    const harness = createHarness({ today: "2026-12-01" });
    await harness.recordCapitalMovement.execute(contextOf(), { type: "CONTRIBUTION", amount: Money.fromLempiras("100000"), method: "CASH" });
    const ana = await borrower(harness, "Ana Pérez", "0801199000001");
    await lend(harness, ana.id, "9000");

    const { exposure, capital } = await harness.getDashboard.execute(contextOf());

    // Quedan L 91,000 en caja; se desembolsaron L 9,000 en 90 días = L 100 por día.
    expect(capital.cashCents).toBe(9_100_000);
    expect(exposure.liquidityDays).toBe(910);
  });

  it("sin caja la liquidez es cero, y un desembolso viejo (fuera de los 90 días) no cuenta", async () => {
    const harness = createHarness({ today: "2026-12-01" });
    await harness.recordCapitalMovement.execute(contextOf(), { type: "CONTRIBUTION", amount: Money.fromLempiras("10000"), method: "CASH" });
    const ana = await borrower(harness, "Ana Pérez", "0801199000001");
    await lend(harness, ana.id, "10000");
    expect((await harness.getDashboard.execute(contextOf())).exposure.liquidityDays).toBe(0);

    harness.clock.date = "2027-04-01";

    expect((await harness.getDashboard.execute(contextOf())).exposure.liquidityDays).toBeNull();
  });

  it("un préstamo castigado deja de contar como exposición", async () => {
    const harness = createHarness({ today: "2026-12-01" });
    await harness.recordCapitalMovement.execute(contextOf(), { type: "CONTRIBUTION", amount: Money.fromLempiras("100000"), method: "CASH" });
    const ana = await borrower(harness, "Ana Pérez", "0801199000001");
    const loan = await lend(harness, ana.id, "10000");
    await harness.writeOffLoan.execute(contextOf(), { loanId: loan.id, reason: "Incobrable de verdad" });

    const { exposure } = await harness.getDashboard.execute(contextOf());

    expect(exposure.largestBorrowerName).toBeNull();
    expect(exposure.concentrationBp).toBe(0);
  });
});
