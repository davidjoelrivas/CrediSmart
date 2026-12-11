import { moduleSubscription, type SubscriptionLine } from "@app/domain";
import {
  LENDER_PLANS,
  MODULE_INFO,
  formatUsd,
  planName,
  type BillingSummaryView,
  type InvoiceLineView,
  type GenerateInvoicesResult,
  type InvoiceFilter,
  type InvoicePaymentMethod,
  type LenderPlan,
  type MySubscriptionView,
  type PlanPricesView,
  type SubscriptionInvoiceView,
} from "@app/contracts";
import type { AuditLog } from "../../audit/application/ports";
import { ConflictError, NotFoundError, ValidationError } from "../../../shared/application/errors";
import type { PlanGate } from "../../../shared/application/plans";
import type { Clock, IdGenerator, InstantClock, RequestContext } from "../../../shared/application/ports";
import { addDays, DUE_DAYS, isOverdue, periodOf } from "../domain/invoice";
import type { BillingNotifier, BillingRepository, InvoiceWithLender } from "./ports";

/** «CORE» → «Núcleo del sistema»; un módulo, su nombre. */
const lineLabel = (key: string): string => (key === "CORE" ? "Núcleo del sistema" : ((MODULE_INFO as Record<string, { label: string }>)[key]?.label ?? key));
const lineViews = (lines: readonly SubscriptionLine[] | null): InvoiceLineView[] | null => (lines ? lines.map((line) => ({ key: line.key, label: lineLabel(line.key), cents: line.cents })) : null);

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
/** «2026-12» → «diciembre de 2026». */
export const periodName = (period: string): string => `${MONTHS[Number(period.slice(5, 7)) - 1]} de ${period.slice(0, 4)}`;

export function invoiceView(invoice: InvoiceWithLender, today: string): SubscriptionInvoiceView {
  return {
    id: invoice.id,
    organizationId: invoice.organizationId,
    organizationName: invoice.organizationName,
    period: invoice.period,
    plan: invoice.plan,
    planName: planName(invoice.plan),
    billingModel: invoice.billingModel,
    lines: lineViews(invoice.lines),
    amountCents: invoice.amountCents,
    status: invoice.status,
    overdue: isOverdue(invoice, today),
    issuedOn: invoice.issuedOn,
    dueOn: invoice.dueOn,
    paidOn: invoice.paidOn,
    paymentMethod: invoice.paymentMethod,
    paymentReference: invoice.paymentReference,
    voidReason: invoice.voidReason,
  };
}

/**
 * La facturación vista por el administrador de plataforma: precios de los planes, emitir las facturas del mes, registrar
 * pagos y anular. El cobro todavía no es automático (no hay pasarela de pago): el pago se registra cuando llega.
 * No suspende a nadie por sí sola: las vencidas se marcan y el administrador decide.
 */
export class BillingAdmin {
  constructor(
    private readonly deps: { repository: BillingRepository; notifier: BillingNotifier; clock: Clock; instants: InstantClock; ids: IdGenerator; audit: AuditLog },
  ) {}

  async prices(): Promise<PlanPricesView> {
    const prices = await this.deps.repository.prices();
    return Object.fromEntries(LENDER_PLANS.map((plan) => [plan, prices.get(plan) ?? null])) as PlanPricesView;
  }

  async setPrices(context: RequestContext, prices: PlanPricesView): Promise<PlanPricesView> {
    const before = await this.prices();
    for (const plan of LENDER_PLANS) {
      if (before[plan] !== prices[plan]) {
        await this.deps.repository.setPrice(plan, prices[plan], context.actorId);
      }
    }
    await this.deps.audit.record({
      organizationId: context.organizationId,
      actorId: context.actorId,
      action: "PLAN_PRICES_CHANGED",
      entity: "plan_prices",
      entityId: "plan_prices",
      on: this.deps.clock.today(),
      // La bitácora guarda valores simples: el precio nuevo de cada plan en centavos (null = por confirmar).
      details: Object.fromEntries(LENDER_PLANS.map((plan) => [plan, prices[plan]])),
    });
    return this.prices();
  }

  /** Emite las facturas de un mes a cada prestamista verificado con plan de precio mayor que cero. No duplica. */
  async generate(context: RequestContext, period: string): Promise<GenerateInvoicesResult> {
    const today = this.deps.clock.today();
    if (period > periodOf(today)) {
      throw new ValidationError("No se pueden emitir facturas de un mes que todavía no empieza");
    }
    const prices = await this.deps.repository.prices();
    const modulePrices = await this.deps.repository.modulePrices();
    const lenders = await this.deps.repository.billableLenders();
    const now = this.deps.instants.now();
    const result: GenerateInvoicesResult = { period, created: 0, alreadyBilled: 0, notBillable: 0, unpriced: 0 };
    for (const lender of lenders) {
      let amount = lender.plan ? (prices.get(lender.plan) ?? 0) : 0;
      let lines: SubscriptionLine[] | null = null;
      if (lender.billingModel === "MODULES" && lender.plan) {
        // El plan sigue poniendo los límites; aquí lo que se cobra es el núcleo más lo que tiene encendido.
        const subscription = moduleSubscription(modulePrices, lender.enabledModules);
        if (!subscription.ok) {
          result.notBillable++;
          result.unpriced++;
          continue;
        }
        amount = subscription.totalCents;
        lines = subscription.lines;
      }
      if (!lender.plan || amount <= 0) {
        result.notBillable++;
        continue;
      }
      const created = await this.deps.repository.saveIfAbsent({
        id: this.deps.ids.newId(),
        organizationId: lender.organizationId,
        period,
        plan: lender.plan,
        billingModel: lines ? "MODULES" : "PLAN",
        lines,
        amountCents: amount,
        status: "PENDING",
        issuedOn: today,
        dueOn: addDays(today, DUE_DAYS),
        paidOn: null,
        paymentMethod: null,
        paymentReference: null,
        voidReason: null,
      });
      if (!created) {
        result.alreadyBilled++;
        continue;
      }
      result.created++;
      await this.deps.notifier.notify(
        lender.ownerUserIds.map((userId) => ({
          userId,
          kind: "INVOICE_ISSUED",
          title: `Factura de ${periodName(period)}: ${formatUsd(amount)}`,
          body: lines ? `Núcleo y ${lines.length - 1} ${lines.length - 1 === 1 ? "módulo" : "módulos"}. Vence el ${addDays(today, DUE_DAYS)}.` : `Plan ${planName(lender.plan)}. Vence el ${addDays(today, DUE_DAYS)}.`,
          link: "/configuracion",
        })),
        now,
      );
    }
    await this.deps.audit.record({
      organizationId: context.organizationId,
      actorId: context.actorId,
      action: "SUBSCRIPTION_INVOICES_GENERATED",
      entity: "subscription_invoices",
      entityId: period,
      on: today,
      details: { ...result },
    });
    return result;
  }

