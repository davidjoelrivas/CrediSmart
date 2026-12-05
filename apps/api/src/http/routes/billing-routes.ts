import { generateInvoicesRequest, INVOICE_FILTERS, payInvoiceRequest, setPlanPricesRequest, voidInvoiceRequest } from "@app/contracts";
import type { FastifyInstance } from "fastify";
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

  const platform = { preHandler: authorize(services, "platform:manage") };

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
