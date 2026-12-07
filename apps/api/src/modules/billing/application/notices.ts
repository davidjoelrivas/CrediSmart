import { formatCents, type NoticeMethod, type NoticeStatus, type PaymentNoticeView } from "@app/contracts";
import type { AuditLog } from "../../audit/application/ports";
import { decode } from "../../documents/application/attachments";
import { ConflictError, NotFoundError, ValidationError } from "../../../shared/application/errors";
import type { Clock, IdGenerator, InstantClock, RequestContext } from "../../../shared/application/ports";
import type { PaymentNoticeDetail } from "../domain/notice";
import { periodName, type BillingAdmin } from "./billing-use-cases";
import type { BillingNotifier, BillingRepository, PaymentNoticeRepository } from "./ports";

export function noticeView(notice: PaymentNoticeDetail): PaymentNoticeView {
  return {
    id: notice.id,
    invoiceId: notice.invoiceId,
    organizationId: notice.organizationId,
    organizationName: notice.organizationName,
    period: notice.period,
    amountCents: notice.amountCents,
    method: notice.method,
    reference: notice.reference,
    paidOn: notice.paidOn,
    note: notice.note,
    status: notice.status,
    decidedOn: notice.decidedOn,
    decisionNote: notice.decisionNote,
    createdOn: notice.createdOn,
    hasVoucher: notice.hasVoucher,
  };
}

/**
 * Pagar la suscripción por transferencia: el prestamista paga a una cuenta de CrediSmart y avisa aquí (referencia, fecha y, si quiere,
 * el comprobante). El administrador lo compara con su banco y lo confirma (la factura queda pagada) o lo rechaza con un motivo.
 * Es el puente hasta que exista el cobro con tarjeta. Nada se paga solo: un aviso no es un pago hasta que una persona lo confirma.
 */
export class SubscriptionNotices {
  constructor(
    private readonly deps: {
      notices: PaymentNoticeRepository;
      billing: BillingRepository;
      billingAdmin: BillingAdmin;
      notifier: BillingNotifier;
      clock: Clock;
      instants: InstantClock;
      ids: IdGenerator;
      audit: AuditLog;
    },
  ) {}

  async report(
    context: RequestContext,
    input: { invoiceId: string; paidOn: string; method: NoticeMethod; reference: string; note?: string; voucher?: { filename: string; dataBase64: string } },
  ): Promise<PaymentNoticeView> {
    const today = this.deps.clock.today();
    const invoice = await this.deps.billing.findInvoice(input.invoiceId);
    // Una factura de otro prestamista «no existe» para quien intenta avisar su pago.
    if (!invoice || invoice.organizationId !== context.organizationId) {
      throw new NotFoundError("Factura", input.invoiceId);
    }
    if (invoice.status !== "PENDING") {
      throw new ConflictError("Esa factura ya no está pendiente de pago");
    }
    if (input.paidOn > today) {
      throw new ValidationError("La fecha del pago no puede ser futura");
    }
    if (input.paidOn < invoice.issuedOn) {
      throw new ValidationError("La fecha del pago no puede ser anterior a la factura");
    }
    const voucher = input.voucher ? decode(input.voucher) : null;
    const id = this.deps.ids.newId();
    const saved = await this.deps.notices.save(
      {
        id,
        organizationId: invoice.organizationId,
        invoiceId: invoice.id,
        reportedBy: context.actorId,
        amountCents: invoice.amountCents,
        method: input.method,
        reference: input.reference.trim(),
        paidOn: input.paidOn,
        note: input.note?.trim() || null,
        status: "PENDING",
        decidedBy: null,
        decidedOn: null,
        decisionNote: null,
        createdOn: today,
      },
      voucher ? { filename: voucher.filename, contentType: voucher.contentType, content: voucher.content } : null,
    );
    if (!saved) {
      throw new ConflictError("Ya avisaste este pago. Espera a que CrediSmart lo revise");
    }
    await this.deps.audit.record({
      organizationId: context.organizationId,
      actorId: context.actorId,
      action: "SUBSCRIPTION_PAYMENT_REPORTED",
      entity: "subscription_invoice",
      entityId: invoice.id,
      on: today,
      details: { period: invoice.period, amountCents: invoice.amountCents, method: input.method, withVoucher: voucher !== null },
    });
    await this.deps.notifier.notify(
      (await this.deps.notices.adminUserIds()).map((userId) => ({
        userId,
        kind: "SUBSCRIPTION_PAYMENT_REPORTED",
        title: `${invoice.organizationName} avisó el pago de ${periodName(invoice.period)}`,
        body: `${formatCents(invoice.amountCents)} por ${input.method === "DEPOSIT" ? "depósito" : "transferencia"}. Revísalo en Facturación.`,
        link: "/plataforma",
      })),
      this.deps.instants.now(),
    );
    return noticeView((await this.deps.notices.find(id))!);
  }

