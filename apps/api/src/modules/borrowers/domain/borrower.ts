import type { BorrowerView } from "@app/contracts";
import { normalizePhone } from "../../identity/domain/user";
import { ValidationError } from "../../../shared/application/errors";

export type { BorrowerView };
export type BorrowerStatus = "ACTIVE" | "INACTIVE" | "BLOCKED";

/** Cliente (persona que recibe préstamos). El DNI viaja completo dentro del sistema y cifrado en la base de datos. */
export interface Borrower {
  id: string;
  organizationId: string;
  fullName: string;
  /** DNI sin guiones (13 dígitos). */
  nationalId: string;
  phone: string | null;
  address: string | null;
  status: BorrowerStatus;
  /** Fecha en que aceptó el aviso de privacidad (AAAA-MM-DD). */
  privacyConsentOn: string | null;
  createdOn: string;
  /** El cobrador a cargo de este cliente (su cartera). Sin cobrador, solo lo ve el dueño. */
  collectorId: string | null;
  /** Código de empleado (empresas que prestan a sus colaboradores): así lo encuentra Recursos Humanos en su planilla. */
  employeeCode: string | null;
}

/** DNI hondureño: 13 dígitos (se acepta con guiones o espacios: 0801-1990-12345). */
export function normalizeNationalId(value: string): string {
  const digits = value.replace(/[\s-]/g, "");
  if (!/^\d{13}$/.test(digits)) {
    throw new ValidationError("El DNI debe tener 13 dígitos (por ejemplo 0801-1990-12345)");
  }
  return digits;
}

export function cleanName(value: string): string {
  const name = value.trim().replace(/\s+/g, " ");
  if (name.length < 3 || name.length > 200) {
    throw new ValidationError("El nombre debe tener entre 3 y 200 caracteres");
  }
  return name;
}

export function cleanPhone(value: string | undefined | null): string | null {
  if (!value?.trim()) {
    return null;
  }
  try {
    return normalizePhone(value);
  } catch {
    throw new ValidationError("El teléfono debe tener 8 dígitos");
  }
}

export function cleanAddress(value: string | undefined | null): string | null {
  const address = value?.trim() ?? "";
  if (address.length > 300) {
    throw new ValidationError("La dirección no puede pasar de 300 caracteres");
  }
  return address === "" ? null : address;
}

const EMPLOYEE_CODE_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N} ._/-]*$/u;

/** Código de empleado: opcional, hasta 30 caracteres, letras, números, espacios y . _ / - (por ejemplo «EMP-0012»). */
export function cleanEmployeeCode(value: string | undefined | null): string | null {
  const code = value?.trim().replace(/\s+/g, " ") ?? "";
  if (code === "") {
    return null;
  }
  if (code.length > 30 || !EMPLOYEE_CODE_PATTERN.test(code)) {
    throw new ValidationError("El código de empleado admite hasta 30 letras, números, espacios y . _ / -");
  }
  return code;
}

/** 0801-1990-12345 → ****-****-12345: solo se ven los últimos 5 dígitos, suficientes para reconocerlo. */
export function maskNationalId(nationalId: string): string {
  return `****-****-${nationalId.slice(-5)}`;
}

export function viewOf(borrower: Borrower): BorrowerView {
  return {
    id: borrower.id,
    fullName: borrower.fullName,
    nationalIdMasked: maskNationalId(borrower.nationalId),
    phone: borrower.phone,
    address: borrower.address,
    status: borrower.status,
    privacyConsentOn: borrower.privacyConsentOn,
    createdOn: borrower.createdOn,
    collectorId: borrower.collectorId,
    employeeCode: borrower.employeeCode,
  };
}
