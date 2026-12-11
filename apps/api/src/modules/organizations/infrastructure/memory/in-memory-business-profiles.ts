import { defaultDisabledModules, type BillingModel, type BusinessType, type ModuleKey, type PricedModule } from "@app/contracts";
import type { BusinessProfileRecord, BusinessProfileRepository } from "../../application/ports";

interface Entry {
  businessType: BusinessType;
  disabledModules: ModuleKey[];
  billingModel: BillingModel;
}

/** Tipo de negocio, módulos y precios en memoria, para pruebas. El nombre, la dirección y si es la plataforma vienen de `source`. */
export class InMemoryBusinessProfileRepository implements BusinessProfileRepository {
  readonly entries = new Map<string, Entry>();
  readonly prices: Partial<Record<PricedModule, number>> = {};

  constructor(
    private readonly source: {
      organization(organizationId: string): Promise<{ name: string; slug: string | null; kind: "LENDER" | "PLATFORM"; businessType?: BusinessType } | null>;
      platformAdminIds(): Promise<string[]>;
    },
  ) {}

  private entry(organizationId: string, businessType: BusinessType = "LENDER"): Entry {
    let entry = this.entries.get(organizationId);
    if (!entry) {
      entry = { businessType, disabledModules: defaultDisabledModules(businessType), billingModel: "PLAN" };
      this.entries.set(organizationId, entry);
    }
    return entry;
  }

  async profile(organizationId: string): Promise<BusinessProfileRecord | null> {
    const organization = await this.source.organization(organizationId);
    if (!organization) {
      return null;
    }
    const entry = this.entry(organizationId, organization.businessType);
    return { name: organization.name, slug: organization.slug, kind: organization.kind, businessType: entry.businessType, disabledModules: [...entry.disabledModules], billingModel: entry.billingModel };
  }

  async saveBusinessType(organizationId: string, businessType: BusinessType): Promise<void> {
    this.entry(organizationId).businessType = businessType;
  }

  async saveDisabledModules(organizationId: string, modules: ModuleKey[]): Promise<void> {
    this.entry(organizationId).disabledModules = [...modules];
  }

  async saveBillingModel(organizationId: string, billingModel: BillingModel): Promise<void> {
    this.entry(organizationId).billingModel = billingModel;
  }

  async modulePrices(): Promise<Partial<Record<PricedModule, number>>> {
    return { ...this.prices };
  }

  async saveModulePrice(module: PricedModule, priceCents: number | null): Promise<void> {
    if (priceCents === null) {
      delete this.prices[module];
    } else {
      this.prices[module] = priceCents;
    }
  }

  async platformAdminIds(): Promise<string[]> {
    return this.source.platformAdminIds();
  }
}
