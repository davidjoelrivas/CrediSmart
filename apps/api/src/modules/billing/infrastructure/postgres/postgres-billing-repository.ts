import type { InvoiceFilter, InvoicePaymentMethod, LenderPlan } from "@app/contracts";
import type { Pool } from "pg";
import { asNullableString, asNumber, asString, runStatement, selectRows, type Row } from "../../../../shared/infrastructure/postgres/sql";
import type { SubscriptionInvoice } from "../../domain/invoice";
import type { BillableLender, BillingRepository, InvoiceWithLender } from "../../application/ports";

const INVOICE_COLUMNS = `i.id, i.organization_id, o.name AS organization_name, i.period, i.plan, i.amount, i.status,
  to_char(i.issued_on, 'YYYY-MM-DD') AS issued_on, to_char(i.due_on, 'YYYY-MM-DD') AS due_on, to_char(i.paid_on, 'YYYY-MM-DD') AS paid_on,
  i.payment_method, i.payment_reference, i.void_reason`;

function invoiceOf(row: Row): InvoiceWithLender {
  return {
    id: asString(row.id),
    organizationId: asString(row.organization_id),
    organizationName: asString(row.organization_name),
    period: asString(row.period),
    plan: asString(row.plan) as LenderPlan,
    amountCents: asNumber(row.amount),
    status: asString(row.status) as SubscriptionInvoice["status"],
    issuedOn: asString(row.issued_on),
    dueOn: asString(row.due_on),
    paidOn: asNullableString(row.paid_on),
    paymentMethod: asNullableString(row.payment_method) as InvoicePaymentMethod | null,
    paymentReference: asNullableString(row.payment_reference),
    voidReason: asNullableString(row.void_reason),
  };
}

export class PostgresBillingRepository implements BillingRepository {
  constructor(private readonly pool: Pool) {}

  async prices(): Promise<Map<LenderPlan, number>> {
    const rows = await selectRows(this.pool, "SELECT plan, monthly_price FROM plan_prices");
    return new Map(rows.map((row) => [asString(row.plan) as LenderPlan, asNumber(row.monthly_price)]));
  }

  async setPrice(plan: LenderPlan, cents: number | null, updatedBy: string): Promise<void> {
    if (cents === null) {
      await runStatement(this.pool, "DELETE FROM plan_prices WHERE plan = $1", [plan]);
      return;
    }
    await runStatement(
      this.pool,
      `INSERT INTO plan_prices (plan, monthly_price, updated_by, updated_at) VALUES ($1, $2, $3, now())
       ON CONFLICT (plan) DO UPDATE SET monthly_price = EXCLUDED.monthly_price, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [plan, cents, updatedBy],
    );
  }

  async billableLenders(): Promise<BillableLender[]> {
    const rows = await selectRows(
      this.pool,
      `SELECT o.id, o.name, o.plan, coalesce(array_agg(u.id::text) FILTER (WHERE u.id IS NOT NULL), '{}') AS owners
       FROM organizations o
       LEFT JOIN users u ON u.organization_id = o.id AND u.role = 'OWNER' AND u.status = 'ACTIVE'
       WHERE o.kind = 'LENDER' AND o.verification_status = 'VERIFIED'
       GROUP BY o.id, o.name, o.plan
       ORDER BY o.name`,
    );
    return rows.map((row) => ({
      organizationId: asString(row.id),
      name: asString(row.name),
      plan: asNullableString(row.plan) as LenderPlan | null,
      ownerUserIds: (row.owners as string[]).map(String),
    }));
  }

  async saveIfAbsent(invoice: SubscriptionInvoice): Promise<boolean> {
    const inserted = await runStatement(
      this.pool,
      `INSERT INTO subscription_invoices (id, organization_id, period, plan, amount, status, issued_on, due_on)
       VALUES ($1, $2, $3, $4, $5, 'PENDING', $6, $7)
       ON CONFLICT (organization_id, period) DO NOTHING`,
      [invoice.id, invoice.organizationId, invoice.period, invoice.plan, invoice.amountCents, invoice.issuedOn, invoice.dueOn],
    );
    return inserted === 1;
  }

  async findInvoice(id: string): Promise<InvoiceWithLender | null> {
    const [row] = await selectRows(this.pool, `SELECT ${INVOICE_COLUMNS} FROM subscription_invoices i JOIN organizations o ON o.id = i.organization_id WHERE i.id = $1`, [id]);
    return row ? invoiceOf(row) : null;
  }

  async listInvoices(filter: { organizationId?: string; status?: InvoiceFilter }, today: string, limit: number, offset: number) {
    const params = [filter.organizationId ?? null, filter.status ?? null, today];
    const [count] = await selectRows(
      this.pool,
      `SELECT count(*)::int AS total FROM subscription_invoices i
       WHERE ($1::uuid IS NULL OR i.organization_id = $1)
         AND ($2::text IS NULL OR ($2 = 'OVERDUE' AND i.status = 'PENDING' AND i.due_on < $3::date) OR ($2 <> 'OVERDUE' AND i.status = $2))`,
      params,
    );
    const rows = await selectRows(
      this.pool,
      `SELECT ${INVOICE_COLUMNS} FROM subscription_invoices i JOIN organizations o ON o.id = i.organization_id
       WHERE ($1::uuid IS NULL OR i.organization_id = $1)
         AND ($2::text IS NULL OR ($2 = 'OVERDUE' AND i.status = 'PENDING' AND i.due_on < $3::date) OR ($2 <> 'OVERDUE' AND i.status = $2))
       ORDER BY i.period DESC, i.issued_on DESC, o.name
       LIMIT $4 OFFSET $5`,
      [...params, limit, offset],
    );
    return { invoices: rows.map(invoiceOf), total: asNumber(count?.total ?? 0) };
  }

  async markPaid(id: string, payment: { paidOn: string; method: InvoicePaymentMethod; reference: string | null; recordedBy: string }): Promise<boolean> {
    const changed = await runStatement(
      this.pool,
      `UPDATE subscription_invoices SET status = 'PAID', paid_on = $2, payment_method = $3, payment_reference = $4, recorded_by = $5
       WHERE id = $1 AND status = 'PENDING'`,
      [id, payment.paidOn, payment.method, payment.reference, payment.recordedBy],
    );
    return changed === 1;
  }

  async markVoid(id: string, reason: string, recordedBy: string): Promise<boolean> {
    const changed = await runStatement(this.pool, "UPDATE subscription_invoices SET status = 'VOID', void_reason = $2, recorded_by = $3 WHERE id = $1 AND status = 'PENDING'", [id, reason, recordedBy]);
    return changed === 1;
  }

  async summary(today: string) {
    const [row] = await selectRows(
      this.pool,
      `SELECT
         coalesce(sum(amount) FILTER (WHERE status = 'PENDING'), 0)::bigint AS pending,
         coalesce(sum(amount) FILTER (WHERE status = 'PENDING' AND due_on < $1::date), 0)::bigint AS overdue,
         count(*) FILTER (WHERE status = 'PENDING' AND due_on < $1::date)::int AS overdue_count,
         coalesce(sum(amount) FILTER (WHERE status = 'PAID' AND date_trunc('month', paid_on) = date_trunc('month', $1::date)), 0)::bigint AS paid_month
       FROM subscription_invoices`,
      [today],
    );
    return {
      pendingCents: asNumber(row?.pending ?? 0),
      overdueCents: asNumber(row?.overdue ?? 0),
      overdueCount: asNumber(row?.overdue_count ?? 0),
      paidThisMonthCents: asNumber(row?.paid_month ?? 0),
    };
  }
}
