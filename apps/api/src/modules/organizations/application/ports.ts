import type { PaymentAccount } from "../domain/payment-account";
import type { OrganizationSettings } from "../domain/settings";

export interface OrganizationSummary {
  id: string;
  name: string;
  /** Datos legales del prestamista; salen en el contrato y los recibos cuando existen. */
  rtn?: string | null;
  permitNumber?: string | null;
  address?: string | null;
  phone?: string | null;
}

export interface OrganizationRepository {
  findById(id: string): Promise<OrganizationSummary | null>;
  /** Todas las organizaciones: lo usan las tareas automáticas (por ejemplo, el cálculo diario de mora). */
  listIds(): Promise<string[]>;
  getSettings(id: string): Promise<OrganizationSettings | null>;
  saveSettings(id: string, settings: OrganizationSettings): Promise<void>;
}

export interface PaymentAccountRepository {
  save(account: PaymentAccount): Promise<void>;
  findById(organizationId: string, id: string): Promise<PaymentAccount | null>;
  /** Más antiguas primero. Con `activeOnly`, solo las que hoy se piden a los clientes. */
  list(organizationId: string, options: { activeOnly: boolean }): Promise<PaymentAccount[]>;
  deactivate(organizationId: string, id: string): Promise<void>;
}
