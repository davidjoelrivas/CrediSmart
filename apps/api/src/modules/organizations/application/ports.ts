import type { BillingModel, BusinessType, ModuleKey, PricedModule } from "@app/contracts";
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

export interface OrganizationLogo {
  contentType: "image/png" | "image/jpeg";
  content: Buffer;
}

/** La marca del prestamista: color y logo. Sin nada guardado, el sistema usa los colores de CrediSmart. */
export interface BrandingRepository {
  /** null si la organización no existe. `displayName` es el nombre comercial (null = se usa `name`). */
  get(organizationId: string): Promise<{ name: string; displayName: string | null; color: string | null; logo: OrganizationLogo | null } | null>;
  saveColor(organizationId: string, color: string | null): Promise<void>;
  saveLogo(organizationId: string, logo: OrganizationLogo | null): Promise<void>;
  saveDisplayName(organizationId: string, displayName: string | null): Promise<void>;
}

/** Lo que hace falta del negocio para armar su perfil: su tipo y sus módulos apagados. */
export interface BusinessProfileRecord {
  name: string;
  slug: string | null;
  /** LENDER = un negocio; PLATFORM = la propia plataforma (no tiene tipo ni módulos). */
  kind: "LENDER" | "PLATFORM";
  businessType: BusinessType;
  disabledModules: ModuleKey[];
  /** Cómo se le cobra la suscripción: por el precio de su plan o por el núcleo y sus módulos. */
  billingModel: BillingModel;
}

export interface BusinessProfileRepository {
  profile(organizationId: string): Promise<BusinessProfileRecord | null>;
  saveBusinessType(organizationId: string, businessType: BusinessType): Promise<void>;
  saveDisabledModules(organizationId: string, modules: ModuleKey[]): Promise<void>;
  saveBillingModel(organizationId: string, billingModel: BillingModel): Promise<void>;
  /** Precio mensual de cada parte, en centavos de dólar (lo que no tiene fila, no está). */
  modulePrices(): Promise<Partial<Record<PricedModule, number>>>;
  saveModulePrice(module: PricedModule, priceCents: number | null, actorId: string): Promise<void>;
  /** Las cuentas activas de administrador de plataforma (para avisarles de un pedido de módulo). */
  platformAdminIds(): Promise<string[]>;
}