  async list(filter: { status?: InvoiceFilter }, limit: number, offset: number): Promise<{ invoices: SubscriptionInvoiceView[]; total: number }> {
    const today = this.deps.clock.today();
    const { invoices, total } = await this.deps.repository.listInvoices(filter, today, limit, offset);
    return { invoices: invoices.map((invoice) => invoiceView(invoice, today)), total };
  }

  async summary(): Promise<BillingSummaryView> {
    return this.deps.repository.summary(this.deps.clock.today());
  }

  async pay(context: RequestContext, invoiceId: string, input: { paidOn: string; method: InvoicePaymentMethod; reference?: string }): Promise<SubscriptionInvoiceView> {
    const today = this.deps.clock.today();
    const invoice = await this.deps.repository.findInvoice(invoiceId);
    if (!invoice) {
      throw new NotFoundError("Factura", invoiceId);
    }
    if (input.paidOn > today) {
      throw new ValidationError("La fecha del pago no puede ser futura");
    }
    if (input.paidOn < invoice.issuedOn) {
      throw new ValidationError("La fecha del pago no puede ser anterior a la factura");
    }
    const changed = await this.deps.repository.markPaid(invoiceId, { paidOn: input.paidOn, method: input.method, reference: input.reference?.trim() || null, recordedBy: context.actorId });
    if (!changed) {
      throw new ConflictError("Esta factura ya no está pendiente");
    }
    await this.deps.audit.record({
      organizationId: context.organizationId,
      actorId: context.actorId,
      action: "SUBSCRIPTION_INVOICE_PAID",
      entity: "subscription_invoice",
      entityId: invoiceId,
      on: today,
      details: { organization: invoice.organizationName, period: invoice.period, amountCents: invoice.amountCents, method: input.method },
    });
    return invoiceView((await this.deps.repository.findInvoice(invoiceId))!, today);
  }

  async void(context: RequestContext, invoiceId: string, reason: string): Promise<SubscriptionInvoiceView> {
    const today = this.deps.clock.today();
    const invoice = await this.deps.repository.findInvoice(invoiceId);
    if (!invoice) {
      throw new NotFoundError("Factura", invoiceId);
    }
    if (!(await this.deps.repository.markVoid(invoiceId, reason.trim(), context.actorId))) {
      throw new ConflictError("Esta factura ya no está pendiente");
    }
    await this.deps.audit.record({
      organizationId: context.organizationId,
      actorId: context.actorId,
      action: "SUBSCRIPTION_INVOICE_VOIDED",
      entity: "subscription_invoice",
      entityId: invoiceId,
      on: today,
      details: { organization: invoice.organizationName, period: invoice.period, reason: reason.trim() },
    });
    return invoiceView((await this.deps.repository.findInvoice(invoiceId))!, today);
  }
}

/** Lo que el prestamista ve de su suscripción: su plan, el precio, cuánto debe y sus últimas facturas. */
export class MySubscription {
  constructor(private readonly deps: { repository: BillingRepository; plans: PlanGate; clock: Clock }) {}

  async execute(context: RequestContext): Promise<MySubscriptionView> {
    const today = this.deps.clock.today();
    const plan: LenderPlan | null = await this.deps.plans.planOf(context.organizationId);
    const prices = await this.deps.repository.prices();
    const billing = await this.deps.repository.billingOf(context.organizationId);
    const billingModel = billing?.billingModel ?? "PLAN";
    // Por módulos: lo que paga cada mes es el núcleo más lo que tiene encendido, con los precios de hoy. Por plan: el precio de su plan.
    const subscription = billingModel === "MODULES" && billing ? moduleSubscription(await this.deps.repository.modulePrices(), billing.enabledModules) : null;
    const { invoices } = await this.deps.repository.listInvoices({ organizationId: context.organizationId }, today, 12, 0);
    const pending = invoices.filter((invoice) => invoice.status === "PENDING");
    return {
      plan,
      planName: planName(plan),
      billingModel,
      monthlyPriceCents: billingModel === "MODULES" ? (subscription?.ok ? subscription.totalCents : null) : plan ? (prices.get(plan) ?? null) : null,
      monthlyLines: subscription?.ok ? lineViews(subscription.lines) : null,
      dueCents: pending.reduce((sum, invoice) => sum + invoice.amountCents, 0),
      overdueCount: pending.filter((invoice) => isOverdue(invoice, today)).length,
      invoices: invoices.map((invoice) => invoiceView(invoice, today)),
    };
  }
}
