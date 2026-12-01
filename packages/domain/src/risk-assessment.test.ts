import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createBalance, type InstallmentBalance } from "./installment-balance";
import { Money } from "./money";
import { assessRisk, RISK_RULES, type RiskLoan, type RiskPayment } from "./risk-assessment";

const TODAY = "2026-12-01";

/** Cuota de L 1,000 (capital 900 + interés 100) que vence en la fecha dada. */
function balance(number: number, dueDate: string): InstallmentBalance {
  return createBalance({ number, dueDate, principal: Money.fromLempiras("900"), interest: Money.fromLempiras("100"), total: Money.fromLempiras("1000") });
}

function payment(installmentNumber: number, receivedOn: string, isReversal = false): RiskPayment {
  return { receivedOn, isReversal, allocations: [{ installmentNumber, lateFee: Money.zero(), interest: Money.fromLempiras("100"), principal: Money.fromLempiras("900") }] };
}

function loan(status: RiskLoan["status"], balances: InstallmentBalance[], payments: RiskPayment[] = []): RiskLoan {
  return { status, balances, payments };
}

/** Préstamo con `count` cuotas mensuales vencidas (la primera el 2026-06-01), pagadas con los días de retraso dados. */
function loanPaidWith(delays: Array<number | null>, status: RiskLoan["status"] = "ACTIVE"): RiskLoan {
  const due = ["2026-06-01", "2026-07-01", "2026-08-01", "2026-09-01", "2026-10-01", "2026-11-01"];
  // Igual que en el sistema real: la cuota pagada tiene su capital e interés pagados en el saldo.
  const balances = delays.map((delay, index) => {
    const base = balance(index + 1, due[index]!);
    return delay === null ? base : { ...base, principalPaid: base.principalDue, interestPaid: base.interestDue };
  });
  const payments = delays.flatMap((delay, index) => {
    if (delay === null) {
      return [];
    }
    const date = new Date(Date.parse(due[index]!) + delay * 86_400_000).toISOString().slice(0, 10);
    return [payment(index + 1, date)];
  });
  return loan(status, balances, payments);
}

const codes = (loans: RiskLoan[]) => assessRisk(loans, TODAY).factors.map((factor) => factor.code);

