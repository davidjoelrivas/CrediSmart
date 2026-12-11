import { MODULE_KEYS, type BillingModel, type InvoiceFilter, type InvoicePaymentMethod, type LenderPlan, type ModuleKey } from "@app/contracts";
import type { UserRecord } from "../../../identity/domain/user";
import { isOverdue, periodOf, type SubscriptionInvoice } from "../../domain/invoice";
import type { BillableLender, BillingRepository, InvoiceWithLender } from "../../application/ports";

interface MemoryLenders {
  organizations: Map<string, { id: string; kind: "LENDER" | "PLATFORM"; verificationStatus: "PENDING" | "VERIFIED" | "SUSPENDED"; name: string; plan?: LenderPlan | null }>;
}

/** Facturación en memoria, para probar la API sin base de datos. Lee los prestamistas de la plataforma en memoria. */
export class InMemoryBillingRepository implements BillingRepository {
  readonly invoices = new Map<string, SubscriptionInvoice>();
  private readonly planPrices = new Map<LenderPlan, number>();
  /** Lo que sabe el perfil del negocio (módulos apagados, modelo de cobro y precios de los módulos). Lo conecta `memory-services`. */
  modules: { disabledModulesOf(organizationId: string): ModuleKey[]; billingModelOf(organizationId: string): BillingModel; prices(): Record<string, number> } | null = null;

  constructor(
    private readonly platform: MemoryLenders,
    private readonly users: { records: Map<string, UserRecord> },
  ) {}

  async prices(): Promise<Map<LenderPlan, number>> {
    return new Map(this.planPrices);
  }

  async setPrice(plan: LenderPlan, cents: number | null): Promise<void> {
    if (cents === null) this.planPrices.delete(plan);
    else this.planPrices.set(plan, cents);
  }

  async modulePrices(): Promise<Record<string, number>> {
    return this.modules ? { ...this.modules.prices() } : {};
  }

  async billingOf(organizationId: string): Promise<{ billingModel: BillingModel; enabledModules: ModuleKey[] } | null> {
    const organization = this.platform.organizations.get(organizationId);
    if (!organization || organization.kind !== "LENDER") return null;
    return { billingModel: this.modules?.billingModelOf(organizationId) ?? "PLAN", enabledModules: this.enabledOf(organizationId) };
  }

  private enabledOf(organizationId: string): ModuleKey[] {
    const disabled = this.modules?.disabledModulesOf(organizationId) ?? [];
    return MODULE_KEYS.filter((key) => !disabled.includes(key));
  }

  async billableLenders(): Promise<BillableLender[]> {
    return [...this.platform.organizations.values()]
      .filter((organization) => organization.kind === "LENDER" && organization.verificationStatus === "VERIFIED")
      .map((organization) => ({
        organizationId: organization.id,
        name: organization.name,
        plan: organization.plan ?? null,
        billingModel: this.modules?.billingModelOf(organization.id) ?? "PLAN",
        enabledModules: this.enabledOf(organization.id),
        ownerUserIds: [...this.users.records.values()].filter((user) => user.organizationId === organization.id && user.role === "OWNER" && user.status === "ACTIVE").map((user) => user.id),
      }));
  }

  async saveIfAbsent(invoice: SubscriptionInvoice): Promise<boolean> {
    const exists = [...this.invoices.values()].some((item) => item.organizationId === invoice.organizationId && item.period === invoice.period);
    if (exists) return false;
    this.invoices.set(invoice.id, invoice);
    return true;
  }

  private withLender(invoice: SubscriptionInvoice): InvoiceWithLender {
    return { ...invoice, organizationName: this.platform.organizations.get(invoice.organizationId)?.name ?? "" };
  }

  async findInvoice(id: string): Promise<InvoiceWithLender | null> {
    const invoice = this.invoices.get(id);
    return invoice ? this.withLender(invoice) : null;
  }

  async listInvoices(filter: { organizationId?: string; status?: InvoiceFilter }, today: string, limit: number, offset: number) {
    const matching = [...this.invoices.values()]
      .filter((invoice) => !filter.organizationId || invoice.organizationId === filter.organizationId)
      .filter((invoice) =>
        !filter.status ? true : filter.status === "OVERDUE" ? isOverdue(invoice, today) : invoice.status === filter.status,
      )
      .sort((first, second) => second.period.localeCompare(first.period) || second.issuedOn.localeCompare(first.issuedOn));
    return { invoices: matching.slice(offset, offset + limit).map((invoice) => this.withLender(invoice)), total: matching.length };
  }

  async markPaid(id: string, payment: { paidOn: string; method: InvoicePaymentMethod; reference: string | null }): Promise<boolean> {
    const invoice = this.invoices.get(id);
    if (!invoice || invoice.status !== "PENDING") return false;
    this.invoices.set(id, { ...invoice, status: "PAID", paidOn: payment.paidOn, paymentMethod: payment.method, paymentReference: payment.reference });
    return true;
  }

  async markVoid(id: string, reason: string): Promise<boolean> {
    const invoice = this.invoices.get(id);
    if (!invoice || invoice.status !== "PENDING") return false;
    this.invoices.set(id, { ...invoice, status: "VOID", voidReason: reason });
    return true;
  }

  async summary(today: string) {
    const all = [...this.invoices.values()];
    const pending = all.filter((invoice) => invoice.status === "PENDING");
    const overdue = pending.filter((invoice) => isOverdue(invoice, today));
    const sum = (items: SubscriptionInvoice[]) => items.reduce((total, invoice) => total + invoice.amountCents, 0);
    return {
      pendingCents: sum(pending),
      overdueCents: sum(overdue),
      overdueCount: overdue.length,
      paidThisMonthCents: sum(all.filter((invoice) => invoice.status === "PAID" && periodOf(invoice.paidOn!) === periodOf(today))),
    };
  }
}
