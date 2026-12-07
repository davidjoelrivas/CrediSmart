import { randomInt } from "node:crypto";
import type { CertificateStatsView, CertificateStatus } from "@app/contracts";

/** Cuántos días vale una constancia desde que se emite. */
export const CERTIFICATE_DAYS = 90;

/** Una constancia de pagos que un prestamista emite a su cliente. Es un papel con un código: no se comparte ninguna base. */
export interface PaymentCertificate {
  id: string;
  organizationId: string;
  borrowerId: string;
  issuedBy: string;
  code: string;
  /** Nombre de pila e inicial del apellido («María L.»): para reconocerla sin mostrar sus datos. */
  borrowerLabel: string;
  stats: CertificateStatsView;
  issuedOn: string;
  expiresOn: string;
  revokedAt: Date | null;
}

// Sin 0/O ni 1/I/L: se lee, se dicta por teléfono y se copia sin confundirse.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 12;

/** Un código de 12 caracteres (unos 59 bits): no se adivina probando. */
export function newCertificateCode(): string {
  let code = "";
  for (let index = 0; index < CODE_LENGTH; index += 1) {
    code += ALPHABET[randomInt(ALPHABET.length)];
  }
  return code;
}

/** Lo que la persona escribió (con espacios, guiones o minúsculas) como el código guardado; null si no tiene su forma. */
export function normalizeCertificateCode(value: string): string | null {
  const code = value.replace(/[\s-]/g, "").toUpperCase();
  return code.length === CODE_LENGTH && [...code].every((char) => ALPHABET.includes(char)) ? code : null;
}

/** «María Fernanda López Pineda» → «María L.». */
export function labelOf(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  const first = parts[0] ?? "Cliente";
  const lastName = parts.length > 2 ? parts[parts.length - 2] : parts[1];
  return lastName ? `${first} ${lastName[0]!.toUpperCase()}.` : first;
}

export function statusOf(certificate: Pick<PaymentCertificate, "expiresOn" | "revokedAt">, today: string): CertificateStatus {
  if (certificate.revokedAt) {
    return "REVOKED";
  }
  return certificate.expiresOn < today ? "EXPIRED" : "VALID";
}

export function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}
