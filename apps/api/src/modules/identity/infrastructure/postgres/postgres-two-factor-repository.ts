import type { Pool, PoolClient } from "pg";
import type { FieldCipher } from "../../../../shared/infrastructure/crypto/field-cipher";
import { asNumber, asString, runStatement, selectRows } from "../../../../shared/infrastructure/postgres/sql";
import type { LoginChallenge, TwoFactorRecord, TwoFactorRepository } from "../../application/ports";

type BackupCodeRow = { id: string; codeHash: string };

/** La verificación en dos pasos en PostgreSQL. El secreto de la app se guarda cifrado con la llave de campos (AES-256-GCM). */
export class PostgresTwoFactorRepository implements TwoFactorRepository {
  constructor(
    private readonly pool: Pool,
    private readonly cipher: FieldCipher,
  ) {}

  private async inTransaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  private async insertBackupCodes(client: PoolClient, userId: string, codes: BackupCodeRow[], now: Date): Promise<void> {
    for (const code of codes) {
      await client.query("INSERT INTO two_factor_backup_codes (id, user_id, code_hash, created_at) VALUES ($1, $2, $3, $4)", [code.id, userId, code.codeHash, now.toISOString()]);
    }
  }

  async find(userId: string): Promise<TwoFactorRecord | null> {
    const [row] = await selectRows(this.pool, "SELECT secret_encrypted, confirmed_at, last_step FROM two_factor_secrets WHERE user_id = $1", [userId]);
    if (!row) {
      return null;
    }
    return {
      userId,
      secret: this.cipher.decrypt(row.secret_encrypted as Buffer),
      confirmed: row.confirmed_at !== null,
      lastStep: row.last_step === null ? null : asNumber(row.last_step),
    };
  }

  async isEnabled(userId: string): Promise<boolean> {
    const rows = await selectRows(this.pool, "SELECT 1 FROM two_factor_secrets WHERE user_id = $1 AND confirmed_at IS NOT NULL", [userId]);
    return rows.length > 0;
  }

  async enabledAmong(userIds: string[]): Promise<Set<string>> {
    if (userIds.length === 0) {
      return new Set();
    }
    const rows = await selectRows(this.pool, "SELECT user_id FROM two_factor_secrets WHERE user_id = ANY($1::uuid[]) AND confirmed_at IS NOT NULL", [userIds]);
    return new Set(rows.map((row) => asString(row.user_id)));
  }

  async saveUnconfirmed(userId: string, secret: string, now: Date): Promise<void> {
    // Un secreto ya confirmado no se toca: para cambiarlo hay que quitar la verificación primero.
    await runStatement(
      this.pool,
      `INSERT INTO two_factor_secrets (user_id, secret_encrypted, created_at) VALUES ($1, $2, $3)
       ON CONFLICT (user_id) DO UPDATE SET secret_encrypted = EXCLUDED.secret_encrypted, created_at = EXCLUDED.created_at, last_step = NULL
       WHERE two_factor_secrets.confirmed_at IS NULL`,
      [userId, this.cipher.encrypt(secret), now.toISOString()],
    );
  }

  async activate(userId: string, backupCodes: BackupCodeRow[], now: Date): Promise<void> {
    await this.inTransaction(async (client) => {
      const confirmed = await client.query("UPDATE two_factor_secrets SET confirmed_at = $2 WHERE user_id = $1 AND confirmed_at IS NULL", [userId, now.toISOString()]);
      if (confirmed.rowCount !== 1) {
        throw new Error("No hay una configuración pendiente de confirmar");
      }
      await client.query("DELETE FROM two_factor_backup_codes WHERE user_id = $1", [userId]);
      await this.insertBackupCodes(client, userId, backupCodes, now);
    });
  }

  async acceptStep(userId: string, step: number): Promise<boolean> {
    // En una sola sentencia: dos solicitudes con el mismo código a la vez no pueden pasar las dos.
    return (await runStatement(this.pool, "UPDATE two_factor_secrets SET last_step = $2 WHERE user_id = $1 AND (last_step IS NULL OR last_step < $2)", [userId, step])) === 1;
  }

  async useBackupCode(userId: string, codeHash: string, now: Date): Promise<boolean> {
    return (await runStatement(this.pool, "UPDATE two_factor_backup_codes SET used_at = $3 WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL", [userId, codeHash, now.toISOString()])) === 1;
  }

  async backupCodesLeft(userId: string): Promise<number> {
    const [row] = await selectRows(this.pool, "SELECT count(*) AS total FROM two_factor_backup_codes WHERE user_id = $1 AND used_at IS NULL", [userId]);
    return asNumber(row?.total ?? 0);
  }

  async replaceBackupCodes(userId: string, backupCodes: BackupCodeRow[], now: Date): Promise<void> {
    await this.inTransaction(async (client) => {
      await client.query("DELETE FROM two_factor_backup_codes WHERE user_id = $1", [userId]);
      await this.insertBackupCodes(client, userId, backupCodes, now);
    });
  }

  async remove(userId: string): Promise<boolean> {
    return this.inTransaction(async (client) => {
      await client.query("DELETE FROM two_factor_backup_codes WHERE user_id = $1", [userId]);
      await client.query("DELETE FROM login_challenges WHERE user_id = $1", [userId]);
      const removed = await client.query("DELETE FROM two_factor_secrets WHERE user_id = $1 RETURNING confirmed_at", [userId]);
      return removed.rows[0]?.confirmed_at != null;
    });
  }

  async saveChallenge(challenge: { id: string; userId: string; tokenHash: string; expiresAt: Date }, now: Date): Promise<void> {
    await this.inTransaction(async (client) => {
      // Los retos vencidos o ya usados de esta persona se limpian al crear uno nuevo: la tabla no crece sin fin.
      await client.query("DELETE FROM login_challenges WHERE user_id = $1 AND (used_at IS NOT NULL OR expires_at <= $2)", [challenge.userId, now.toISOString()]);
      await client.query("INSERT INTO login_challenges (id, user_id, token_hash, expires_at, created_at) VALUES ($1, $2, $3, $4, $5)", [
        challenge.id,
        challenge.userId,
        challenge.tokenHash,
        challenge.expiresAt.toISOString(),
        now.toISOString(),
      ]);
    });
  }

  async findChallenge(tokenHash: string, now: Date): Promise<LoginChallenge | null> {
    const [row] = await selectRows(this.pool, "SELECT id, user_id, attempts FROM login_challenges WHERE token_hash = $1 AND used_at IS NULL AND expires_at > $2", [tokenHash, now.toISOString()]);
    return row ? { id: asString(row.id), userId: asString(row.user_id), attempts: asNumber(row.attempts) } : null;
  }

  async registerChallengeFailure(challengeId: string): Promise<number> {
    const [row] = await selectRows(this.pool, "UPDATE login_challenges SET attempts = attempts + 1 WHERE id = $1 RETURNING attempts", [challengeId]);
    return row ? asNumber(row.attempts) : 0;
  }

  async consumeChallenge(challengeId: string, now: Date): Promise<boolean> {
    return (await runStatement(this.pool, "UPDATE login_challenges SET used_at = $2 WHERE id = $1 AND used_at IS NULL AND expires_at > $2", [challengeId, now.toISOString()])) === 1;
  }
}
