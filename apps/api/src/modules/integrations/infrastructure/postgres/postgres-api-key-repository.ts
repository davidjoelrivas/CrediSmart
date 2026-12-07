import type { Pool } from "pg";
import { asNullableString, asString, runStatement, selectRows, type Row } from "../../../../shared/infrastructure/postgres/sql";
import type { ApiKeyRepository } from "../../application/ports";
import type { ApiKey } from "../../domain/api-key";

const KEY_COLUMNS = "id, organization_id, name, key_prefix, key_hash, created_by, created_at, last_used_at, revoked_at, revoked_by";

const dateOrNull = (value: unknown): Date | null => (value === null || value === undefined ? null : new Date(value as string | Date));

function keyOf(row: Row): ApiKey {
  return {
    id: asString(row.id),
    organizationId: asString(row.organization_id),
    name: asString(row.name),
    prefix: asString(row.key_prefix),
    hash: asString(row.key_hash),
    createdBy: asString(row.created_by),
    createdAt: new Date(row.created_at as string | Date),
    lastUsedAt: dateOrNull(row.last_used_at),
    revokedAt: dateOrNull(row.revoked_at),
    revokedBy: asNullableString(row.revoked_by),
  };
}

export class PostgresApiKeyRepository implements ApiKeyRepository {
  constructor(private readonly pool: Pool) {}

  async add(key: ApiKey): Promise<void> {
    await runStatement(this.pool, "INSERT INTO api_keys (id, organization_id, name, key_prefix, key_hash, created_by, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7)", [
      key.id,
      key.organizationId,
      key.name,
      key.prefix,
      key.hash,
      key.createdBy,
      key.createdAt,
    ]);
  }

  async list(organizationId: string): Promise<ApiKey[]> {
    return (await selectRows(this.pool, `SELECT ${KEY_COLUMNS} FROM api_keys WHERE organization_id = $1 ORDER BY created_at DESC, id DESC`, [organizationId])).map(keyOf);
  }

  async findById(organizationId: string, id: string): Promise<ApiKey | null> {
    const [row] = await selectRows(this.pool, `SELECT ${KEY_COLUMNS} FROM api_keys WHERE organization_id = $1 AND id = $2`, [organizationId, id]);
    return row ? keyOf(row) : null;
  }

  async findByHash(hash: string): Promise<ApiKey | null> {
    const [row] = await selectRows(this.pool, `SELECT ${KEY_COLUMNS} FROM api_keys WHERE key_hash = $1`, [hash]);
    return row ? keyOf(row) : null;
  }

  async countActive(organizationId: string): Promise<number> {
    const [row] = await selectRows(this.pool, "SELECT count(*)::int AS total FROM api_keys WHERE organization_id = $1 AND revoked_at IS NULL", [organizationId]);
    return Number(row?.total ?? 0);
  }

  async revoke(organizationId: string, id: string, revokedBy: string, at: Date): Promise<boolean> {
    return (await runStatement(this.pool, "UPDATE api_keys SET revoked_at = $3, revoked_by = $4 WHERE organization_id = $1 AND id = $2 AND revoked_at IS NULL", [organizationId, id, at, revokedBy])) === 1;
  }

  async touch(id: string, at: Date): Promise<void> {
    await runStatement(this.pool, "UPDATE api_keys SET last_used_at = $2 WHERE id = $1 AND (last_used_at IS NULL OR last_used_at < $2::timestamptz - interval '5 minutes')", [id, at]);
  }
}
