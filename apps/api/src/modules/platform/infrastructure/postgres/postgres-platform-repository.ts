import { defaultDisabledModules, moduleStates, type BusinessType, type LenderPlan, type PlatformOrganizationView } from "@app/contracts";
import type { Pool } from "pg";
import { asNullableString, asNumber, asString, runStatement, selectRows, type Row } from "../../../../shared/infrastructure/postgres/sql";
import { DuplicateUserError } from "../../../identity/application/ports";
import type { LenderApplication, LenderApplicationStatus } from "../../domain/lender-application";
import type { OrganizationStatusInfo, PlatformAccount, PlatformRepository } from "../../application/ports";

const UNIQUE_VIOLATION = "23505";

const APPLICATION_COLUMNS = `id, business_name, owner_name, email, phone, rtn, permit_number, department, municipality,
  portfolio_size, business_type, notes, status, to_char(created_at AT TIME ZONE 'America/Tegucigalpa', 'YYYY-MM-DD') AS created_on,
  accepted_terms_at, reviewed_by, to_char(reviewed_on, 'YYYY-MM-DD') AS reviewed_on, review_note, organization_id`;

function applicationOf(row: Row): LenderApplication {
  return {
    id: asString(row.id),
    businessName: asString(row.business_name),
    ownerName: asString(row.owner_name),
    email: asString(row.email),
    phone: asString(row.phone),
    rtn: asNullableString(row.rtn),
    permitNumber: asNullableString(row.permit_number),
    department: asString(row.department),
    municipality: asNullableString(row.municipality),
    portfolioSize: asNullableString(row.portfolio_size),
    businessType: asString(row.business_type) as BusinessType,
    notes: asNullableString(row.notes),
    status: asString(row.status) as LenderApplicationStatus,
    createdOn: asString(row.created_on),
    acceptedTermsAt: new Date(row.accepted_terms_at as string | Date),
    reviewedBy: asNullableString(row.reviewed_by),
    reviewedOn: asNullableString(row.reviewed_on),
    reviewNote: asNullableString(row.review_note),
    organizationId: asNullableString(row.organization_id),
  };
}

export class PostgresPlatformRepository implements PlatformRepository {
  constructor(private readonly pool: Pool) {}

  async saveApplication(application: LenderApplication): Promise<void> {
    await runStatement(
      this.pool,
      `INSERT INTO lender_applications (id, business_name, owner_name, email, phone, rtn, permit_number, department,
         municipality, portfolio_size, notes, status, accepted_terms_at, business_type)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'REQUESTED', $12, $13)`,
      [
        application.id,
        application.businessName,
        application.ownerName,
        application.email,
        application.phone,
        application.rtn,
        application.permitNumber,
        application.department,
        application.municipality,
        application.portfolioSize,
        application.notes,
        application.acceptedTermsAt,
        application.businessType,
      ],
    );
  }

  async findApplication(id: string): Promise<LenderApplication | null> {
    const [row] = await selectRows(this.pool, `SELECT ${APPLICATION_COLUMNS} FROM lender_applications WHERE id = $1`, [id]);
    return row ? applicationOf(row) : null;
  }

  async listApplications(status?: LenderApplicationStatus): Promise<LenderApplication[]> {
    const rows = status
      ? await selectRows(this.pool, `SELECT ${APPLICATION_COLUMNS} FROM lender_applications WHERE status = $1 ORDER BY created_at DESC`, [status])
      : await selectRows(this.pool, `SELECT ${APPLICATION_COLUMNS} FROM lender_applications ORDER BY created_at DESC`);
    return rows.map(applicationOf);
  }

  async hasOpenApplicationForEmail(email: string): Promise<boolean> {
    const rows = await selectRows(
      this.pool,
      "SELECT 1 FROM lender_applications WHERE lower(email) = $1 AND status IN ('REQUESTED', 'IN_REVIEW') LIMIT 1",
      [email.toLowerCase()],
    );
    return rows.length > 0;
  }

  async slugExists(slug: string): Promise<boolean> {
    return (await selectRows(this.pool, "SELECT 1 FROM organizations WHERE slug = $1 LIMIT 1", [slug])).length > 0;
  }

  async idBySlug(slug: string): Promise<string | null> {
    const [row] = await selectRows(this.pool, "SELECT id FROM organizations WHERE slug = $1", [slug]);
    return row ? asString(row.id) : null;
  }

