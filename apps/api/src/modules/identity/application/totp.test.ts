import { describe, expect, it } from "vitest";
import { base32Decode, base32Encode, newBackupCode, newTotpSecret, normalizeBackupCode, otpauthUri, stepAt, totpCode, verifyTotp } from "./totp";

// Vectores del RFC 6238 (apéndice B), secreto «12345678901234567890», SHA-1. El RFC da 8 dígitos; aquí se usan los 6 últimos.
const RFC_SECRET = base32Encode(Buffer.from("12345678901234567890"));
const RFC_VECTORS: Array<[number, string]> = [
  [59, "287082"],
  [1111111109, "081804"],
  [1111111111, "050471"],
  [1234567890, "005924"],
  [2000000000, "279037"],
  [20000000000, "353130"],
];

describe("TOTP (RFC 6238)", () => {
  it.each(RFC_VECTORS)("da el código oficial del estándar para el segundo %i", (seconds, expected) => {
    expect(totpCode(RFC_SECRET, stepAt(new Date(seconds * 1000)))).toBe(expected);
  });

  it("acepta el código del periodo actual, el anterior y el siguiente, y nada más", () => {
    const now = new Date(1_700_000_000_000);
    const step = stepAt(now);
    for (const offset of [-1, 0, 1]) {
      expect(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, step + offset), now)).toBe(step + offset);
    }
    for (const offset of [-2, 2, 10]) {
      expect(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, step + offset), now)).toBeNull();
    }
  });

  it("no acepta dos veces el mismo periodo (ni uno anterior) cuando se indica el último usado", () => {
    const now = new Date(1_700_000_000_000);
    const step = stepAt(now);
    expect(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, step), now, step - 1)).toBe(step);
    expect(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, step), now, step)).toBeNull();
    expect(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, step - 1), now, step)).toBeNull();
  });

  it("rechaza lo que no son seis dígitos", () => {
    const now = new Date(1_700_000_000_000);
    for (const value of ["", "12345", "1234567", "12345a", " 123456", "٠٠٠٠٠٠"]) {
      expect(verifyTotp(RFC_SECRET, value, now)).toBeNull();
    }
  });

  it("no acepta el código de otro secreto", () => {
    const now = new Date(1_700_000_000_000);
    expect(verifyTotp(newTotpSecret(), totpCode(RFC_SECRET, stepAt(now)), now)).toBeNull();
  });
});

describe("base32 y secretos", () => {
  it("codifica y decodifica sin perder nada", () => {
    for (const text of ["", "f", "fo", "foo", "foob", "fooba", "foobar"]) {
      expect(base32Decode(base32Encode(Buffer.from(text))).toString()).toBe(text);
    }
    expect(base32Encode(Buffer.from("foobar"))).toBe("MZXW6YTBOI");
  });

  it("ignora espacios, guiones y minúsculas al decodificar, y rechaza lo que no es base32", () => {
    expect(base32Decode("mzxw 6ytb-oi").toString()).toBe("foobar");
    expect(() => base32Decode("0189")).toThrow();
  });

  it("el secreto nuevo tiene 160 bits en base32 y es distinto cada vez", () => {
    const secret = newTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(base32Decode(secret)).toHaveLength(20);
    expect(newTotpSecret()).not.toBe(secret);
  });

  it("arma la dirección que lee la app autenticadora", () => {
    const uri = new URL(otpauthUri("ABC234", "ana@ejemplo.com"));
    expect(uri.protocol).toBe("otpauth:");
    expect(uri.host).toBe("totp");
    expect(decodeURIComponent(uri.pathname)).toBe("/CrediSmart:ana@ejemplo.com");
    expect(Object.fromEntries(uri.searchParams)).toEqual({ secret: "ABC234", issuer: "CrediSmart", algorithm: "SHA1", digits: "6", period: "30" });
  });
});

describe("códigos de respaldo", () => {
  it("tienen dos grupos de cinco caracteres sin letras que se confunden", () => {
    for (let index = 0; index < 50; index += 1) {
      expect(newBackupCode()).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{5}-[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{5}$/);
    }
  });

  it("se reconocen escritos con minúsculas, sin guion o con espacios", () => {
    expect(normalizeBackupCode("abcde-fghjk")).toBe("ABCDEFGHJK");
    expect(normalizeBackupCode(" ABCDE FGHJK ")).toBe("ABCDEFGHJK");
  });

  it("no se confunden con un código de la app ni con texto cualquiera", () => {
    for (const value of ["123456", "", "ABCDE-FGHJ", "ABCDE-FGHJK1", "ABCDE-FGHJ0", "ABCDE-FGHJO"]) {
      expect(normalizeBackupCode(value)).toBeNull();
    }
  });
});
