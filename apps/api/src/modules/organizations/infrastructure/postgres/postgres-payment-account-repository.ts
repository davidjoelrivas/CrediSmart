import {
  asString,
  runStatement,
  selectRows,
  type Executor,
  type Row,
} from "../../../../shared/infrastructure/postgres/sql";
import type { PaymentAccountRepository } from "../../application/ports";
import type { PaymentAccount, PaymentAccountType } from "../../domain/payment-account";

const COLUMNS = "id, organization_id, bank_name, holder_name, account_number, account_type, active";

function accountOf(row: Row): PaymentAccount {
  return {
    id: asString(row.id),
    organizationId: asString(row.organization_id),
    bankName: asString(row.bank_name),
    holderName: asString(row.holder_name),
    accountNumber: asString(row.account_number),
    accountType: asString(row.account_type) as PaymentAccountType,
    active: row.active === true,
  };
}

export class PostgresPaymentAccountRepository implements PaymentAccountRepository {
  constructor(private readonly db: Executor) {}

  async save(account: PaymentAccount): Promise<void> {
    await runStatement(
      this.db,
      `INSERT INTO payment_accounts (id, organization_id, bank_name, holder_name, account_number, account_type, active)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [account.id, account.organizationId, account.bankName, account.holderName, account.accountNumber, account.accountType, account.active],
    );
  }

  async findById(organizationId: string, id: string): Promise<PaymentAccount | null> {
    const [row] = await selectRows(this.db, `SELECT ${COLUMNS} FROM payment_accounts WHERE organization_id = $1 AND id = $2`, [organizationId, id]);
    return row ? accountOf(row) : null;
  }

  async list(organizationId: string, options: { activeOnly: boolean }): Promise<PaymentAccount[]> {
    const rows = await selectRows(
      this.db,
      `SELECT ${COLUMNS} FROM payment_accounts
       WHERE organization_id = $1 AND ($2::boolean = false OR active)
       ORDER BY created_at, id`,
      [organizationId, options.activeOnly],
    );
    return rows.map(accountOf);
  }

  async deactivate(organizationId: string, id: string): Promise<void> {
    await runStatement(this.db, "UPDATE payment_accounts SET active = false WHERE organization_id = $1 AND id = $2", [organizationId, id]);
  }
}