describe("assessRisk", () => {
  it("sin préstamos no hay historial, y lo dice", () => {
    const result = assessRisk([], TODAY);
    expect(result.level).toBe("NO_HISTORY");
    expect(result.factors.map((factor) => factor.code)).toEqual(["NO_HISTORY"]);
  });

  it("con pocas cuotas vencidas no opina aunque haya pagado bien", () => {
    const result = assessRisk([loanPaidWith([0, 0])], TODAY);
    expect(result.level).toBe("NO_HISTORY");
    expect(result.stats.dueInstallments).toBe(2);
    expect(codes([loanPaidWith([0, 0])])).toContain("SHORT_HISTORY");
  });

  it("riesgo bajo: historial suficiente, siempre a tiempo", () => {
    const result = assessRisk([loanPaidWith([0, 1, 0, 2], "PAID_OFF")], TODAY);
    expect(result.level).toBe("LOW");
    expect(result.stats).toMatchObject({ paidOnTime: 4, paidLate: 0, unpaidOverdue: 0, paidOffLoans: 1 });
    expect(result.factors.map((factor) => factor.code)).toEqual(expect.arrayContaining(["ON_TIME", "PAID_OFF"]));
  });

  it("la tolerancia: pagar 3 días tarde es a tiempo, 4 días tarde ya es tarde", () => {
    expect(assessRisk([loanPaidWith([3, 3, 3, 3])], TODAY).stats).toMatchObject({ paidOnTime: 4, paidLate: 0 });
    expect(assessRisk([loanPaidWith([4, 0, 0, 0, 0])], TODAY).stats).toMatchObject({ paidOnTime: 4, paidLate: 1 });
  });

  it("riesgo medio: 20% o más de las cuotas se pagaron tarde", () => {
    // 1 de 5 = 20%
    const result = assessRisk([loanPaidWith([10, 0, 0, 0, 0])], TODAY);
    expect(result.level).toBe("MEDIUM");
    expect(result.factors.map((factor) => factor.code)).toContain("LATE_RATIO");
  });

  it("riesgo alto: 40% o más de las cuotas se pagaron tarde o siguen sin pagar", () => {
    // 2 pagadas tarde + 1 sin pagar (vencida hace mucho) de 5 = 60%
    const result = assessRisk([loanPaidWith([10, 12, 0, 0, null])], TODAY);
    expect(result.level).toBe("HIGH");
    expect(result.factors.map((factor) => factor.code)).toContain("LATE_RATIO_HIGH");
  });

  it("un préstamo castigado es riesgo alto aunque no haya más historial", () => {
    const result = assessRisk([loan("WRITTEN_OFF", [balance(1, "2026-06-01")])], TODAY);
    expect(result.level).toBe("HIGH");
    expect(result.factors[0]).toMatchObject({ code: "WRITTEN_OFF", effect: "BAD" });
  });

  it("el atraso de hoy cuenta: 4 a 30 días es medio y más de 30 es alto", () => {
    const ten = loan("ACTIVE", [balance(1, "2026-11-21")]);
    expect(assessRisk([ten], TODAY)).toMatchObject({ level: "MEDIUM", stats: { currentDaysOverdue: 10 } });
    const sixty = loan("ACTIVE", [balance(1, "2026-10-02")]);
    expect(assessRisk([sixty], TODAY).level).toBe("HIGH");
  });

  it("una cuota sin pagar dentro de la tolerancia todavía no cuenta como tarde", () => {
    const result = assessRisk([loan("ACTIVE", [balance(1, "2026-11-29")])], TODAY);
    expect(result.stats).toMatchObject({ dueInstallments: 0, unpaidOverdue: 0 });
    expect(result.level).toBe("NO_HISTORY");
  });

  it("las cuotas que aún no vencen no cuentan", () => {
    const result = assessRisk([loan("ACTIVE", [balance(1, "2026-12-15"), balance(2, "2027-01-15")])], TODAY);
    expect(result.stats.dueInstallments).toBe(0);
  });

  it("un pago deshecho con reverso deja la cuota sin pagar", () => {
    const base = loanPaidWith([0, 0, 0, 0]);
    // Tras el reverso, la cuota 4 vuelve a estar sin pagar también en su saldo.
    const unpaidFourth = base.balances.map((item) => (item.number === 4 ? balance(4, item.dueDate) : item));
    const reversed = loan("ACTIVE", unpaidFourth, [...base.payments, payment(4, "2026-11-05", true)]);
    const result = assessRisk([reversed], TODAY);
    expect(result.stats).toMatchObject({ paidOnTime: 3, unpaidOverdue: 1 });
  });

  it("un atraso largo que ya se pagó deja huella (riesgo medio)", () => {
    const result = assessRisk([loanPaidWith([45, 0, 0, 0, 0, 0], "PAID_OFF")], TODAY);
    expect(result.stats.worstDaysLate).toBe(45);
    expect(result.factors.map((factor) => factor.code)).toContain("WORST_LATE");
    expect(result.level).toBe("MEDIUM");
  });

  it("muchos préstamos activos a la vez suben el riesgo a medio", () => {
    const loans = [loanPaidWith([0, 0, 0, 0]), loanPaidWith([0, 0, 0, 0]), loanPaidWith([0, 0, 0, 0])];
    const result = assessRisk(loans, TODAY);
    expect(result.stats.activeLoans).toBe(RISK_RULES.manyActiveLoans);
    expect(result.level).toBe("MEDIUM");
    expect(result.factors.map((factor) => factor.code)).toContain("MANY_LOANS");
  });

  it("los préstamos sin entregar o cancelados no cuentan como historial", () => {
    const result = assessRisk([loan("PENDING_SIGNATURE", [balance(1, "2026-06-01")]), loan("CANCELLED", [balance(1, "2026-06-01")])], TODAY);
    expect(result.stats.dueInstallments).toBe(0);
    expect(result.level).toBe("NO_HISTORY");
  });

  it("cada motivo trae una frase y una explicación con cifras, para poder mostrarlas", () => {
    const result = assessRisk([loanPaidWith([10, 12, 0, 0, null])], TODAY);
    for (const factor of result.factors) {
      expect(factor.label.length).toBeGreaterThan(5);
      expect(factor.detail.length).toBeGreaterThan(10);
    }
  });

  it("es determinista y no depende del orden en que llegan los pagos", () => {
    fc.assert(
      fc.property(fc.array(fc.option(fc.integer({ min: 0, max: 60 }), { nil: null }), { minLength: 1, maxLength: 6 }), (delays) => {
        const original = loanPaidWith(delays);
        const shuffled: RiskLoan = { ...original, payments: [...original.payments].reverse() };
        expect(assessRisk([shuffled], TODAY)).toEqual(assessRisk([original], TODAY));
      }),
    );
  });

  it("pagar siempre a tiempo nunca da un riesgo peor que pagar tarde (monotonía)", () => {
    const order = ["LOW", "NO_HISTORY", "MEDIUM", "HIGH"];
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: 60 }), { minLength: 3, maxLength: 6 }), (delays) => {
        const onTime = assessRisk([loanPaidWith(delays.map(() => 0))], TODAY).level;
        const mixed = assessRisk([loanPaidWith(delays)], TODAY).level;
        expect(order.indexOf(onTime)).toBeLessThanOrEqual(order.indexOf(mixed));
      }),
    );
  });
});
