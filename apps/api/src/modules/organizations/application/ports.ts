import type { PaymentAccount } from "../domain/payment-account";

export interface OrganizationSummary {
  id: string;
  name: string;
}

export interface OrganizationRepository {
  findById(id: string): Promise<OrganizationSummary | null>;
  /** Todas las organizaciones: lo usan las tareas automáticas (por ejemplo, el cálculo diario de mora). */
  listIds(): Promise<string[]>;
}

export interface PaymentAccountRepository {
  save(account: PaymentAccount): Promise<void>;
  findById(organizationId: string, id: string): Promise<PaymentAccount | null>;
  /** Más antiguas primero. Con `activeOnly`, solo las que hoy se piden a los clientes. */
  list(organizationId: string, options: { activeOnly: boolean }): Promise<PaymentAccount[]>;
  deactivate(organizationId: string, id: string): Promise<void>;
}
