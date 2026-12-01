import { asNullableString, asString, runStatement, selectRows, type Executor, type Row } from "../../../../shared/infrastructure/postgres/sql";
import type { ReferenceRepository } from "../../application/ports";
import type { BorrowerReference } from "../../domain/reference";

function referenceOf(row: Row): BorrowerReference {
  return {
    id: asString(row.id),
    organizationId: asString(row.organization_id),
    borrowerId: asString(row.borrower_id),
    fullName: asString(row.full_name),
    phone: asString(row.phone),
    relationship: asNullableString(row.relationship),
  };
}

export class PostgresReferenceRepository implements ReferenceRepository {
  constructor(private readonly db: Executor) {}

  async save(reference: BorrowerReference): Promise<void> {
    await runStatement(
      this.db,
      `INSERT INTO borrower_references (id, organization_id, borrower_id, full_name, phone, relationship)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [reference.id, reference.organizationId, reference.borrowerId, reference.fullName, reference.phone, reference.relationship],
    );
  }

  async listByBorrower(organizationId: string, borrowerId: string): Promise<BorrowerReference[]> {
    const rows = await selectRows(
      this.db,
      `SELECT id, organization_id, borrower_id, full_name, phone, relationship FROM borrower_references
       WHERE organization_id = $1 AND borrower_id = $2 ORDER BY created_at, id`,
      [organizationId, borrowerId],
    );
    return rows.map(referenceOf);
  }

  async remove(organizationId: string, id: string): Promise<void> {
    await runStatement(this.db, "DELETE FROM borrower_references WHERE organization_id = $1 AND id = $2", [organizationId, id]);
  }
}
