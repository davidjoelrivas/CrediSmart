import type { LoanDefaultsView, RiskLimitsView } from "@app/contracts";
import { asNullableString, asNumber, asString, runStatement, selectRows, type Executor } from "../../../../shared/infrastructure/postgres/sql";
import type { OrganizationRepository, OrganizationSummary } from "../../application/ports";
import type { OrganizationSettings } from "../../domain/settings";

export class PostgresOrganizationRepository implements OrganizationRepository {
  constructor(private readonly db: Executor) {}

  async findById(id: string): Promise<OrganizationSummary | null> {
    const [row] = await selectRows(this.db, "SELECT id, name, rtn, permit_number, address, phone FROM organizations WHERE id = $1", [id]);
    return row
      ? {
          id: asString(row.id),
          name: asString(row.name),
          rtn: asNullableString(row.rtn),
          permitNumber: asNullableString(row.permit_number),
          address: asNullableString(row.address),
          phone: asNullableString(row.phone),
        }
      : null;
  }

  async listIds(): Promise<string[]> {
    const rows = await selectRows(this.db, "SELECT id FROM organizations WHERE kind = 'LENDER' ORDER BY created_at");
    return rows.map((row) => asString(row.id));
  }

  async getSettings(id: string): Promise<OrganizationSettings | null> {
    const [row] = await selectRows(this.db, "SELECT name, rtn, permit_number, address, phone, legal_apr_cap_bp, loan_defaults, risk_limits FROM organizations WHERE id = $1", [id]);
    if (!row) {
      return null;
    }
    return {
      name: asString(row.name),
      rtn: asNullableString(row.rtn),
      permitNumber: asNullableString(row.permit_number),
      address: asNullableString(row.address),
      phone: asNullableString(row.phone),
      aprCapBp: row.legal_apr_cap_bp === null ? null : asNumber(row.legal_apr_cap_bp),
      loanDefaults: (row.loan_defaults as LoanDefaultsView | null) ?? null,
      riskLimits: (row.risk_limits as RiskLimitsView | null) ?? null,
    };
  }

  async saveSettings(id: string, settings: OrganizationSettings): Promise<void> {
    await runStatement(
      this.db,
      `UPDATE organizations SET name = $2, rtn = $3, permit_number = $4, address = $5, phone = $6, legal_apr_cap_bp = $7, loan_defaults = $8::jsonb, risk_limits = $9::jsonb
       WHERE id = $1`,
      [
        id,
        settings.name,
        settings.rtn,
        settings.permitNumber,
        settings.address,
        settings.phone,
        settings.aprCapBp,
        settings.loanDefaults === null ? null : JSON.stringify(settings.loanDefaults),
        settings.riskLimits === null ? null : JSON.stringify(settings.riskLimits),
      ],
    );
  }
}
