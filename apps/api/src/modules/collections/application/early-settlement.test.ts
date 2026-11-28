import { isBalanced, loanPrincipalBalance, Money, summarize } from "@app/domain";
import { describe, expect, it } from "vitest";
import { ConflictError } from "../../../shared/application/errors";
import { contextOf, createHarness, standardTerms } from "../../../testing/harness";
import { EARLY_SETTLEMENT_REFERENCE } from "./early-settlement";

/** L 10,000 en 4 cuotas quincenales de L 2,750 desde 2026-12-01; vencen 15 y 29 dic, 12 y 26 ene. */
async function activeLoan(options: { lateFee?: boolean } = {}) {
  const harness = createHarness({ today: "2026-12-01" });
  const loan = await harness.approveLoan.execute(contextOf(), {
    borrowerId: "b-1",
    terms: standardTerms(),
    ...(options.lateFee ? { lateFee: { type: "PERCENT_OF_OVERDUE" as const, rateBp: 500 }, graceDays: 0 } : {}),
  });
  await harness.disburseLoan.execute(contextOf(), { loanId: loan.id, method: "CASH" });
  return { harness, loan };
}

const settle = (harness: Awaited<ReturnType<typeof activeLoan>>["harness"], loanId: string, expectedCents: number, key = "liq-0001-abc") =>
  harness.earlySettlement.settle(contextOf(), { loanId, method: "CASH", expectedTotal: Money.fromCents(expectedCents), idempotencyKey: key });

describe("EarlySettlement.quote", () => {
  it("cotiza el capital más el interés ganado hasta hoy, y dice cuánto se perdona", async () => {
    const { harness, loan } = await activeLoan();
    harness.clock.date = "2026-12-08";

    const quote = await harness.earlySettlement.quote(contextOf(), loan.id);

    expect(quote).toMatchObject({ principalCents: 1_000_000, accruedInterestCents: 12_500, lateFeeCents: 0, totalCents: 1_012_500, waivedInterestCents: 87_500 });
  });

  it("incluye la mora que ya se generó hasta hoy, aunque nadie haya corrido el cálculo", async () => {
    const { harness, loan } = await activeLoan({ lateFee: true });
    harness.clock.date = "2026-12-20";

    const quote = await harness.earlySettlement.quote(contextOf(), loan.id);

    expect(quote.lateFeeCents).toBeGreaterThan(0);
    expect(quote.overdueInterestCents).toBe(25_000);
  });

  it("no cotiza préstamos que no están activos ni de otra organización", async () => {
    const { harness, loan } = await activeLoan();

    await expect(harness.earlySettlement.quote(contextOf("org-2"), loan.id)).rejects.toThrow(/no encontrado/);
    const pending = await harness.approveLoan.execute(contextOf(), { borrowerId: "b-1", terms: standardTerms() });
    await expect(harness.earlySettlement.quote(contextOf(), pending.id)).rejects.toBeInstanceOf(ConflictError);
  });
});

describe("EarlySettlement.settle", () => {
  it("cobra el total, cierra el préstamo, emite recibo y la contabilidad cuadra", async () => {
    const { harness, loan } = await activeLoan();
    harness.clock.date = "2026-12-08";
    const quote = await harness.earlySettlement.quote(contextOf(), loan.id);

    const result = await settle(harness, loan.id, quote.totalCents);

    expect(result.loan).toMatchObject({ status: "PAID_OFF", closedOn: "2026-12-08" });
    expect(result.payment).toMatchObject({ reference: EARLY_SETTLEMENT_REFERENCE, receivedOn: "2026-12-08" });
    expect(result.receipt.folio).toBe(1);
    const entries = await harness.repositories.ledger.entriesOf("org-1");
    expect(isBalanced(entries)).toBe(true);
    expect(loanPrincipalBalance(entries, loan.id).isZero()).toBe(true);
    // Solo se reconoce como ingreso el interés que de verdad se cobró.
    expect(summarize(entries).interestIncome.toCents()).toBe(12_500);
    const saved = await harness.repositories.loans.findById("org-1", loan.id);
    expect(saved!.balances.every((balance) => balance.interestDue.equals(balance.interestPaid))).toBe(true);
  });

  it("queda constancia del interés perdonado en la bitácora", async () => {
    const { harness, loan } = await activeLoan();
    harness.clock.date = "2026-12-08";

    await settle(harness, loan.id, 1_012_500);

    const records = await harness.repositories.audit.recordsOf("org-1");
    expect(records.at(-1)).toMatchObject({ action: "LOAN_SETTLED_EARLY", details: { paidCents: 1_012_500, waivedInterestCents: 87_500 } });
  });

  it("si el cálculo cambió desde que se mostró, se rechaza y no se cobra nada", async () => {
    const { harness, loan } = await activeLoan();
    harness.clock.date = "2026-12-08";
    const shown = (await harness.earlySettlement.quote(contextOf(), loan.id)).totalCents;
    harness.clock.date = "2026-12-09";

    await expect(settle(harness, loan.id, shown)).rejects.toThrow(/La liquidación cambió/);

    const saved = await harness.repositories.loans.findById("org-1", loan.id);
    expect(saved!.status).toBe("ACTIVE");
    expect(await harness.repositories.payments.listByLoan("org-1", loan.id)).toHaveLength(0);
  });

  it("repetir la misma solicitud no cobra dos veces", async () => {
    const { harness, loan } = await activeLoan();
    harness.clock.date = "2026-12-08";

    const first = await settle(harness, loan.id, 1_012_500);
    const second = await settle(harness, loan.id, 1_012_500);

    expect(first.replayed).toBe(false);
    expect(second.replayed).toBe(true);
    expect(second.payment.id).toBe(first.payment.id);
    expect(await harness.repositories.payments.listByLoan("org-1", loan.id)).toHaveLength(1);
  });

  it("descuenta lo ya pagado: liquida solo lo que falta", async () => {
    const { harness, loan } = await activeLoan();
    harness.clock.date = "2026-12-15";
    await harness.registerPayment.execute(contextOf(), { loanId: loan.id, amount: Money.fromLempiras("2750"), method: "CASH", idempotencyKey: "pago-1" });
    harness.clock.date = "2026-12-16";
    const quote = await harness.earlySettlement.quote(contextOf(), loan.id);

    const result = await settle(harness, loan.id, quote.totalCents);

    expect(quote.principalCents).toBe(750_000);
    expect(result.loan.status).toBe("PAID_OFF");
    const total = (await harness.repositories.payments.listByLoan("org-1", loan.id)).reduce((sum, payment) => sum.add(payment.amount), Money.zero());
    expect(total.toCents()).toBe(275_000 + quote.totalCents);
  });

  it("una liquidación no se puede revertir (el interés perdonado no se restauraría)", async () => {
    const { harness, loan } = await activeLoan();
    harness.clock.date = "2026-12-08";
    const result = await settle(harness, loan.id, 1_012_500);

    await expect(harness.reversePayment.execute(contextOf(), { paymentId: result.payment.id, reason: "Me equivoqué" })).rejects.toThrow(/no se puede revertir/);
  });

  it("no hay nada que liquidar si el préstamo ya está pagado", async () => {
    const { harness, loan } = await activeLoan();
    harness.clock.date = "2026-12-08";
    await settle(harness, loan.id, 1_012_500, "liq-aaaa-1111");

    await expect(settle(harness, loan.id, 1_012_500, "liq-bbbb-2222")).rejects.toBeInstanceOf(ConflictError);
  });
});
