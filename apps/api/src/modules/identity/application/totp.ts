import { createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

/**
 * Códigos de un solo uso por tiempo (TOTP, RFC 6238), los mismos que generan Google Authenticator, Microsoft Authenticator,
 * Authy, 1Password o Bitwarden: HMAC-SHA1, 6 dígitos, periodos de 30 segundos. Sin dependencias: solo `node:crypto`.
 */
export const TOTP_PERIOD_SECONDS = 30;
export const TOTP_DIGITS = 6;
/** Se aceptan el periodo anterior y el siguiente: tolera un reloj del teléfono algo desfasado. */
export const TOTP_WINDOW = 1;

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += BASE32[(value << (5 - bits)) & 31];
  }
  return out;
}

export function base32Decode(text: string): Buffer {
  const clean = text.replace(/[\s=-]/g, "").toUpperCase();
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of clean) {
    const index = BASE32.indexOf(char);
    if (index < 0) {
      throw new Error("Texto base32 inválido");
    }
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/** Secreto nuevo: 20 bytes aleatorios (160 bits, lo que recomienda el RFC) en base32, como lo piden las apps. */
export function newTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

/** El periodo de 30 segundos al que pertenece un instante. */
export function stepAt(instant: Date): number {
  return Math.floor(instant.getTime() / 1000 / TOTP_PERIOD_SECONDS);
}

/** El código de 6 dígitos de un periodo. */
export function totpCode(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac("sha1", base32Decode(secret)).update(counter).digest();
  const offset = digest[digest.length - 1]! & 0x0f;
  const binary = ((digest[offset]! & 0x7f) << 24) | (digest[offset + 1]! << 16) | (digest[offset + 2]! << 8) | digest[offset + 3]!;
  return String(binary % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, "0");
}

/**
 * Comprueba un código y devuelve el periodo en que coincide (null si no coincide). Compara en tiempo constante.
 * Los periodos hasta `afterStep` ya se usaron y no se aceptan otra vez.
 */
export function verifyTotp(secret: string, code: string, now: Date, afterStep: number | null = null): number | null {
  if (!new RegExp(`^\\d{${TOTP_DIGITS}}$`).test(code)) {
    return null;
  }
  const given = Buffer.from(code);
  const current = stepAt(now);
  let matched: number | null = null;
  // Se recorren todos los periodos de la ventana sin cortar al primer acierto, para no variar el tiempo de respuesta.
  for (let step = current - TOTP_WINDOW; step <= current + TOTP_WINDOW; step += 1) {
    if (step >= 0 && timingSafeEqual(given, Buffer.from(totpCode(secret, step))) && (afterStep === null || step > afterStep)) {
      matched = step;
    }
  }
  return matched;
}

/** La dirección que lee la app autenticadora (la web la muestra como código QR). */
export function otpauthUri(secret: string, account: string, issuer = "CrediSmart"): string {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
  const query = new URLSearchParams({ secret, issuer, algorithm: "SHA1", digits: String(TOTP_DIGITS), period: String(TOTP_PERIOD_SECONDS) });
  return `otpauth://totp/${label}?${query.toString()}`;
}

// Sin 0/O ni 1/I/L: se leen y se copian sin confundirse.
const BACKUP_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const BACKUP_LENGTH = 10;
export const BACKUP_CODE_COUNT = 10;

/** Un código de respaldo: 10 caracteres (unos 49 bits), mostrados en dos grupos de cinco. */
export function newBackupCode(): string {
  let raw = "";
  for (let index = 0; index < BACKUP_LENGTH; index += 1) {
    raw += BACKUP_ALPHABET[randomInt(BACKUP_ALPHABET.length)];
  }
  return `${raw.slice(0, 5)}-${raw.slice(5)}`;
}

/** Lo que la persona escribió, sin guiones ni espacios y en mayúsculas; null si no tiene la forma de un código de respaldo. */
export function normalizeBackupCode(value: string): string | null {
  const clean = value.replace(/[\s-]/g, "").toUpperCase();
  return clean.length === BACKUP_LENGTH && [...clean].every((char) => BACKUP_ALPHABET.includes(char)) ? clean : null;
}
