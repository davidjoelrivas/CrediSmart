import { Money } from "@app/domain";
import { describe, expect, it } from "vitest";
import { ConflictError, ValidationError } from "../../../shared/application/errors";
import { contextOf, createHarness, standardTerms } from "../../../testing/harness";

async function businessWithActivity() {
  const harness = createHarness({ today: "2026-12-01" });
  await harness.recordCapitalMovement.execute(contextOf(), { type: "CONTRIBUTION", amount: Money.fromLempiras("100000"), method: "CASH" });
  const loan = await harness.approveLoan.execute(contextOf(), { borrowerId: "b-1", terms: standardTerms() });
  await harness.disburseLoan.execute(contextOf(), { loanId: loan.id, method: "CASH" });
  harness.clock.date = "2026-12-15";
  await harness.registerPayment.execute(contextOf(), { loanId: loan.id, amount: Money.fromLempiras("2750"), method: "CASH", idempotencyKey: "pago-1" });
  return harness;
}

describe("RecordCapitalMovement", () => {
  it("un aporte sube la caja y deja constancia en la bitácora", async () => {
    const harness = createHarness();

    const result = await harness.recordCapitalMovement.execute(contextOf(), {
      type: "CONTRIBUTION",
      amount: Money.fromLempiras("50000"),
      method: "CASH",
      note: "Efectivo inicial",
    });

    expect(result.balanceCents).toBe(5_000_000);
    const [record] = await harness.repositories.audit.recordsOf("org-1");
    expect(record).toMatchObject({ action: "CAPITAL_CONTRIBUTED", details: { amountCents: 5_000_000, note: "Efectivo inicial" } });
  });

  it("un retiro baja la caja pero no puede dejarla en negativo", async () => {
    const harness = createHarness();
    await harness.recordCapitalMovement.execute(contextOf(), { type: "CONTRIBUTION", amount: Money.fromLempiras("1000"), method: "CASH" });

    const withdrawal = await harness.recordCapitalMovement.execute(contextOf(), { type: "WITHDRAWAL", amount: Money.fromLempiras("400"), method: "CASH" });
    const tooMuch = harness.recordCapitalMovement.execute(contextOf(), { type: "WITHDRAWAL", amount: Money.fromLempiras("700"), method: "CASH" });
    const noBank = harness.recordCapitalMovement.execute(contextOf(), { type: "WITHDRAWAL", amount: Money.fromLempiras("1"), method: "TRANSFER" });

    expect(withdrawal.balanceCents).toBe(60_000);
    await expect(tooMuch).rejects.toBeInstanceOf(ConflictError);
    await expect(noBank).rejects.toThrow(/bancos/);
  });

  it("rechaza fechas futuras y montos que no son positivos", async () => {
    const harness = createHarness({ today: "2026-12-01" });

    await expect(
      harness.recordCapitalMovement.execute(contextOf(), { type: "CONTRIBUTION", amount: Money.fromLempiras("5"), method: "CASH", date: "2027-01-01" }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      harness.recordCapitalMovement.execute(contextOf(), { type: "CONTRIBUTION", amount: Money.zero(), method: "CASH" }),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});

describe("AccountingQueries", () => {
  it("un retiro del dueño baja el patrimonio: el balance general sigue cuadrando", async () => {
    const harness = createHarness();
    await harness.recordCapitalMovement.execute(contextOf(), { type: "CONTRIBUTION", amount: Money.fromLempiras("1000"), method: "CASH" });
    await harness.recordCapitalMovement.execute(contextOf(), { type: "WITHDRAWAL", amount: Money.fromLempiras("400"), method: "CASH" });

    const { balanceSheet: sheet } = await harness.accountingQueries.report(contextOf());

    expect(sheet).toMatchObject({ capitalCents: 100_000, withdrawalsCents: 40_000, totalAssetsCents: 60_000, totalEquityCents: 60_000 });
  });

  it("el balance general cuadra: activos = capital - retiros + utilidad", async () => {
    const harness = await businessWithActivity();

    const report = await harness.accountingQueries.report(contextOf());

    const sheet = report.balanceSheet;
    expect(report.balanced).toBe(true);
    expect(sheet.totalAssetsCents).toBe(sheet.totalEquityCents);
    expect(sheet.capitalCents).toBe(10_000_000);
    expect(sheet.cashCents).toBe(10_000_000 - 1_000_000 + 275_000);
    expect(sheet.portfolioCents).toBe(1_000_000 - 250_000);
    expect(report.incomeStatement.interestCents).toBe(25_000);
    expect(report.incomeStatement.netIncomeCents).toBe(25_000);
  });

  it("el balance de comprobación suma lo mismo en débitos y créditos", async () => {
    const harness = await businessWithActivity();

    const { trialBalance } = await harness.accountingQueries.report(contextOf());

    const debits = trialBalance.reduce((sum, row) => sum + row.debitCents, 0);
    const credits = trialBalance.reduce((sum, row) => sum + row.creditCents, 0);
    expect(debits).toBe(credits);
    expect(trialBalance.map((row) => row.accountName)).toEqual(
      expect.arrayContaining(["Caja", "Cartera de préstamos (capital)", "Ingresos por intereses"]),
    );
  });

  it("el libro diario va del más reciente al más antiguo con nombres de cuenta", async () => {
    const harness = await businessWithActivity();

    const { journal } = await harness.accountingQueries.report(contextOf());

    expect(journal.map((entry) => entry.date)).toEqual(["2026-12-15", "2026-12-01", "2026-12-01"]);
    expect(journal[0]!.lines.map((line) => line.accountName)).toEqual(expect.arrayContaining(["Caja", "Ingresos por intereses"]));
    expect(journal[0]!.lines.reduce((sum, line) => sum + line.debitCents - line.creditCents, 0)).toBe(0);
  });

  it("el estado de resultados respeta el periodo, pero el balance es acumulado", async () => {
    const harness = await businessWithActivity();

    const beforePayment = await harness.accountingQueries.report(contextOf(), { to: "2026-12-10" });
    const onlyPayment = await harness.accountingQueries.report(contextOf(), { from: "2026-12-11" });

    expect(beforePayment.incomeStatement.interestCents).toBe(0);
    expect(beforePayment.balanceSheet.cashCents).toBe(9_000_000);
    expect(onlyPayment.incomeStatement.interestCents).toBe(25_000);
    expect(onlyPayment.journal).toHaveLength(1);
    expect(onlyPayment.balanceSheet.cashCents).toBe(9_275_000);
  });

  it("valida las fechas y no mezcla organizaciones", async () => {
    const harness = await businessWithActivity();

    await expect(harness.accountingQueries.report(contextOf(), { from: "2026-12-10", to: "2026-12-01" })).rejects.toBeInstanceOf(ValidationError);
    await expect(harness.accountingQueries.report(contextOf(), { from: "ayer" })).rejects.toBeInstanceOf(ValidationError);
    const other = await harness.accountingQueries.report(contextOf("org-2"));
    expect(other.balanceSheet.totalAssetsCents).toBe(0);
    expect(other.journal).toEqual([]);
  });
});
