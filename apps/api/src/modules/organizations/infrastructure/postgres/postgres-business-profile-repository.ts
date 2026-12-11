import type { BillingModel, BusinessType, ModuleKey, PricedModule } from "@app/contracts";
import type { Pool } from "pg";
import { asNullableString, asNumber, asString, runStatement, selectRows } from "../../../../shared/infrastructure/postgres/sql";
import type { BusinessProfileRecord, BusinessProfileRepository } from "../../application/ports";

export class PostgresBusinessProfileRepository implements BusinessProfileRepository {
  constructor(private readonly pool: Pool) {}

  async profile(organizationId: string): Promise<BusinessProfileRecord | null> {
    const [row] = await selectRows(this.pool, "SELECT name, slug, kind, business_type, disabled_modules, billing_model FROM organizations WHERE id = $1", [organizationId]);
    if (!row) {
      return null;
    }
    return {
      name: asString(row.name),
      slug: asNullableString(row.slug),
      kind: asString(row.kind) as BusinessProfileRecord["kind"],
      businessType: asString(row.business_type) as BusinessType,
      disabledModules: (row.disabled_modules as string[] | null ?? []) as ModuleKey[],
      billingModel: asString(row.billing_model) as BillingModel,
    };
  }

  async saveBusinessType(organizationId: string, businessType: BusinessType): Promise<void> {
    await runStatement(this.pool, "UPDATE organizations SET business_type = $2 WHERE id = $1", [organizationId, businessType]);
  }

  async saveDisabledModules(organizationId: string, modules: ModuleKey[]): Promise<void> {
    await runStatement(this.pool, "UPDATE organizations SET disabled_modules = $2::text[] WHERE id = $1", [organizationId, modules]);
  }

  async saveBillingModel(organizationId: string, billingModel: BillingModel): Promise<void> {
    await runStatement(this.pool, "UPDATE organizations SET billing_model = $2 WHERE id = $1", [organizationId, billingModel]);
  }

  async modulePrices(): Promise<Partial<Record<PricedModule, number>>> {
    const rows = await selectRows(this.pool, "SELECT module, monthly_price FROM module_prices");
    return Object.fromEntries(rows.map((row) => [asString(row.module), asNumber(row.monthly_price)]));
  }

  async saveModulePrice(module: PricedModule, priceCents: number | null, actorId: string): Promise<void> {
    if (priceCents === null) {
      await runStatement(this.pool, "DELETE FROM module_prices WHERE module = $1", [module]);
      return;
    }
    await runStatement(
      this.pool,
      `INSERT INTO module_prices (module, monthly_price, updated_by, updated_at) VALUES ($1, $2, $3, now())
       ON CONFLICT (module) DO UPDATE SET monthly_price = EXCLUDED.monthly_price, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [module, priceCents, actorId],
    );
  }

  async platformAdminIds(): Promise<string[]> {
    const rows = await selectRows(this.pool, "SELECT id FROM users WHERE role = 'PLATFORM_ADMIN' AND status = 'ACTIVE'");
    return rows.map((row) => asString(row.id));
  }
}
