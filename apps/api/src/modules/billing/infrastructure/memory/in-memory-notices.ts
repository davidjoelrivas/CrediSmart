import type { NoticeStatus } from "@app/contracts";
import { PLATFORM_ORGANIZATION_ID } from "../../../../shared/application/platform";
import type { PaymentNoticeRepository } from "../../application/ports";
import type { NoticeVoucher, PaymentNotice, PaymentNoticeDetail } from "../../domain/notice";

/** Lo que este repositorio necesita saber de las facturas y de las personas, sin atarse a otros módulos. */
interface InvoiceLookup {
  findInvoice(id: string): Promise<{ organizationName: string; period: string } | null>;
}
interface UserDirectory {
  listByOrganization(organizationId: string): Promise<Array<{ id: string; role: string; status: string }>>;
}

/** Avisos de pago en memoria, para pruebas. Se comporta igual que la versión de PostgreSQL. */
export class InMemoryNoticeRepository implements PaymentNoticeRepository {
  private readonly notices: PaymentNotice[] = [];
  private readonly vouchers = new Map<string, NoticeVoucher>();

  constructor(
    private readonly billing: InvoiceLookup,
    private readonly users: UserDirectory,
  ) {}

  async save(notice: PaymentNotice, voucher: NoticeVoucher | null): Promise<boolean> {
    if (this.notices.some((existing) => existing.invoiceId === notice.invoiceId && existing.status === "PENDING")) {
      return false;
    }
    this.notices.push({ ...notice });
    if (voucher) this.vouchers.set(notice.id, voucher);
    return true;
  }

  private async detail(notice: PaymentNotice): Promise<PaymentNoticeDetail> {
    const invoice = (await this.billing.findInvoice(notice.invoiceId))!;
    return { ...notice, organizationName: invoice.organizationName, period: invoice.period, hasVoucher: this.vouchers.has(notice.id) };
  }

  async find(id: string): Promise<PaymentNoticeDetail | null> {
    const notice = this.notices.find((item) => item.id === id);
    return notice ? this.detail(notice) : null;
  }

  async list(filter: { organizationId?: string; status?: NoticeStatus }, limit: number, offset: number): Promise<{ notices: PaymentNoticeDetail[]; total: number }> {
    const matching = this.notices.filter((item) => (!filter.organizationId || item.organizationId === filter.organizationId) && (!filter.status || item.status === filter.status)).reverse();
    return { notices: await Promise.all(matching.slice(offset, offset + limit).map((item) => this.detail(item))), total: matching.length };
  }

  async decide(id: string, decision: { status: Exclude<NoticeStatus, "PENDING">; decidedBy: string; decidedOn: string; note: string | null }): Promise<boolean> {
    const notice = this.notices.find((item) => item.id === id);
    if (!notice || notice.status !== "PENDING") return false;
    Object.assign(notice, { status: decision.status, decidedBy: decision.decidedBy, decidedOn: decision.decidedOn, decisionNote: decision.note });
    return true;
  }

  async voucher(id: string): Promise<NoticeVoucher | null> {
    return this.vouchers.get(id) ?? null;
  }

  async adminUserIds(): Promise<string[]> {
    return (await this.users.listByOrganization(PLATFORM_ORGANIZATION_ID)).filter((user) => user.role === "PLATFORM_ADMIN" && user.status === "ACTIVE").map((user) => user.id);
  }

  async ownerUserIds(organizationId: string): Promise<string[]> {
    return (await this.users.listByOrganization(organizationId)).filter((user) => user.role === "OWNER" && user.status === "ACTIVE").map((user) => user.id);
  }
}
