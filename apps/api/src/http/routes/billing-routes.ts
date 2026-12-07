import { addPaymentAccountRequest, generateInvoicesRequest, INVOICE_FILTERS, NOTICE_STATUSES, payInvoiceRequest, rejectNoticeRequest, reportPaymentNoticeRequest, setPlanPricesRequest, voidInvoiceRequest } from "@app/contracts";
import type { FastifyInstance } from "fastify";
import { PLATFORM_ORGANIZATION_ID } from "../../shared/application/platform";
import { z } from "zod";
import { pageOf } from "../paging";
import { authorize, contextOf } from "../security";
import type { Services } from "../services";

const idParams = z.object({ id: z.uuid() });

/** Facturación de la suscripción: la administra la plataforma; el prestamista ve la suya; los precios son públicos. */
export function registerBillingRoutes(app: FastifyInstance, services: Services): void {
  // Público: la página de planes muestra el precio de cada plan (o «por confirmar»).
  app.get("/api/v1/public/plan-prices", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } }, async () => ({ prices: await services.billingAdmin.prices() }));

  // El dueño del prestamista ve su suscripción.
  app.get("/api/v1/billing", { preHandler: authorize(services, "settings:manage") }, async (request) => ({ subscription: await services.mySubscription.execute(contextOf(request)) }));

  // Pagar por transferencia: el prestamista ve a qué cuentas de CrediSmart pagar, avisa su pago (con el comprobante, si quiere) y ve cómo va.
  app.get("/api/v1/billing/payment-accounts", { preHandler: authorize(services, "settings:manage") }, async (request) => ({
    accounts: await services.paymentAccountQueries.list({ organizationId: PLATFORM_ORGANIZATION_ID, actorId: contextOf(request).actorId }, { activeOnly: true }),
  }));

  app.get("/api/v1/billing/notices", { preHandler: authorize(services, "settings:manage") }, async (request) => ({ notices: await services.subscriptionNotices.mine(contextOf(request)) }));

  app.post(
    "/api/v1/billing/invoices/:id/notice",
    { bodyLimit: 3_300_000, config: { rateLimit: { max: 20, timeWindow: "1 minute" } }, preHandler: authorize(services, "settings:manage") },
    async (request, reply) => {
      const { id } = idParams.parse(request.params);
      const body = reportPaymentNoticeRequest.parse(request.body);
      void reply.status(201);
      return { notice: await services.subscriptionNotices.report(contextOf(request), { invoiceId: id, ...body }) };
    },
  );

  const platform = { preHandler: authorize(services, "platform:manage") };

  // Las cuentas de CrediSmart donde se paga la suscripción: se administran como las de cualquier negocio.
  app.get("/api/v1/platform/payment-accounts", platform, async (request) => ({ accounts: await services.paymentAccountQueries.list(contextOf(request), { activeOnly: false }) }));

  app.post("/api/v1/platform/payment-accounts", platform, async (request, reply) => {
    const body = addPaymentAccountRequest.parse(request.body);
    void reply.status(201);
    return { account: await services.paymentAccounts.add(contextOf(request), body) };
  });

  app.delete("/api/v1/platform/payment-accounts/:id", platform, async (request, reply) => {
    const { id } = idParams.parse(request.params);
    await services.paymentAccounts.deactivate(contextOf(request), id);
    return reply.status(204).send();
  });

  // Los avisos de pago de los prestamistas: se comparan con el banco y se confirman o se rechazan.
  app.get("/api/v1/platform/billing/notices", platform, async (request) => {
    const { status } = z.object({ status: z.enum(NOTICE_STATUSES).optional() }).parse(request.query);
    const page = pageOf(request.query);
    const { notices, total } = await services.subscriptionNotices.forPlatform({ status }, page.limit, page.offset);
    return { notices, page: { total, limit: page.limit, offset: page.offset } };
  });

  app.post("/api/v1/platform/billing/notices/:id/confirm", platform, async (request) => {
    const { id } = idParams.parse(request.params);
    return { notice: await services.subscriptionNotices.confirm(contextOf(request), id) };
  });

  app.post("/api/v1/platform/billing/notices/:id/reject", platform, async (request) => {
    const { id } = idParams.parse(request.params);
    const { note } = rejectNoticeRequest.parse(request.body);
    return { notice: await services.subscriptionNotices.reject(contextOf(request), id, note) };
  });

  app.get("/api/v1/platform/billing/notices/:id/voucher", platform, async (request, reply) => {
    const { id } = idParams.parse(request.params);
    const file = await services.subscriptionNotices.voucher(id);
    return reply
      .header("content-type", file.contentType)
      .header("content-disposition", `inline; filename="${file.filename.replace(/["\\]/g, "")}"`)
      .header("x-content-type-options", "nosniff")
      .send(file.content);
  });

  app.get("/api/v1/platform/billing/prices", platform, async () => ({ prices: await services.billingAdmin.prices() }));

  app.put("/api/v1/platform/billing/prices", platform, async (request) => {
    const body = setPlanPricesRequest.parse(request.body);
    return { prices: await services.billingAdmin.setPrices(contextOf(request), body) };
  });

  app.get("/api/v1/platform/billing/summary", platform, async () => ({ summary: await services.billingAdmin.summary() }));

  app.post("/api/v1/platform/billing/generate", { ...platform, config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (request) => {
    const { period } = generateInvoicesRequest.parse(request.body);
    return { result: await services.billingAdmin.generate(contextOf(request), period) };
  });

  app.get("/api/v1/platform/billing/invoices", platform, async (request) => {
    const { status } = z.object({ status: z.enum(INVOICE_FILTERS).optional() }).parse(request.query);
    const page = pageOf(request.query);
    const { invoices, total } = await services.billingAdmin.list({ status }, page.limit, page.offset);
    return { invoices, page: { total, limit: page.limit, offset: page.offset } };
  });

  app.post("/api/v1/platform/billing/invoices/:id/pay", platform, async (request) => {
    const { id } = idParams.parse(request.params);
    const body = payInvoiceRequest.parse(request.body);
    return { invoice: await services.billingAdmin.pay(contextOf(request), id, body) };
  });

  app.post("/api/v1/platform/billing/invoices/:id/void", platform, async (request) => {
    const { id } = idParams.parse(request.params);
    const { reason } = voidInvoiceRequest.parse(request.body);
    return { invoice: await services.billingAdmin.void(contextOf(request), id, reason) };
  });
}
