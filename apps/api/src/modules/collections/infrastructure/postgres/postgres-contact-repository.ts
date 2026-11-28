import { Money } from "@app/domain";
import {
  asNullableString,
  asNumber,
  asString,
  runStatement,
  selectRows,
  type Executor,
  type Row,
} from "../../../../shared/infrastructure/postgres/sql";
import type { ContactRepository } from "../../application/ports";
import type { CollectionContact, ContactChannel, ContactOutcome } from "../../domain/contact";

const COLUMNS = `id, organization_id, loan_id, contacted_by, channel, outcome, note, promised_on, promised_amount,
  to_char(created_at AT TIME ZONE 'America/Tegucigalpa', 'YYYY-MM-DD') AS created_on`;

function contactOf(row: Row): CollectionContact {
  const promisedAmount = row.promised_amount === null ? null : Money.fromCents(asNumber(row.promised_amount));
  return {
    id: asString(row.id),
    organizationId: asString(row.organization_id),
    loanId: asString(row.loan_id),
    contactedBy: asString(row.contacted_by),
    channel: asString(row.channel) as ContactChannel,
    outcome: asString(row.outcome) as ContactOutcome,
    note: asNullableString(row.note),
    promisedOn: asNullableString(row.promised_on),
    promisedAmount,
    createdOn: asString(row.created_on),
  };
}

export class PostgresContactRepository implements ContactRepository {
  constructor(private readonly db: Executor) {}

  async save(contact: CollectionContact): Promise<void> {
    await runStatement(
      this.db,
      `INSERT INTO collection_contacts
         (id, organization_id, loan_id, contacted_by, channel, outcome, note, promised_on, promised_amount)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::date, $9)`,
      [
        contact.id,
        contact.organizationId,
        contact.loanId,
        contact.contactedBy,
        contact.channel,
        contact.outcome,
        contact.note,
        contact.promisedOn,
        contact.promisedAmount?.toCents() ?? null,
      ],
    );
  }

  async list(organizationId: string, filter: { loanId?: string; limit?: number }): Promise<CollectionContact[]> {
    const rows = await selectRows(
      this.db,
      `SELECT ${COLUMNS} FROM collection_contacts
       WHERE organization_id = $1 AND ($2::text IS NULL OR loan_id::text = $2)
       ORDER BY created_at DESC, id DESC LIMIT $3`,
      [organizationId, filter.loanId ?? null, filter.limit ?? 200],
    );
    return rows.map(contactOf);
  }
}
