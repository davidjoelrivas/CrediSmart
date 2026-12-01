import type { LoanDefaultsView, RiskLimitsView } from "@app/contracts";

/** Datos del prestamista y sus valores iniciales. Lo legal sale impreso en el contrato y en los recibos. */
export interface OrganizationSettings {
  name: string;
  rtn: string | null;
  permitNumber: string | null;
  address: string | null;
  phone: string | null;
  aprCapBp: number | null;
  loanDefaults: LoanDefaultsView | null;
  riskLimits: RiskLimitsView | null;
}

/** El RTN hondureño tiene 14 dígitos; se guarda como 0000-0000-000000 para que se lea bien en el contrato. */
export function normalizeRtn(value: string): string | null {
  const digits = value.replace(/[\s-]/g, "");
  if (!/^\d{14}$/.test(digits)) {
    return null;
  }
  return `${digits.slice(0, 4)}-${digits.slice(4, 8)}-${digits.slice(8)}`;
}
