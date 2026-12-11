import type { Pool, PoolClient } from "pg";
import { asNullableString, asNumber, asString, runStatement, selectRows } from "../../../../shared/infrastructure/postgres/sql";
import { DuplicateUserError, type AccountEmailRepository, type EmailSettings, type MailRecipient, type PendingEmailCode } from "../../application/ports";

/** Código de Postgres para "ya existe" (violación de una restricción UNIQUE). */
const UNIQUE_VIOLATION = "23505";

/** Columna fija: el nombre con que se presenta un negocio (alias «o»): el comercial si tiene la marca propia encendida; nada para la plataforma. */
const BUSINESS_NAME_COLUMNS = `CASE WHEN o.kind = 'LENDER' THEN
    CASE WHEN 'BRANDING' = ANY(o.disabled_modules) THEN o.name ELSE COALESCE(o.display_name, o.name) END
  END AS business_name`;

export class PostgresAccountEmailRepository implements AccountEmailRepository {
  constructor(private readonly pool: Pool) {}

  private async inTransaction(work: (client: PoolClient) => Promise<void>): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await work(client);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async saveResetToken(token: { id: string; userId: string; tokenHash: string; expiresAt: Date }, now: Date): Promise<void> {
    await this.inTransaction(async (client) => {
      // Un enlace nuevo deja sin efecto los anteriores: solo sirve el último que llegó.
      await client.query("UPDATE password_reset_tokens SET used_at = $2 WHERE user_id = $1 AND used_at IS NULL", [token.userId, now.toISOString()]);
      await client.query("INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, created_at) VALUES ($1, $2, $3, $4, $5)", [
        token.id,
        token.userId,
        token.tokenHash,
        token.expiresAt.toISOString(),
        now.toISOString(),
      ]);
    });
  }

  async activeResetToken(tokenHash: string, now: Date): Promise<string | null> {
    const [row] = await selectRows(this.pool, "SELECT user_id FROM password_reset_tokens WHERE token_hash = $1 AND used_at IS NULL AND expires_at > $2", [tokenHash, now.toISOString()]);
    return row ? asString(row.user_id) : null;
  }

  async consumeResetToken(tokenHash: string, now: Date): Promise<string | null> {
    // En una sola sentencia: dos usos simultáneos del mismo enlace no pueden pasar los dos.
    const [row] = await selectRows(
      this.pool,
      "UPDATE password_reset_tokens SET used_at = $2 WHERE token_hash = $1 AND used_at IS NULL AND expires_at > $2 RETURNING user_id",
      [tokenHash, now.toISOString()],
    );
    return row ? asString(row.user_id) : null;
  }

  async saveEmailCode(code: { id: string; userId: string; email: string; codeHash: string; expiresAt: Date }, now: Date): Promise<void> {
    await this.inTransaction(async (client) => {
      await client.query("DELETE FROM email_verification_codes WHERE user_id = $1 AND used_at IS NULL", [code.userId]);
      await client.query("INSERT INTO email_verification_codes (id, user_id, email, code_hash, expires_at, created_at) VALUES ($1, $2, $3, $4, $5, $6)", [
        code.id,
        code.userId,
        code.email,
        code.codeHash,
        code.expiresAt.toISOString(),
        now.toISOString(),
      ]);
    });
  }

  async pendingEmailCode(userId: string): Promise<PendingEmailCode | null> {
    const [row] = await selectRows(this.pool, "SELECT id, email, code_hash, attempts, expires_at FROM email_verification_codes WHERE user_id = $1 AND used_at IS NULL", [userId]);
    return row
      ? { id: asString(row.id), email: asString(row.email), codeHash: asString(row.code_hash), attempts: asNumber(row.attempts), expiresAt: new Date(row.expires_at as string | Date) }
      : null;
  }

  async registerFailedCodeAttempt(codeId: string): Promise<void> {
    await runStatement(this.pool, "UPDATE email_verification_codes SET attempts = attempts + 1 WHERE id = $1", [codeId]);
  }

  async confirmEmail(codeId: string, userId: string, email: string, now: Date): Promise<void> {
    try {
      await this.inTransaction(async (client) => {
        await client.query("UPDATE email_verification_codes SET used_at = $2 WHERE id = $1", [codeId, now.toISOString()]);
        await client.query("UPDATE users SET email = $2, email_verified_at = $3 WHERE id = $1", [userId, email, now.toISOString()]);
      });
    } catch (error) {
      if ((error as { code?: string }).code === UNIQUE_VIOLATION) {
        throw new DuplicateUserError("Ya existe una cuenta con ese correo");
      }
      throw error;
    }
  }

  async settingsOf(userId: string): Promise<EmailSettings | null> {
    const [row] = await selectRows(this.pool, "SELECT email, email_verified_at, email_notifications FROM users WHERE id = $1", [userId]);
    if (!row) {
      return null;
    }
    const email = row.email === null ? null : asString(row.email);
    return { email, verified: email !== null && row.email_verified_at !== null, notifications: row.email_notifications === true };
  }

  async markEmailVerified(userId: string, now: Date): Promise<void> {
    await runStatement(this.pool, "UPDATE users SET email_verified_at = $2 WHERE id = $1 AND email IS NOT NULL AND email_verified_at IS NULL", [userId, now.toISOString()]);
  }

  async setNotifications(userId: string, enabled: boolean): Promise<void> {
    await runStatement(this.pool, "UPDATE users SET email_notifications = $2 WHERE id = $1", [userId, enabled]);
  }

  async mailRecipients(userIds: string[]): Promise<MailRecipient[]> {
    if (userIds.length === 0) {
      return [];
    }
    const rows = await selectRows(
      this.pool,
      `SELECT u.id, u.email, u.full_name, u.role, ${BUSINESS_NAME_COLUMNS}
         FROM users u JOIN organizations o ON o.id = u.organization_id
        WHERE u.id = ANY($1::uuid[]) AND u.status = 'ACTIVE' AND u.email IS NOT NULL AND u.email_verified_at IS NOT NULL AND u.email_notifications`,
      [userIds],
    );
    return rows.map((row) => ({
      userId: asString(row.id),
      email: asString(row.email),
      fullName: asString(row.full_name),
      role: asString(row.role) as MailRecipient["role"],
      businessName: asNullableString(row.business_name),
    }));
  }

  async businessNameOf(organizationId: string): Promise<string | null> {
    const [row] = await selectRows(this.pool, `SELECT ${BUSINESS_NAME_COLUMNS} FROM organizations o WHERE o.id = $1`, [organizationId]);
    return row ? asNullableString(row.business_name) : null;
  }
}