  /** Los avisos de un prestamista (los suyos). */
  async mine(context: RequestContext): Promise<PaymentNoticeView[]> {
    const { notices } = await this.deps.notices.list({ organizationId: context.organizationId }, 50, 0);
    return notices.map(noticeView);
  }

  async forPlatform(filter: { status?: NoticeStatus }, limit: number, offset: number): Promise<{ notices: PaymentNoticeView[]; total: number }> {
    const { notices, total } = await this.deps.notices.list(filter, limit, offset);
    return { notices: notices.map(noticeView), total };
  }

  /** Confirma el aviso: la factura queda pagada con la referencia del prestamista, y el dueño recibe el aviso. */
  async confirm(context: RequestContext, noticeId: string): Promise<PaymentNoticeView> {
    const notice = await this.requirePending(noticeId);
    // Primero se paga la factura (de forma condicional: si ya no estaba pendiente, esto falla y el aviso no cambia).
    await this.deps.billingAdmin.pay(context, notice.invoiceId, { paidOn: notice.paidOn, method: "TRANSFER", reference: notice.reference });
    const today = this.deps.clock.today();
    await this.deps.notices.decide(noticeId, { status: "CONFIRMED", decidedBy: context.actorId, decidedOn: today, note: null });
    await this.notifyOwners(notice, "Tu pago fue confirmado", `Recibimos tu pago de ${periodName(notice.period)} (${formatCents(notice.amountCents)}). Gracias.`);
    await this.audit(context, notice, "SUBSCRIPTION_PAYMENT_CONFIRMED", {});
    return noticeView((await this.deps.notices.find(noticeId))!);
  }

  async reject(context: RequestContext, noticeId: string, note: string): Promise<PaymentNoticeView> {
    const notice = await this.requirePending(noticeId);
    const reason = note.trim();
    if (!(await this.deps.notices.decide(noticeId, { status: "REJECTED", decidedBy: context.actorId, decidedOn: this.deps.clock.today(), note: reason }))) {
      throw new ConflictError("Este aviso ya fue revisado");
    }
    await this.notifyOwners(notice, "No pudimos confirmar tu pago", `Del pago de ${periodName(notice.period)}: ${reason}. Revisa los datos y avísalo de nuevo.`);
    await this.audit(context, notice, "SUBSCRIPTION_PAYMENT_REJECTED", { reason });
    return noticeView((await this.deps.notices.find(noticeId))!);
  }

  async voucher(noticeId: string) {
    const voucher = await this.deps.notices.voucher(noticeId);
    if (!voucher) {
      throw new NotFoundError("Comprobante", noticeId);
    }
    return voucher;
  }

  private async requirePending(noticeId: string): Promise<PaymentNoticeDetail> {
    const notice = await this.deps.notices.find(noticeId);
    if (!notice) {
      throw new NotFoundError("Aviso de pago", noticeId);
    }
    if (notice.status !== "PENDING") {
      throw new ConflictError("Este aviso ya fue revisado");
    }
    return notice;
  }

  private async notifyOwners(notice: PaymentNoticeDetail, title: string, body: string): Promise<void> {
    await this.deps.notifier.notify(
      (await this.deps.notices.ownerUserIds(notice.organizationId)).map((userId) => ({ userId, kind: "SUBSCRIPTION_PAYMENT_DECIDED", title, body, link: "/configuracion" })),
      this.deps.instants.now(),
    );
  }

  private audit(context: RequestContext, notice: PaymentNoticeDetail, action: string, extra: Record<string, string>): Promise<void> {
    return this.deps.audit.record({
      organizationId: context.organizationId,
      actorId: context.actorId,
      action,
      entity: "subscription_invoice",
      entityId: notice.invoiceId,
      on: this.deps.clock.today(),
      details: { organization: notice.organizationName, period: notice.period, amountCents: notice.amountCents, ...extra },
    });
  }
}
