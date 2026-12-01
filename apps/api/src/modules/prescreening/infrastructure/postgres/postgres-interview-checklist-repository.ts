import { asString, runStatement, selectRows, type Executor } from "../../../../shared/infrastructure/postgres/sql";
import type { InterviewChecklistRepository } from "../../application/ports";

export class PostgresInterviewChecklistRepository implements InterviewChecklistRepository {
  constructor(private readonly db: Executor) {}

  async find(organizationId: string, submissionId: string): Promise<{ checked: string[]; updatedOn: string } | null> {
    const [row] = await selectRows(
      this.db,
      `SELECT checked, to_char(updated_at AT TIME ZONE 'America/Tegucigalpa', 'YYYY-MM-DD') AS updated_on
       FROM interview_checklists WHERE organization_id = $1 AND submission_id = $2`,
      [organizationId, submissionId],
    );
    return row ? { checked: (row.checked as unknown[]).map(asString), updatedOn: asString(row.updated_on) } : null;
  }

  async save(organizationId: string, submissionId: string, checked: string[], updatedBy: string): Promise<void> {
    await runStatement(
      this.db,
      `INSERT INTO interview_checklists (submission_id, organization_id, checked, updated_by)
       VALUES ($1, $2, $3::jsonb, $4)
       ON CONFLICT (submission_id) DO UPDATE SET checked = EXCLUDED.checked, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [submissionId, organizationId, JSON.stringify(checked), updatedBy],
    );
  }
}
