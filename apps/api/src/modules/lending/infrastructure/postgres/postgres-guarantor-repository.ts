import type { FieldCipher } from "../../../../shared/infrastructure/crypto/field-cipher";
import { asNullableString, asString, runStatement, selectRows, type Executor, type Row } from "../../../../shared/infrastructure/postgres/sql";
import type { GuarantorRepository } from "../../application/ports";
import type { Guarantor } from "../../domain/guarantor";

/** Fiadores en Postgres. El DNI se guarda cifrado, igual que el de los clientes. */
export class PostgresGuarantorRepository implements GuarantorRepository {
  constructor(
    private readonly db: Executor,
    private readonly cipher: FieldCipher,
  ) {}

  private guarantorOf(row: Row): Guarantor {
    return {
      id: asString(row.id),
      organizationId: asString(row.organization_id),
      loanId: asString(row.loan_id),
      fullName: asString(row.full_name),
      nationalId: this.cipher.decrypt(row.national_id_enc as Buffer),
      phone: asString(row.phone),
      address: asNullableString(row.address),
      relationship: asNullableString(row.relationship),
    };
  }

  async save(guarantor: Guarantor): Promise<void> {
    await runStatement(
      this.db,
      `INSERT INTO loan_guarantors (id, organization_id, loan_id, full_name, national_id_enc, phone, address, relationship)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (organization_id, loan_id) DO UPDATE SET full_name = EXCLUDED.full_name,
         national_id_enc = EXCLUDED.national_id_enc, phone = EXCLUDED.phone, address = EXCLUDED.address,
         relationship = EXCLUDED.relationship`,
      [
        guarantor.id,
        guarantor.organizationId,
        guarantor.loanId,
        guarantor.fullName,
        this.cipher.encrypt(guarantor.nationalId),
        guarantor.phone,
        guarantor.address,
        guarantor.relationship,
      ],
    );
  }

  async findByLoan(organizationId: string, loanId: string): Promise<Guarantor | null> {
    const [row] = await selectRows(
      this.db,
      `SELECT id, organization_id, loan_id, full_name, national_id_enc, phone, address, relationship
       FROM loan_guarantors WHERE organization_id = $1 AND loan_id = $2`,
      [organizationId, loanId],
    );
    return row ? this.guarantorOf(row) : null;
  }

  async remove(organizationId: string, loanId: string): Promise<void> {
    await runStatement(this.db, "DELETE FROM loan_guarantors WHERE organization_id = $1 AND loan_id = $2", [organizationId, loanId]);
  }
}
