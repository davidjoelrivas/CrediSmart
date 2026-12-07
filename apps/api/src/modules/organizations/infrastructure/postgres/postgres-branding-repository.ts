import type { Pool } from "pg";
import { asNullableString, asString, runStatement, selectRows } from "../../../../shared/infrastructure/postgres/sql";
import type { BrandingRepository, OrganizationLogo } from "../../application/ports";

export class PostgresBrandingRepository implements BrandingRepository {
  constructor(private readonly pool: Pool) {}

  async get(organizationId: string): Promise<{ name: string; color: string | null; logo: OrganizationLogo | null } | null> {
    const [row] = await selectRows(this.pool, "SELECT name, brand_color, logo, logo_content_type FROM organizations WHERE id = $1", [organizationId]);
    if (!row) {
      return null;
    }
    return {
      name: asString(row.name),
      color: asNullableString(row.brand_color),
      logo: row.logo ? { contentType: asString(row.logo_content_type) as OrganizationLogo["contentType"], content: row.logo as Buffer } : null,
    };
  }

  async saveColor(organizationId: string, color: string | null): Promise<void> {
    await runStatement(this.pool, "UPDATE organizations SET brand_color = $2 WHERE id = $1", [organizationId, color]);
  }

  async saveLogo(organizationId: string, logo: OrganizationLogo | null): Promise<void> {
    await runStatement(this.pool, "UPDATE organizations SET logo = $2, logo_content_type = $3 WHERE id = $1", [organizationId, logo?.content ?? null, logo?.contentType ?? null]);
  }
}
