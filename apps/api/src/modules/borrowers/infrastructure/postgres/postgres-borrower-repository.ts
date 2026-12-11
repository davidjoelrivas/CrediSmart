import type { FieldCipher } from "../../../../shared/infrastructure/crypto/field-cipher";
import {
  asNumber,
  asNullableString,
  asString,
  runStatement,
  selectRows,
  type Executor,
  type Row,
} from "../../../../shared/infrastructure/postgres/sql";
import type { BorrowerRepository, BorrowerSearch } from "../../application/ports";
import type { Borrower, BorrowerStatus } from "../../domain/borrower";

const COLUMNS = `id, organization_id, full_name, national_id_enc, phone, address, status,
  to_char(privacy_consent_at AT TIME ZONE 'America/Tegucigalpa', 'YYYY-MM-DD') AS privacy_consent_on,
  to_char(created_at AT TIME ZONE 'America/Tegucigalpa', 'YYYY-MM-DD') AS created_on, collector_id, employee_code`;

/** Escapa los comodines de LIKE para que lo que escribe el usuario se busque literalmente. */
function likePattern(text: string): string {
  return `%${text.replace(/[\\%_]/g, "\\$&")}%`;
}

/** Clientes en Postgres. El DNI se guarda cifrado (AES-256-GCM) y se busca por su huella HMAC. */
export class PostgresBorrowerRepository implements BorrowerRepository {
  constructor(
    private readonly db: Executor,
    private readonly cipher: FieldCipher,
  ) {}

  private borrowerOf(row: Row): Borrower {
    return {
      id: asString(row.id),
      organizationId: asString(row.organization_id),
      fullName: asString(row.full_name),
      nationalId: this.cipher.decrypt(row.national_id_enc as Buffer),
      phone: asNullableString(row.phone),
      address: asNullableString(row.address),
      status: asString(row.status) as BorrowerStatus,
      privacyConsentOn: asNullableString(row.privacy_consent_on),
      createdOn: asString(row.created_on),
      collectorId: asNullableString(row.collector_id),
      employeeCode: asNullableString(row.employee_code),
    };
  }

  async save(borrower: Borrower): Promise<void> {
    await runStatement(
      this.db,
      `INSERT INTO borrowers
         (id, organization_id, full_name, national_id_enc, national_id_hash, phone, address, status, privacy_consent_at, collector_id, employee_code)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::date, $10, $11)
       ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name, phone = EXCLUDED.phone,
         address = EXCLUDED.address, status = EXCLUDED.status, employee_code = EXCLUDED.employee_code`,
      // Al corregir un cliente NO se toca su cobrador: eso solo cambia con asignar o reasignar la cartera.
      [
        borrower.id,
        borrower.organizationId,
        borrower.fullName,
        this.cipher.encrypt(borrower.nationalId),
        this.cipher.searchHash(borrower.nationalId),
        borrower.phone,
        borrower.address,
        borrower.status,
        borrower.privacyConsentOn,
        borrower.collectorId,
        borrower.employeeCode,
      ],
    );
  }

  async employeeCodeTaken(organizationId: string, code: string, exceptId: string | null): Promise<boolean> {
    const [row] = await selectRows(
      this.db,
      "SELECT 1 AS taken FROM borrowers WHERE organization_id = $1 AND lower(employee_code) = lower($2) AND ($3::uuid IS NULL OR id <> $3) LIMIT 1",
      [organizationId, code, exceptId],
    );
    return Boolean(row);
  }

  async findById(organizationId: string, id: string): Promise<Borrower | null> {
    const [row] = await selectRows(
      this.db,
      `SELECT ${COLUMNS} FROM borrowers WHERE organization_id = $1 AND id = $2`,
      [organizationId, id],
    );
    return row ? this.borrowerOf(row) : null;
  }

  async findByNationalId(organizationId: string, nationalId: string): Promise<Borrower | null> {
    const [row] = await selectRows(
      this.db,
      `SELECT ${COLUMNS} FROM borrowers WHERE organization_id = $1 AND national_id_hash = $2`,
      [organizationId, this.cipher.searchHash(nationalId)],
    );
    return row ? this.borrowerOf(row) : null;
  }

