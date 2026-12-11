import { describe, expect, it } from "vitest";
import { MODULE_INFO, MODULE_KEYS, PRICED_MODULES, moduleStates, setModulePriceRequest, setModulesRequest, vocabularyOf } from "./business";

describe("tipo de negocio y módulos", () => {
  it("cada tipo de negocio usa sus palabras y, sin tipo, las de un prestamista", () => {
    expect(vocabularyOf("COMMERCE").loans).toBe("Ventas a plazos");
    expect(vocabularyOf("EMPLOYER").borrowers).toBe("Colaboradores");
    expect(vocabularyOf(null)).toEqual(vocabularyOf("LENDER"));
  });

  it("de la lista de apagados a encendido o apagado por módulo", () => {
    expect(moduleStates([])).toEqual(Object.fromEntries(MODULE_KEYS.map((key) => [key, true])));
    expect(moduleStates(["API"])).toMatchObject({ API: false, TEAM: true });
  });

  it("todo lo que tiene precio tiene nombre, descripción y un precio sugerido", () => {
    for (const part of PRICED_MODULES) {
      expect(MODULE_INFO[part].label.length).toBeGreaterThan(2);
      expect(MODULE_INFO[part].suggestedPriceCents).toBeGreaterThan(0);
    }
  });

  it("valida lo que llega: módulos conocidos y precios dentro del rango", () => {
    expect(setModulesRequest.safeParse({ enabled: ["TEAM", "API"] }).success).toBe(true);
    expect(setModulesRequest.safeParse({ enabled: ["CORE"] }).success).toBe(false);
    expect(setModulePriceRequest.safeParse({ priceCents: null }).success).toBe(true);
    expect(setModulePriceRequest.safeParse({ priceCents: -1 }).success).toBe(false);
  });
});
