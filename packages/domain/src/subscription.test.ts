import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { moduleSubscription } from "./subscription";

const PRICES = { CORE: 1500, TEAM: 1000, ACCOUNTING: 800, API: 1500 };

describe("moduleSubscription: lo que paga por mes un negocio que arma su sistema", () => {
  it("suma el núcleo y los módulos encendidos, con su detalle", () => {
    expect(moduleSubscription(PRICES, ["TEAM", "ACCOUNTING"])).toEqual({
      ok: true,
      lines: [
        { key: "CORE", cents: 1500 },
        { key: "TEAM", cents: 1000 },
        { key: "ACCOUNTING", cents: 800 },
      ],
      totalCents: 3300,
    });
  });

  it("sin módulos paga solo el núcleo, y el núcleo no se cuenta dos veces", () => {
    expect(moduleSubscription(PRICES, [])).toMatchObject({ ok: true, totalCents: 1500 });
    expect(moduleSubscription(PRICES, ["CORE", "TEAM"])).toMatchObject({ ok: true, totalCents: 2500 });
  });

  it("si a una parte no se le puso precio no se inventa un total: dice cuáles faltan", () => {
    expect(moduleSubscription({ CORE: 1500, TEAM: null }, ["TEAM", "API"])).toEqual({ ok: false, unpriced: ["TEAM", "API"] });
    expect(moduleSubscription({ TEAM: 1000 }, [])).toEqual({ ok: false, unpriced: ["CORE"] });
  });

  it("un módulo gratis cuenta con su línea en cero", () => {
    expect(moduleSubscription({ CORE: 1500, TEAM: 0 }, ["TEAM"])).toMatchObject({ ok: true, totalCents: 1500, lines: [{ key: "CORE", cents: 1500 }, { key: "TEAM", cents: 0 }] });
  });

  it("rechaza un precio negativo o con decimales", () => {
    expect(() => moduleSubscription({ CORE: -1 }, [])).toThrow(RangeError);
    expect(() => moduleSubscription({ CORE: 10.5 }, [])).toThrow(RangeError);
  });

  it("propiedad: el total es la suma de las líneas y apagar un módulo nunca lo sube", () => {
    const keys = ["TEAM", "ACCOUNTING", "PRESCREENING", "MARKETPLACE", "CATALOG", "PAYROLL", "BRANDING", "API"];
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: 50_000 }), { minLength: 9, maxLength: 9 }), fc.subarray(keys), (values, enabled) => {
        const prices = Object.fromEntries(["CORE", ...keys].map((key, index) => [key, values[index]!]));
        const result = moduleSubscription(prices, enabled);
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.totalCents).toBe(result.lines.reduce((sum, line) => sum + line.cents, 0));
        for (let removed = 0; removed < enabled.length; removed++) {
          const fewer = moduleSubscription(prices, enabled.filter((_, index) => index !== removed));
          expect(fewer.ok && fewer.totalCents <= result.totalCents).toBe(true);
        }
      }),
    );
  });
});
