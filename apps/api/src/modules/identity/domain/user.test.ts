import { describe, expect, it } from "vitest";
import { InvalidUserError, normalizeEmail } from "./user";

describe("normalizeEmail", () => {
  it("quita espacios, pasa a minúsculas y acepta un correo normal", () => {
    expect(normalizeEmail("  Ana.Perez@Ejemplo.COM ")).toBe("ana.perez@ejemplo.com");
  });

  it("rechaza lo que no es un correo", () => {
    for (const value of ["", "sin-arroba", "a@b", "a b@c.com", "@c.com", "a@@c.com"]) {
      expect(() => normalizeEmail(value)).toThrow(InvalidUserError);
    }
  });

  it("rechaza un correo de más de 190 caracteres sin ponerse lento con textos enormes", () => {
    const started = Date.now();
    expect(() => normalizeEmail(`a@${".".repeat(200_000)}`)).toThrow(InvalidUserError);
    expect(() => normalizeEmail(`${"a".repeat(200)}@ejemplo.com`)).toThrow(InvalidUserError);
    expect(Date.now() - started).toBeLessThan(1000);
  });
});
