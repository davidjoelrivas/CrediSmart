import {
  asNumber,
  asString,
  runStatement,
  selectRows,
  type Executor,
  type Row,
} from "../../../../shared/infrastructure/postgres/sql";
import type { AttachmentRepository } from "../../application/ports";
import type { Attachment, AttachmentKind, ContentType, OwnerType, StoredAttachment } from "../../domain/attachment";

const META_COLUMNS = `id, organization_id, owner_type, owner_id, kind, filename, content_type, size_bytes, uploaded_by,
  to_char(created_at AT TIME ZONE 'America/Tegucigalpa', 'YYYY-MM-DD') AS uploaded_on`;

function metaOf(row: Row): Attachment {
  return {
    id: asString(row.id),
    organizationId: asString(row.organization_id),
    ownerType: asString(row.owner_type) as OwnerType,
    ownerId: asString(row.owner_id),
    kind: asString(row.kind) as AttachmentKind,
    filename: asString(row.filename),
    contentType: asString(row.content_type) as ContentType,
    sizeBytes: asNumber(row.size_bytes),
    uploadedBy: asString(row.uploaded_by),
    uploadedOn: asString(row.uploaded_on),
  };
}

export class PostgresAttachmentRepository implements AttachmentRepository {
  constructor(private readonly db: Executor) {}

  async save(attachment: StoredAttachment): Promise<void> {
    await runStatement(
      this.db,
      `INSERT INTO attachments (id, organization_id, owner_type, owner_id, kind, filename, content_type, size_bytes, content, uploaded_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        attachment.id,
        attachment.organizationId,
        attachment.ownerType,
        attachment.ownerId,
        attachment.kind,
        attachment.filename,
        attachment.contentType,
        attachment.sizeBytes,
        attachment.content,
        attachment.uploadedBy,
      ],
    );
  }

  async findById(organizationId: string, id: string): Promise<Attachment | null> {
    const [row] = await selectRows(this.db, `SELECT ${META_COLUMNS} FROM attachments WHERE organization_id = $1 AND id = $2`, [organizationId, id]);
    return row ? metaOf(row) : null;
  }

  async findWithContent(organizationId: string, id: string): Promise<StoredAttachment | null> {
    const [row] = await selectRows(this.db, `SELECT ${META_COLUMNS}, content FROM attachments WHERE organization_id = $1 AND id = $2`, [organizationId, id]);
    return row ? { ...metaOf(row), content: row.content as Buffer } : null;
  }

  async listByOwner(organizationId: string, ownerType: OwnerType, ownerId: string): Promise<Attachment[]> {
    const rows = await selectRows(
      this.db,
      `SELECT ${META_COLUMNS} FROM attachments WHERE organization_id = $1 AND owner_type = $2 AND owner_id = $3 ORDER BY created_at, id`,
      [organizationId, ownerType, ownerId],
    );
    return rows.map(metaOf);
  }

  async listByOwners(organizationId: string, ownerType: OwnerType, ownerIds: readonly string[]): Promise<Attachment[]> {
    if (ownerIds.length === 0) {
      return [];
    }
    const rows = await selectRows(
      this.db,
      `SELECT ${META_COLUMNS} FROM attachments WHERE organization_id = $1 AND owner_type = $2 AND owner_id = ANY($3::uuid[]) ORDER BY created_at, id`,
      [organizationId, ownerType, [...ownerIds]],
    );
    return rows.map(metaOf);
  }

  async remove(organizationId: string, id: string): Promise<void> {
    await runStatement(this.db, "DELETE FROM attachments WHERE organization_id = $1 AND id = $2", [organizationId, id]);
  }
}
