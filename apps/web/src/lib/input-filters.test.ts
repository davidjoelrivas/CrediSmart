import { describe, expect, it } from "vitest";
import { decimalText, digitsOnly, dniText, integerText, moneyText, phoneText, rtnText } from "./input-filters";

/** Textos al azar, siempre los mismos (semilla fija): letras, números, signos y espacios mezclados. */
function randomTexts(count: number, maxLength: number): string[] {
  let seed = 123456789;
  const next = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  const alphabet = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "a", "b", "c", "x", "y", "z", " ", ",", ".", "-", "+", "(", ")", "L", "p", "s", "\n", "\t", "'", '"', "á", "ñ"];
  return Array.from({ length: count }, () => Array.from({ length: Math.floor(next() * maxLength) }, () => alphabet[Math.floor(next() * alphabet.length)]).join(""));
}

describe("filtros de entrada", () => {
  it("el DNI solo admite 13 dígitos, con sus guiones puestos", () => {
    expect(dniText("0801199012345")).toBe("0801-1990-12345");
    expect(dniText("0801-1990-12345")).toBe("0801-1990-12345");
    expect(dniText("08011990123459999")).toBe("0801-1990-12345");
    expect(dniText("abc0801xyz")).toBe("0801");
    expect(dniText("0801-")).toBe("0801");
    expect(dniText("")).toBe("");
  });

  it("el teléfono solo admite 8 dígitos y no pasa de ahí", () => {
    expect(phoneText("99887766")).toBe("9988-7766");
    expect(phoneText("9988 7766")).toBe("9988-7766");
    expect(phoneText("+504 9988-7766 ext 55")).toBe("5049-9887");
    expect(phoneText("9".repeat(500))).toBe("9999-9999");
    expect(phoneText("llamar")).toBe("");
  });

  it("el RTN admite 14 dígitos", () => {
    expect(rtnText("08011990123456")).toBe("0801-1990-123456");
    expect(rtnText("0801199012345600")).toBe("0801-1990-123456");
  });

  it("un monto escrito en letras no entra, y los decimales se limitan a dos", () => {
    expect(moneyText("ocho mil")).toBe("");
    expect(moneyText("8,000 lempiras")).toBe("8,000");
    expect(moneyText("8000.567")).toBe("8000.56");
    expect(moneyText("8.0.0")).toBe("8.00");
    expect(moneyText("L 2,750.50")).toBe("2,750.50");
    expect(moneyText("9".repeat(40))).toHaveLength(15);
  });

  it("enteros y porcentajes", () => {
    expect(integerText("12 cuotas")).toBe("12");
    expect(integerText("1234", 3)).toBe("123");
    expect(decimalText("5,5")).toBe("5.5");
    expect(decimalText("12.345")).toBe("12.34");
    expect(decimalText("cinco")).toBe("");
    expect(digitsOnly("a1b2c3", 2)).toBe("12");
  });

  it("nunca deja letras ni pasa del largo permitido, con cualquier texto", () => {
    for (const text of [...randomTexts(2000, 300), "9".repeat(500)]) {
      expect(dniText(text).replace(/-/g, "")).toMatch(/^\d{0,13}$/);
      expect(phoneText(text).replace(/-/g, "")).toMatch(/^\d{0,8}$/);
      expect(rtnText(text).replace(/-/g, "")).toMatch(/^\d{0,14}$/);
      expect(moneyText(text)).toMatch(/^[\d,]*(\.\d{0,2})?$/);
      expect(decimalText(text)).toMatch(/^\d*(\.\d{0,2})?$/);
      expect(integerText(text)).toMatch(/^\d{0,3}$/);
    }
  });

  it("es idempotente: aplicar el filtro dos veces da lo mismo (no se «come» lo que ya está bien)", () => {
    for (const text of randomTexts(2000, 60)) {
      expect(dniText(dniText(text))).toBe(dniText(text));
      expect(phoneText(phoneText(text))).toBe(phoneText(text));
      expect(moneyText(moneyText(text))).toBe(moneyText(text));
      expect(decimalText(decimalText(text))).toBe(decimalText(text));
    }
  });
});