  async statusOf(organizationId: string, id: string): Promise<BorrowerStatus | null> {
    const [row] = await selectRows(
      this.db,
      "SELECT status FROM borrowers WHERE organization_id = $1 AND id = $2",
      [organizationId, id],
    );
    return row ? (asString(row.status) as BorrowerStatus) : null;
  }

  async namesByIds(organizationId: string, ids: readonly string[]): Promise<Map<string, string>> {
    if (ids.length === 0) {
      return new Map();
    }
    const rows = await selectRows(
      this.db,
      "SELECT id, full_name FROM borrowers WHERE organization_id = $1 AND id = ANY($2::uuid[])",
      [organizationId, [...ids]],
    );
    return new Map(rows.map((row) => [asString(row.id), asString(row.full_name)]));
  }

  async collaboratorsByIds(organizationId: string, ids: readonly string[]): Promise<Map<string, { fullName: string; employeeCode: string | null }>> {
    if (ids.length === 0) {
      return new Map();
    }
    const rows = await selectRows(
      this.db,
      "SELECT id, full_name, employee_code FROM borrowers WHERE organization_id = $1 AND id = ANY($2::uuid[])",
      [organizationId, [...ids]],
    );
    return new Map(rows.map((row) => [asString(row.id), { fullName: asString(row.full_name), employeeCode: asNullableString(row.employee_code) }]));
  }

  /**
   * Los parámetros del filtro de la lista: el texto (en nombre o teléfono) y la cartera. `$3` dice si se filtra por cobrador y `$4` cuál
   * (null = los que no tienen cobrador). Las consultas son siempre las mismas, con parámetros: nada se arma con texto.
   */
  private filterParams(organizationId: string, text: string | undefined, collectorId: string | null | undefined): unknown[] {
    return [organizationId, text ? likePattern(text) : null, collectorId === undefined, collectorId ?? null];
  }

  async search(organizationId: string, search: BorrowerSearch): Promise<Borrower[]> {
    const rows = await selectRows(
      this.db,
      `SELECT ${COLUMNS} FROM borrowers
       WHERE organization_id = $1
         AND ($2::text IS NULL OR full_name ILIKE $2 OR phone ILIKE $2)
         AND ($3::boolean OR ($4::uuid IS NULL AND collector_id IS NULL) OR collector_id = $4::uuid)
       ORDER BY full_name LIMIT $5 OFFSET $6`,
      [...this.filterParams(organizationId, search.text, search.collectorId), search.limit, search.offset],
    );
    return rows.map((row) => this.borrowerOf(row));
  }

  async count(organizationId: string, text?: string, collectorId?: string | null): Promise<number> {
    const [row] = await selectRows(
      this.db,
      `SELECT count(*)::int AS total FROM borrowers
       WHERE organization_id = $1
         AND ($2::text IS NULL OR full_name ILIKE $2 OR phone ILIKE $2)
         AND ($3::boolean OR ($4::uuid IS NULL AND collector_id IS NULL) OR collector_id = $4::uuid)`,
      this.filterParams(organizationId, text, collectorId),
    );
    return asNumber(row?.total ?? 0);
  }

  async assignCollector(organizationId: string, borrowerIds: readonly string[], collectorId: string | null): Promise<number> {
    if (borrowerIds.length === 0) {
      return 0;
    }
    return runStatement(this.db, "UPDATE borrowers SET collector_id = $3 WHERE organization_id = $1 AND id = ANY($2::uuid[])", [organizationId, [...borrowerIds], collectorId]);
  }

  async collectorAssignments(organizationId: string): Promise<Map<string, string | null>> {
    const rows = await selectRows(this.db, "SELECT id, collector_id FROM borrowers WHERE organization_id = $1", [organizationId]);
    return new Map(rows.map((row) => [asString(row.id), asNullableString(row.collector_id)]));
  }
}
