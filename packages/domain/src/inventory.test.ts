import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { availableUnits, grossMarginCents, InsufficientStockError, stockAfter, summarizeMargin } from "./inventory";

describe("existencias disponibles", () => {
  it("resta lo ya vendido que falta entregar y nunca baja de cero", () => {
    expect(availableUnits(5, 2)).toBe(3);
    expect(availableUnits(2, 2)).toBe(0);
    expect(availableUnits(1, 4)).toBe(0);
  });

  it("rechaza cantidades negativas o con decimales", () => {
    expect(() => availableUnits(-1, 0)).toThrow(RangeError);
    expect(() => availableUnits(1, 0.5)).toThrow(RangeError);
  });
});

describe("movimientos de existencias", () => {
  it("suma una entrada y resta una salida", () => {
    expect(stockAfter(3, 4)).toBe(7);
    expect(stockAfter(3, -3)).toBe(0);
  });

  it("no deja las existencias en negativo", () => {
    expect(() => stockAfter(2, -3)).toThrow(InsufficientStockError);
  });

  it("un movimiento de cero o con decimales no es un movimiento", () => {
    expect(() => stockAfter(2, 0)).toThrow(RangeError);
    expect(() => stockAfter(2, 1.5)).toThrow(RangeError);
  });

  it("propiedad: aplicar una secuencia válida deja la suma exacta y jamás un valor negativo", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 1000 }), fc.array(fc.integer({ min: -50, max: 50 }).filter((value) => value !== 0), { maxLength: 40 }), (start, changes) => {
        let stock = start;
        let expected = start;
        for (const change of changes) {
          try {
            stock = stockAfter(stock, change);
            expected += change;
          } catch (error) {
            expect(error).toBeInstanceOf(InsufficientStockError);
            expect(stock + change).toBeLessThan(0);
          }
          expect(stock).toBeGreaterThanOrEqual(0);
        }
        expect(stock).toBe(expected);
      }),
    );
  });
});

describe("ganancia bruta", () => {
  it("es precio menos costo, y no se inventa si el costo no se sabe", () => {
    expect(grossMarginCents(1_800_000, 1_300_000)).toBe(500_000);
    expect(grossMarginCents(1_000, 1_500)).toBe(-500);
    expect(grossMarginCents(1_000, null)).toBeNull();
  });
});

describe("resumen de margen", () => {
  it("solo cuenta lo que tiene costo conocido y dice cuánto quedó fuera", () => {
    const summary = summarizeMargin([
      { units: 2, revenueCents: 3_600_000, costCents: 2_600_000, unitsWithCost: 2, revenueWithCostCents: 3_600_000 },
      { units: 3, revenueCents: 900_000, costCents: 0, unitsWithCost: 0, revenueWithCostCents: 0 },
    ]);
    expect(summary).toEqual({ units: 5, revenueCents: 4_500_000, costCents: 2_600_000, revenueWithCostCents: 3_600_000, marginCents: 1_000_000, marginBp: 2778, unitsWithoutCost: 3 });
  });

  it("sin nada con costo, el margen queda sin calcular", () => {
    expect(summarizeMargin([{ units: 1, revenueCents: 500, costCents: 0, unitsWithCost: 0, revenueWithCostCents: 0 }]).marginBp).toBeNull();
    expect(summarizeMargin([]).marginBp).toBeNull();
  });

  it("rechaza datos incoherentes", () => {
    expect(() => summarizeMargin([{ units: 1, revenueCents: 500, costCents: 100, unitsWithCost: 2, revenueWithCostCents: 500 }])).toThrow(RangeError);
    expect(() => summarizeMargin([{ units: 1, revenueCents: -5, costCents: 0, unitsWithCost: 0, revenueWithCostCents: 0 }])).toThrow(RangeError);
  });
});
