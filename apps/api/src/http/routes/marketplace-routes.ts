import { pageOf, slicePage } from "../paging";
import { acceptOfferRequest, applicantRegisterRequest, closeCreditRequestRequest, creditOfferRequest, creditRequestRequest, deleteAccountRequest, markNotificationsRequest, marketCostQuery } from "@app/contracts";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { authorize, contextOf, requireSession, SESSION_COOKIE } from "../security";
import type { Services } from "../services";

const idParams = z.object({ id: z.uuid() });

/** Mercado de ofertas: quien pide crédito publica y compara; los prestamistas verificados de su zona responden. */
export function registerMarketplaceRoutes(app: FastifyInstance, services: Services): void {
  // Público: una persona crea su cuenta de solicitante.
  app.post("/api/v1/public/applicants", { config: { rateLimit: { max: 5, timeWindow: "1 minute" } } }, async (request, reply) => {
    const body = applicantRegisterRequest.parse(request.body);
    const result = await services.registerApplicant.execute(body);
    void reply.status(201);
    return result;
  });

  // Público: la calculadora de la portada. Solo agregados de ofertas reales, sin datos de nadie.
  app.get("/api/v1/public/market-cost", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } }, async (request) => ({
    cost: await services.marketCost.execute(marketCostQuery.parse(request.query)),
  }));

  // ---- Quien pide el crédito
  const applicant = { preHandler: authorize(services, "marketplace:request") };

  app.get("/api/v1/marketplace/requests/mine", applicant, async (request) => ({ requests: await services.marketplaceQueries.myRequests(contextOf(request)) }));

  app.post("/api/v1/marketplace/requests", { ...applicant, config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (request, reply) => {
    const body = creditRequestRequest.parse(request.body);
    const result = await services.publishCreditRequest.execute(contextOf(request), body);
    void reply.status(201);
    return result;
  });

  app.post("/api/v1/marketplace/requests/:id/cancel", applicant, async (request) => {
    const { id } = idParams.parse(request.params);
    await services.cancelCreditRequest.execute(contextOf(request), id);
    return { ok: true };
  });

  app.post("/api/v1/marketplace/offers/:id/accept", { ...applicant, config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (request) => {
    const { id } = idParams.parse(request.params);
    const body = acceptOfferRequest.parse(request.body);
    return services.acceptOffer.execute(contextOf(request), id, body);
  });

  // ---- Mis datos: llevármelos o eliminar mi cuenta
  app.get("/api/v1/marketplace/account/export", applicant, async (request) => services.exportApplicantData.execute(contextOf(request)));

  app.post("/api/v1/marketplace/account/delete", { ...applicant, config: { rateLimit: { max: 5, timeWindow: "1 minute" } } }, async (request, reply) => {
    const body = deleteAccountRequest.parse(request.body);
    await services.deleteApplicantAccount.execute(contextOf(request), body.password);
    void reply.clearCookie(SESSION_COOKIE, { path: "/" });
    return { ok: true };
  });

  // ---- El prestamista (solo el dueño: es quien decide qué ofrece)
  const lender = { preHandler: authorize(services, "marketplace:offer") };

  app.get("/api/v1/marketplace/lender/requests", lender, async (request) => {
    const { items, page } = slicePage(await services.marketplaceQueries.lenderRequests(contextOf(request)), pageOf(request.query));
    return { requests: items, page };
  });

  app.post("/api/v1/marketplace/lender/requests/:id/offers", { ...lender, config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, async (request, reply) => {
    const { id } = idParams.parse(request.params);
    const body = creditOfferRequest.parse(request.body);
    const offer = await services.submitOffer.execute(contextOf(request), id, body);
    void reply.status(201);
    return { offer };
  });

  app.post("/api/v1/marketplace/lender/offers/:id/revise", { ...lender, config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, async (request) => {
    const { id } = idParams.parse(request.params);
    const body = creditOfferRequest.parse(request.body);
    return { offer: await services.reviseOffer.execute(contextOf(request), id, body) };
  });

  app.post("/api/v1/marketplace/lender/offers/:id/withdraw", lender, async (request) => {
    const { id } = idParams.parse(request.params);
    await services.withdrawOffer.execute(contextOf(request), id);
    return { ok: true };
  });

  // ---- La plataforma: métricas y moderación del mercado
  const platform = { preHandler: authorize(services, "platform:manage") };

  app.get("/api/v1/platform/market/metrics", platform, async () => ({ metrics: await services.marketMetrics.execute() }));

  app.get("/api/v1/platform/market/requests", platform, async (request) => {
    const { status } = z.object({ status: z.enum(["OPEN", "ACCEPTED", "EXPIRED", "CANCELLED"]).optional() }).parse(request.query);
    const { items, page } = slicePage(await services.moderateCreditRequests.list(status), pageOf(request.query));
    return { requests: items, page };
  });

  app.post("/api/v1/platform/market/requests/:id/close", platform, async (request) => {
    const { id } = idParams.parse(request.params);
    const body = closeCreditRequestRequest.parse(request.body);
    await services.moderateCreditRequests.close(contextOf(request), id, body.reason);
    return { ok: true };
  });

  // ---- Avisos (la campana): cualquier persona con sesión
  const session = { preHandler: requireSession(services) };

  app.get("/api/v1/notifications", session, async (request) => services.notifications.list(contextOf(request)));

  app.post("/api/v1/notifications/read", session, async (request) => {
    const body = markNotificationsRequest.parse(request.body ?? {});
    await services.notifications.markRead(contextOf(request), body.ids, services.clock.now());
    return { ok: true };
  });
}
