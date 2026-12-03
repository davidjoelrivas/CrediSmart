import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { allocatePayment } from "./payment-allocation";
import { createBalance, outstandingOf, statusOf } from "./installment-balance";
import { InvalidSettlementError, quoteEarlySettlement } from "./early-settlement";
import { Money } from "./money";
import { buildSchedule } from "./schedule";

/** L 10,000 al 5 % mensual, 4 cuotas quincenales de L 2,750 (capital 2,500 + interés 250) desde 2026-12-01. */
const terms = {
  principal: Money.fromLempiras("10000"),
  rateBp: 500,
  ratePeriod: "MONTHLY" as const,
  paymentFrequency: "BIWEEKLY" as const,
  installments: 4,
  startDate: "2026-12-01",
};
const fresh = () => buildSchedule(terms).map(createBalance);
// Vencimientos: 15 dic, 29 dic, 12 ene, 26 ene.

describe("quoteEarlySettlement", () => {
  it("el mismo día del inicio solo se paga el capital: nada de interés", () => {
    const quote = quoteEarlySettlement(fresh(), "2026-12-01", "2026-12-01");

    expect(quote.principal.toCents()).toBe(1_000_000);
    expect(quote.accruedInterest.isZero()).toBe(true);
    expect(quote.total.toCents()).toBe(1_000_000);
    expect(quote.waivedInterest.toCents()).toBe(100_000);
  });

  it("a mitad de la primera cuota se cobra la mitad de su interés aproximadamente", () => {
    // Del 1 al 15 de dic hay 14 días; al 8 de dic han pasado 7: la mitad de L 250.
    const quote = quoteEarlySettlement(fresh(), "2026-12-01", "2026-12-08");

    expect(quote.accruedInterest.toCents()).toBe(12_500);
    expect(quote.total.toCents()).toBe(1_000_000 + 12_500);
    expect(quote.waivedInterest.toCents()).toBe(100_000 - 12_500);
  });

  it("una cuota vencida y sin pagar cuenta completa, con su mora", () => {
    const balances = fresh();
    balances[0] = { ...balances[0]!, lateFeeDue: Money.fromLempiras("100") };

    const quote = quoteEarlySettlement(balances, "2026-12-01", "2026-12-20");

    expect(quote.overdueInterest.toCents()).toBe(25_000);
    expect(quote.lateFee.toCents()).toBe(10_000);
    // 5 de 14 días de la segunda cuota (del 15 al 20 de dic ~ 5/14 de 250).
    expect(quote.accruedInterest.toCents()).toBe(Money.fromLempiras("250").multiplyByRatio(5, 14).toCents());
    expect(quote.principal.toCents()).toBe(1_000_000);
  });

  it("lo que ya se pagó se descuenta y no se devuelve", () => {
    const balances = fresh();
    const paid = allocatePayment(balances, Money.fromLempiras("2750")).balances;

    const quote = quoteEarlySettlement(paid, "2026-12-01", "2026-12-16");

    expect(quote.principal.toCents()).toBe(750_000);
    expect(quote.overdueInterest.isZero()).toBe(true);
    expect(quote.total.toCents()).toBe(750_000 + quote.accruedInterest.toCents());
  });

  it("después del último vencimiento se paga como una cancelación normal, sin descuento", () => {
    const quote = quoteEarlySettlement(fresh(), "2026-12-01", "2027-02-10");

    expect(quote.waivedInterest.isZero()).toBe(true);
    expect(quote.total.toCents()).toBe(1_100_000);
  });

  it("pagar el total de la cotización deja todas las cuotas pagadas y no sobra nada", () => {
    const quote = quoteEarlySettlement(fresh(), "2026-12-01", "2026-12-20");

    const result = allocatePayment(quote.adjustedBalances, quote.total);

    expect(result.unallocated.isZero()).toBe(true);
    expect(result.balances.every((balance) => statusOf(balance) === "PAID")).toBe(true);
  });

  it("rechaza fechas inválidas y liquidar antes del inicio", () => {
    expect(() => quoteEarlySettlement(fresh(), "2026-12-01", "mañana")).toThrow(InvalidSettlementError);
    expect(() => quoteEarlySettlement(fresh(), "2026-12-01", "2026-11-30")).toThrow(InvalidSettlementError);
  });

  it("propiedad: liquidar nunca cuesta más que pagar todas las cuotas ni menos que el capital pendiente", () => {
    expect(() =>
      fc.assert(
      fc.property(fc.integer({ min: 0, max: 80 }), fc.integer({ min: 0, max: 3 }), (day, paidInstallments) => {
        let balances = fresh();
        for (let index = 0; index < paidInstallments; index++) {
          balances = allocatePayment(balances, Money.fromLempiras("2750")).balances;
        }
        const asOf = new Date(Date.UTC(2026, 11, 1 + day)).toISOString().slice(0, 10);

        const quote = quoteEarlySettlement(balances, "2026-12-01", asOf);

        const fullCost = balances.reduce((sum, balance) => sum.add(outstandingOf(balance).total), Money.zero());
        const principal = balances.reduce((sum, balance) => sum.add(outstandingOf(balance).principal), Money.zero());
        const closes = allocatePayment(quote.adjustedBalances, quote.total).unallocated.isZero();
        return quote.total.compareTo(fullCost) <= 0 && quote.total.compareTo(principal) >= 0 && closes;
      }),
      ),
    ).not.toThrow();
  });
});
