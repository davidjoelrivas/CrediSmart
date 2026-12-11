import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createBalance, outstandingOf } from "./installment-balance";
import { allocatePayment } from "./payment-allocation";
import { Money } from "./money";
import { InvalidPayrollError, payrollDeduction } from "./payroll";
import { buildSchedule } from "./schedule";

const L = (text: string) => Money.fromLempiras(text);

/** Un crédito de L 6,000 al 2 % mensual, en 6 cuotas mensuales desde el 15 de octubre (vencen del 15 nov al 15 abr). */
const balances = () =>
  buildSchedule({ principal: L("6000"), rateBp: 200, ratePeriod: "MONTHLY", paymentFrequency: "MONTHLY", installments: 6, interestMethod: "FLAT", startDate: "2026-10-15" }).map(
    createBalance,
  );

describe("payrollDeduction: lo que se descuenta por planilla", () => {
  it("descuenta todo lo pendiente de las cuotas que vencen hasta el día de pago, y nada de las siguientes", () => {
    const deduction = payrollDeduction(balances(), "2026-12-15");
    expect(deduction.installments).toEqual([1, 2]);
    expect(deduction.principal.toCents()).toBe(200_000);
    expect(deduction.interest.toCents()).toBe(24_000);
    expect(deduction.lateFee.toCents()).toBe(0);
    expect(deduction.total.toCents()).toBe(224_000);
  });

  it("una cuota que vence un día después del pago no entra", () => {
    expect(payrollDeduction(balances(), "2026-11-14").installments).toEqual([]);
    expect(payrollDeduction(balances(), "2026-11-14").total.isZero()).toBe(true);
    expect(payrollDeduction(balances(), "2026-11-15").installments).toEqual([1]);
  });

  it("incluye la mora pendiente y no vuelve a descontar lo ya pagado", () => {
    const [first, second, ...rest] = balances();
    const withLateFee = { ...first!, lateFeeDue: L("50") };
    const paid = allocatePayment([withLateFee, second!, ...rest], L("1170")).balances;

    // La primera cuota (1,120 + 50 de mora) queda pagada; la segunda no se tocó.
    const deduction = payrollDeduction(paid, "2026-12-15");
    expect(deduction.installments).toEqual([2]);
    expect(deduction.total.toCents()).toBe(112_000);
  });

  it("una cuota pagada en parte descuenta solo lo que falta", () => {
    const paid = allocatePayment(balances(), L("500")).balances;
    expect(payrollDeduction(paid, "2026-11-30").total.toCents()).toBe(112_000 - 50_000);
  });

  it("rechaza una fecha que no existe", () => {
    expect(() => payrollDeduction(balances(), "2026-02-30")).toThrow(InvalidPayrollError);
    expect(() => payrollDeduction(balances(), "15/12/2026")).toThrow(InvalidPayrollError);
  });

  it("propiedad: lo descontado es la suma de lo pendiente vencido, y pagarlo deja en cero esas cuotas sin tocar las demás", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 200 }), (days) => {
        const payDate = new Date(Date.UTC(2026, 10, 1 + days)).toISOString().slice(0, 10);
        const all = balances();
        const deduction = payrollDeduction(all, payDate);
        const expected = all.filter((balance) => balance.dueDate <= payDate).reduce((sum, balance) => sum.add(outstandingOf(balance).total), Money.zero());
        expect(deduction.total.equals(expected)).toBe(true);
        if (deduction.total.isZero()) return;
        const after = allocatePayment(all, deduction.total);
        expect(after.unallocated.isZero()).toBe(true);
        expect(payrollDeduction(after.balances, payDate).total.isZero()).toBe(true);
        for (const balance of after.balances.filter((item) => item.dueDate > payDate)) {
          expect(outstandingOf(balance).total.equals(outstandingOf(all.find((item) => item.number === balance.number)!).total)).toBe(true);
        }
      }),
    );
  });
});
