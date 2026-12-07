import type { CertificateStatsView } from "@app/contracts";
import type { Pool } from "pg";
import { asString, runStatement, selectRows, type Row } from "../../../../shared/infrastructure/postgres/sql";
import type { CertificateRepository } from "../../application/ports";
import type { PaymentCertificate } from "../../domain/certificate";

const COLUMNS = `c.id, c.organization_id, c.borrower_id, c.issued_by, c.code, c.borrower_label, c.stats,
  to_char(c.issued_on, 'YYYY-MM-DD') AS issued_on, to_char(c.expires_on, 'YYYY-MM-DD') AS expires_on, c.revoked_at`;

function certificateOf(row: Row): PaymentCertificate {
  return {
    id: asString(row.id),
    organizationId: asString(row.organization_id),
    borrowerId: asString(row.borrower_id),
    issuedBy: asString(row.issued_by),
    code: asString(row.code),
    borrowerLabel: asString(row.borrower_label),
    stats: row.stats as CertificateStatsView,
    issuedOn: asString(row.issued_on),
    expiresOn: asString(row.expires_on),
    revokedAt: row.revoked_at ? new Date(row.revoked_at as string | Date) : null,
  };
}

export class PostgresCertificateRepository implements CertificateRepository {
  constructor(private readonly pool: Pool) {}

  async save(certificate: PaymentCertificate): Promise<void> {
    await runStatement(
      this.pool,
      `INSERT INTO payment_certificates (id, organization_id, borrower_id, issued_by, code, borrower_label, stats, issued_on, expires_on)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::date, $9::date)`,
      [certificate.id, certificate.organizationId, certificate.borrowerId, certificate.issuedBy, certificate.code, certificate.borrowerLabel, JSON.stringify(certificate.stats), certificate.issuedOn, certificate.expiresOn],
    );
  }

  async findById(id: string): Promise<PaymentCertificate | null> {
    const [row] = await selectRows(this.pool, `SELECT ${COLUMNS} FROM payment_certificates c WHERE c.id = $1`, [id]);
    return row ? certificateOf(row) : null;
  }

  async findByCode(code: string): Promise<PaymentCertificate | null> {
    const [row] = await selectRows(this.pool, `SELECT ${COLUMNS} FROM payment_certificates c WHERE c.code = $1`, [code]);
    return row ? certificateOf(row) : null;
  }

  async listByBorrower(organizationId: string, borrowerId: string): Promise<PaymentCertificate[]> {
    const rows = await selectRows(this.pool, `SELECT ${COLUMNS} FROM payment_certificates c WHERE c.organization_id = $1 AND c.borrower_id = $2 ORDER BY c.issued_on DESC, c.created_at DESC`, [organizationId, borrowerId]);
    return rows.map(certificateOf);
  }

  async revoke(id: string, revokedBy: string, at: Date): Promise<boolean> {
    return (await runStatement(this.pool, "UPDATE payment_certificates SET revoked_at = $3, revoked_by = $2 WHERE id = $1 AND revoked_at IS NULL", [id, revokedBy, at.toISOString()])) === 1;
  }

  async attach(requestId: string, certificateId: string, at: Date): Promise<void> {
    await runStatement(
      this.pool,
      `INSERT INTO credit_request_certificates (request_id, certificate_id, attached_at) VALUES ($1, $2, $3)
       ON CONFLICT (request_id) DO UPDATE SET certificate_id = EXCLUDED.certificate_id, attached_at = EXCLUDED.attached_at`,
      [requestId, certificateId, at.toISOString()],
    );
  }

  async detach(requestId: string): Promise<void> {
    await runStatement(this.pool, "DELETE FROM credit_request_certificates WHERE request_id = $1", [requestId]);
  }

  async forRequests(requestIds: readonly string[]): Promise<Map<string, PaymentCertificate>> {
    if (requestIds.length === 0) {
      return new Map();
    }
    const rows = await selectRows(
      this.pool,
      `SELECT l.request_id, ${COLUMNS} FROM credit_request_certificates l JOIN payment_certificates c ON c.id = l.certificate_id WHERE l.request_id = ANY($1::uuid[])`,
      [[...requestIds]],
    );
    return new Map(rows.map((row) => [asString(row.request_id), certificateOf(row)]));
  }
}