  async verifyApplication(input: Parameters<PlatformRepository["verifyApplication"]>[0]): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const { organization, owner } = input;
      await runStatement(
        client,
        `INSERT INTO organizations (id, name, slug, rtn, permit_number, phone, department, municipality, kind, verification_status, plan, business_type, disabled_modules)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'LENDER', 'VERIFIED', 'PRUEBA', $9, $10)`,
        [
          organization.id,
          organization.name,
          organization.slug,
          organization.rtn,
          organization.permitNumber,
          organization.phone,
          organization.department,
          organization.municipality,
          organization.businessType,
          defaultDisabledModules(organization.businessType),
        ],
      );
      try {
        await runStatement(
          client,
          `INSERT INTO users (id, organization_id, role, full_name, email, phone, password_hash, borrower_id, status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [owner.id, owner.organizationId, owner.role, owner.fullName, owner.email, owner.phone, owner.passwordHash, owner.borrowerId, owner.status],
        );
      } catch (error) {
        if ((error as { code?: string }).code === UNIQUE_VIOLATION) {
          throw new DuplicateUserError("Ya existe una cuenta con ese correo");
        }
        throw error;
      }
      const updated = await runStatement(
        client,
        `UPDATE lender_applications
         SET status = 'VERIFIED', reviewed_by = $2, reviewed_on = $3, organization_id = $4
         WHERE id = $1 AND status IN ('REQUESTED', 'IN_REVIEW')`,
        [input.applicationId, input.reviewerId, input.today, organization.id],
      );
      if (updated !== 1) {
        throw new Error("La solicitud ya fue decidida");
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async rejectApplication(input: { applicationId: string; reviewerId: string; today: string; note: string }): Promise<void> {
    await runStatement(
      this.pool,
      `UPDATE lender_applications SET status = 'REJECTED', reviewed_by = $2, reviewed_on = $3, review_note = $4
       WHERE id = $1 AND status IN ('REQUESTED', 'IN_REVIEW')`,
      [input.applicationId, input.reviewerId, input.today, input.note],
    );
  }

  async listOrganizations(): Promise<PlatformOrganizationView[]> {
    const rows = await selectRows(
      this.pool,
      `SELECT o.id, o.name, o.slug, o.verification_status, o.department, o.municipality, o.plan, o.business_type, o.disabled_modules, o.billing_model,
              to_char(o.created_at AT TIME ZONE 'America/Tegucigalpa', 'YYYY-MM-DD') AS created_on,
              (SELECT count(*) FROM users u WHERE u.organization_id = o.id AND u.role IN ('OWNER', 'COLLECTOR', 'ACCOUNTANT'))::int AS staff_users,
              (SELECT count(*) FROM borrowers b WHERE b.organization_id = o.id)::int AS borrowers,
              (SELECT count(*) FROM loans l WHERE l.organization_id = o.id AND l.status IN ('PENDING_SIGNATURE', 'ACTIVE'))::int AS active_loans
       FROM organizations o
       WHERE o.kind = 'LENDER'
       ORDER BY o.created_at DESC`,
    );
    return rows.map((row) => ({
      id: asString(row.id),
      name: asString(row.name),
      slug: asNullableString(row.slug),
      verificationStatus: asString(row.verification_status) as PlatformOrganizationView["verificationStatus"],
      department: asNullableString(row.department),
      municipality: asNullableString(row.municipality),
      createdOn: asString(row.created_on),
      staffUsers: asNumber(row.staff_users),
      borrowers: asNumber(row.borrowers),
      activeLoans: asNumber(row.active_loans),
      plan: asNullableString(row.plan) as LenderPlan | null,
      businessType: asString(row.business_type) as BusinessType,
      modules: moduleStates((row.disabled_modules as string[] | null) ?? []),
      billingModel: asString(row.billing_model) as PlatformOrganizationView["billingModel"],
    }));
  }

  async planOf(organizationId: string): Promise<LenderPlan | null> {
    const [row] = await selectRows(this.pool, "SELECT plan FROM organizations WHERE id = $1", [organizationId]);
    return row ? (asNullableString(row.plan) as LenderPlan | null) : null;
  }

  async setPlan(organizationId: string, plan: LenderPlan | null): Promise<void> {
    await runStatement(this.pool, "UPDATE organizations SET plan = $2 WHERE id = $1 AND kind = 'LENDER'", [organizationId, plan]);
  }

  async findOrganization(id: string): Promise<OrganizationStatusInfo | null> {
    const [row] = await selectRows(this.pool, "SELECT id, kind, verification_status FROM organizations WHERE id = $1", [id]);
    return row
      ? {
          id: asString(row.id),
          kind: asString(row.kind) as OrganizationStatusInfo["kind"],
          verificationStatus: asString(row.verification_status) as OrganizationStatusInfo["verificationStatus"],
        }
      : null;
  }

  async setVerificationStatus(id: string, status: OrganizationStatusInfo["verificationStatus"]): Promise<void> {
    await runStatement(this.pool, "UPDATE organizations SET verification_status = $2 WHERE id = $1", [id, status]);
  }

  async isOrganizationActive(id: string): Promise<boolean> {
    const [row] = await selectRows(this.pool, "SELECT verification_status FROM organizations WHERE id = $1", [id]);
    return row !== undefined && asString(row.verification_status) !== "SUSPENDED";
  }

  async searchAccounts(term: string, limit: number): Promise<PlatformAccount[]> {
    // Los comodines de LIKE que escriba la persona se tratan como texto normal.
    const pattern = `%${term.trim().replace(/[\\%_]/g, (character) => `\\${character}`)}%`;
    const digits = term.replace(/\D/g, "");
    const phonePattern = digits.length >= 2 ? `%${digits}%` : null;
    const rows = await selectRows(
      this.pool,
      `SELECT u.id, u.organization_id, o.name AS organization_name, u.role, u.full_name, u.email, u.phone, u.status
         FROM users u JOIN organizations o ON o.id = u.organization_id
        WHERE u.role IN ('APPLICANT', 'OWNER')
          AND (u.full_name ILIKE $1 ESCAPE '\\' OR u.email ILIKE $1 ESCAPE '\\' OR o.name ILIKE $1 ESCAPE '\\' OR ($2::text IS NOT NULL AND u.phone LIKE $2))
        ORDER BY u.full_name, u.id
        LIMIT $3`,
      [pattern, phonePattern, limit],
    );
    return rows.map((row) => ({
      id: asString(row.id),
      organizationId: asString(row.organization_id),
      organizationName: asString(row.organization_name),
      role: asString(row.role) as PlatformAccount["role"],
      fullName: asString(row.full_name),
      email: asNullableString(row.email),
      phone: asNullableString(row.phone),
      status: asString(row.status) as PlatformAccount["status"],
    }));
  }
}
