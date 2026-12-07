import { describe, expect, it } from "vitest";
import { API_KEY_PREFIX, businessDay, generateApiKey, hashApiKey, keyFromHeader, looksLikeApiKey, prefixOf } from "./api-key";

describe("claves de API", () => {
  it("cada clave es distinta, empieza igual y es larga y aleatoria", () => {
    const keys = new Set(Array.from({ length: 200 }, () => generateApiKey()));
    expect(keys.size).toBe(200);
    for (const key of keys) {
      expect(key.startsWith(API_KEY_PREFIX)).toBe(true);
      expect(key).toHaveLength(40);
      expect(looksLikeApiKey(key)).toBe(true);
    }
  });

  it("el resumen es SHA-256 estable y no se parece a la clave", () => {
    const key = generateApiKey();
    expect(hashApiKey(key)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashApiKey(key)).toBe(hashApiKey(key));
    expect(hashApiKey(key)).not.toBe(hashApiKey(`${key}x`));
    expect(hashApiKey("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("el prefijo deja reconocer la clave sin revelarla", () => {
    const key = generateApiKey();
    expect(prefixOf(key)).toHaveLength(12);
    expect(key.startsWith(prefixOf(key))).toBe(true);
  });

  it("de la cabecera solo sirve «Bearer» con una clave de la forma correcta", () => {
    const key = generateApiKey();
    expect(keyFromHeader(`Bearer ${key}`)).toBe(key);
    expect(keyFromHeader(`bearer   ${key}  `)).toBe(key);
    for (const header of [undefined, "", `Basic ${key}`, key, `Bearer ${key} extra`, "Bearer cs_live_corta", `Bearer ${key.slice(0, -1)}!`, ["Bearer " + key]]) {
      expect(keyFromHeader(header as string | undefined)).toBeNull();
    }
  });

  it("la fecha del negocio es la de Honduras, no la de UTC", () => {
    expect(businessDay(new Date("2026-12-07T03:30:00Z"))).toBe("2026-12-06");
    expect(businessDay(new Date("2026-12-07T12:00:00Z"))).toBe("2026-12-07");
  });
});
