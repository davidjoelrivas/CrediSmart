import { describe, expect, it } from "vitest";
import { ValidationError } from "../../../shared/application/errors";
import { contrastWithWhite, normalizeColor, validateBrandColor } from "./branding";

describe("color de la marca", () => {
  it("acepta seis cifras con o sin # y en mayúsculas, y lo guarda en minúsculas", () => {
    expect(normalizeColor("#14595A")).toBe("#14595a");
    expect(normalizeColor("14595a")).toBe("#14595a");
    expect(normalizeColor("  #0F3D3E ")).toBe("#0f3d3e");
  });

  it("rechaza lo que no es un color de seis cifras", () => {
    for (const value of ["", "#fff", "#12345", "#1234567", "rojo", "#gggggg", "rgb(0,0,0)"]) {
      expect(normalizeColor(value)).toBeNull();
    }
  });

  it("mide el contraste con el texto blanco: el negro rinde 21 y el blanco 1", () => {
    expect(contrastWithWhite("#000000")).toBeCloseTo(21, 0);
    expect(contrastWithWhite("#ffffff")).toBeCloseTo(1, 1);
    expect(contrastWithWhite("#767676")).toBeGreaterThanOrEqual(4.5);
    expect(contrastWithWhite("#777777")).toBeLessThan(4.6);
  });

  it("solo deja colores donde el texto blanco se lee (contraste mínimo 4.5)", () => {
    expect(validateBrandColor("#0f3d3e")).toBe("#0f3d3e");
    expect(validateBrandColor("1a237e")).toBe("#1a237e");
    for (const light of ["#ffff00", "#7ee0c3", "#cccccc", "#ffa500"]) {
      expect(() => validateBrandColor(light)).toThrow(ValidationError);
    }
    expect(() => validateBrandColor("azul")).toThrow(ValidationError);
  });
});
