import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ALERT_MIN_DAYS_OVERDUE, alertEligibility, clientsRange, median, trustIndex, TRUST_WEIGHTS, type TrustInputs } from "./trust";

const base = { loanStatus: "ACTIVE" as const, outstandingCents: 500_000, privacyConsented: true, today: "2026-12-10" };

describe("alertEligibility", () => {
  it("permite reportar un préstamo activo con más de 90 días de atraso y vence a los dos años", () => {
    const result = alertEligibility({ ...base, oldestUnpaidDueDate: "2026-09-01" });
    expect(result).toEqual({ eligible: true, daysOverdue: 100, expiresOn: "2028-12-09" });
  });

  it("no permite reportar un atraso de 90 días o menos", () => {
    const result = alertEligibility({ ...base, oldestUnpaidDueDate: "2026-09-11" });
    expect(result.eligible).toBe(false);
    expect(!result.eligible && result.reason).toContain(`${ALERT_MIN_DAYS_OVERDUE} días`);
  });

  it("permite reportar un préstamo castigado aunque el atraso sea corto", () => {
    expect(alertEligibility({ ...base, loanStatus: "WRITTEN_OFF", oldestUnpaidDueDate: "2026-12-01" }).eligible).toBe(true);
  });

  it("no permite reportar sin consentimiento, sin saldo o un préstamo pagado", () => {
    expect(alertEligibility({ ...base, privacyConsented: false, oldestUnpaidDueDate: "2026-01-01" }).eligible).toBe(false);
    expect(alertEligibility({ ...base, outstandingCents: 0, oldestUnpaidDueDate: "2026-01-01" }).eligible).toBe(false);
    expect(alertEligibility({ ...base, loanStatus: "PAID_OFF", oldestUnpaidDueDate: "2026-01-01" }).eligible).toBe(false);
  });
});

const neutral: TrustInputs = {
  completedLoans: 0,
  averageOfferAprBp: null,
  marketMedianAprBp: null,
  averageResponseHours: null,
  acceptedOffers: 0,
  fulfilledOffers: 0,
  averageRating: null,
};

describe("trustIndex", () => {
  it("un negocio sin datos queda en el medio de cada parte (salvo el historial)", () => {
    expect(trustIndex(neutral)).toEqual({ score: 35, parts: { history: 0, fairCost: 12.5, speed: 10, fulfillment: 7.5, rating: 5 } });
  });

  it("el mejor negocio posible llega a 100", () => {
    const best = trustIndex({ completedLoans: 100, averageOfferAprBp: 5_000, marketMedianAprBp: 10_000, averageResponseHours: 1, acceptedOffers: 4, fulfilledOffers: 4, averageRating: 5 });
    expect(best.score).toBe(100);
  });

  it("los pesos suman 100", () => {
    expect(Object.values(TRUST_WEIGHTS).reduce((sum, weight) => sum + weight, 0)).toBe(100);
  });

  const inputs = fc.record({
    completedLoans: fc.integer({ min: 0, max: 5_000 }),
    averageOfferAprBp: fc.option(fc.integer({ min: 0, max: 2_000_000 }), { nil: null }),
    marketMedianAprBp: fc.option(fc.integer({ min: 1, max: 2_000_000 }), { nil: null }),
    averageResponseHours: fc.option(fc.double({ min: 0, max: 1_000, noNaN: true }), { nil: null }),
    acceptedOffers: fc.integer({ min: 0, max: 200 }),
    fulfilledOffers: fc.integer({ min: 0, max: 200 }),
    averageRating: fc.option(fc.double({ min: 1, max: 5, noNaN: true }), { nil: null }),
  });

  it("siempre da un entero entre 0 y 100", () => {
    fc.assert(
      fc.property(inputs, (value) => {
        const { score } = trustIndex(value);
        return Number.isInteger(score) && score >= 0 && score <= 100;
      }),
    );
  });

  it("cobrar más caro nunca sube el índice", () => {
    fc.assert(
      fc.property(inputs, fc.integer({ min: 1, max: 100_000 }), (value, extra) => {
        if (value.averageOfferAprBp === null) return true;
        return trustIndex({ ...value, averageOfferAprBp: value.averageOfferAprBp + extra }).score <= trustIndex(value).score;
      }),
    );
  });

  it("más préstamos completos nunca bajan el índice", () => {
    fc.assert(fc.property(inputs, (value) => trustIndex({ ...value, completedLoans: value.completedLoans + 10 }).score >= trustIndex(value).score));
  });
});

describe("median y clientsRange", () => {
  it("calcula la mediana", () => {
    expect(median([])).toBeNull();
    expect(median([30, 10, 20])).toBe(20);
    expect(median([10, 20, 30, 40])).toBe(25);
  });

  it("muestra el volumen en rangos", () => {
    expect(clientsRange(3)).toBe("Menos de 10 clientes");
    expect(clientsRange(75)).toBe("De 50 a 99 clientes");
    expect(clientsRange(900)).toBe("500 clientes o más");
  });
});
