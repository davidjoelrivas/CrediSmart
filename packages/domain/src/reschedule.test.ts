import { describe, expect, it } from "vitest";
import { allocatePayment } from "./payment-allocation";
import { createBalance, outstandingOf } from "./installment-balance";
import { InvalidRescheduleError, rescheduleInstallments } from "./reschedule";
import { Money } from "./money";
import { buildSchedule } from "./schedule";

const terms = {
  principal: Money.fromLempiras("10000"),
  rateBp: 500,
  ratePeriod: "MONTHLY" as const,
  paymentFrequency: "BIWEEKLY" as const,
  installments: 4,
  startDate: "2026-12-01",
};
// Vencimientos: 15 dic, 29 dic, 12 ene, 26 ene.
const fresh = () => buildSchedule(terms).map(createBalance);
const dates = (balances: readonly { dueDate: string }[]) => balances.map((balance) => balance.dueDate);

describe("rescheduleInstallments", () => {
  it("corre la cuota indicada y todas las siguientes los mismos días", () => {
    const result = rescheduleInstallments(fresh(), { fromInstallment: 2, days: 7, waiveLateFees: false });

    expect(dates(result.balances)).toEqual(["2026-12-15", "2027-01-05", "2027-01-19", "2027-02-02"]);
    expect(result.shifted).toBe(3);
  });

  it("no cambia lo que se debe: solo el calendario", () => {
    const before = fresh();

    const after = rescheduleInstallments(before, { fromInstallment: 1, days: 14, waiveLateFees: false }).balances;

    expect(after.map((balance) => outstandingOf(balance).total.toCents())).toEqual(before.map((balance) => outstandingOf(balance).total.toCents()));
  });

  it("las cuotas ya pagadas no se tocan", () => {
    const paid = allocatePayment(fresh(), Money.fromLempiras("2750")).balances;

    const result = rescheduleInstallments(paid, { fromInstallment: 2, days: 10, waiveLateFees: false });

    expect(result.balances[0]!.dueDate).toBe("2026-12-15");
    expect(result.shifted).toBe(3);
  });

  it("opcionalmente perdona la mora que todavía no se pagó (y no toca la ya cobrada)", () => {
    const balances = fresh();
    balances[0] = { ...balances[0]!, lateFeeDue: Money.fromLempiras("100"), lateFeePaid: Money.fromLempiras("30") };

    const kept = rescheduleInstallments(balances, { fromInstallment: 1, days: 7, waiveLateFees: false });
    const waived = rescheduleInstallments(balances, { fromInstallment: 1, days: 7, waiveLateFees: true });

    expect(kept.balances[0]!.lateFeeDue.toCents()).toBe(10_000);
    expect(kept.waivedLateFees.isZero()).toBe(true);
    expect(waived.balances[0]!.lateFeeDue.toCents()).toBe(3_000);
    expect(waived.waivedLateFees.toCents()).toBe(7_000);
  });

  it("rechaza días fuera de rango, cuotas que no existen y cuotas pagadas", () => {
    const paid = allocatePayment(fresh(), Money.fromLempiras("2750")).balances;

    expect(() => rescheduleInstallments(fresh(), { fromInstallment: 1, days: 0, waiveLateFees: false })).toThrow(InvalidRescheduleError);
    expect(() => rescheduleInstallments(fresh(), { fromInstallment: 1, days: 91, waiveLateFees: false })).toThrow(InvalidRescheduleError);
    expect(() => rescheduleInstallments(fresh(), { fromInstallment: 9, days: 7, waiveLateFees: false })).toThrow(/no existe/);
    expect(() => rescheduleInstallments(paid, { fromInstallment: 1, days: 7, waiveLateFees: false })).toThrow(/ya está pagada/);
  });

  it("el orden de las fechas se mantiene siempre", () => {
    for (let from = 1; from <= 4; from++) {
      const sorted = dates(rescheduleInstallments(fresh(), { fromInstallment: from, days: 30, waiveLateFees: false }).balances);
      expect([...sorted].sort()).toEqual(sorted);
    }
  });
});
