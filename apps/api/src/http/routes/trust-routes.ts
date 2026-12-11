import {
  alertCheckRequest,
  disputeAlertRequest,
  rankingQuery,
  rateLenderRequest,
  reportDefaultRequest,
  reviewDisputeRequest,
  reviewIdentityRequest,
  submitIdentityRequest,
} from "@app/contracts";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { authorize, contextOf } from "../security";
import type { Services } from "../services";

const idParams = z.object({ id: z.uuid() });
const withdrawAlertRequest = z.object({ note: z.string().trim().min(5, "Escribe por qué quitas la alerta").max(500) });
const photoParams = z.object({ userId: z.uuid(), which: z.enum(["document", "selfie"]) });

/** Dos fotos reducidas en el navegador, en base64, más el resto del formulario. */
const IDENTITY_UPLOAD = { bodyLimit: 6_200_000, config: { rateLimit: { max: 10, timeWindow: "1 minute" } } };

/**
 * La red de confianza: alerta de incumplimiento entre negocios, identidad de quien pide crédito, Índice de Confianza público y
 * calificaciones. Ver packages/domain/src/trust.ts para las reglas.
 */
export function registerTrustRoutes(app: FastifyInstance, services: Services): void {
  // ---------- El negocio ----------
  const staff = { preHandler: authorize(services, "borrowers:write") };
  const reader = { preHandler: authorize(services, "loans:read") };
  const owner = { preHandler: authorize(services, "alerts:report") };

  // Antes de registrar a una persona: ¿su DNI tiene alertas en la red? (sin decir quién la reportó)
  app.post("/api/v1/alerts/check", { ...staff, config: { rateLimit: { max: 60, timeWindow: "1 minute" } } }, async (request) => {
    const { nationalId } = alertCheckRequest.parse(request.body);
    return { check: await services.defaultAlerts.check(nationalId) };
  });

  app.get("/api/v1/alerts", owner, async (request) => ({ alerts: await services.defaultAlerts.ofOrganization(contextOf(request)) }));

  app.get("/api/v1/loans/:id/alert", reader, async (request) => {
    const { id } = idParams.parse(request.params);
    return { state: await services.defaultAlerts.loanState(contextOf(request), id) };
  });

  app.post("/api/v1/loans/:id/alert", owner, async (request, reply) => {
    const { id } = idParams.parse(request.params);
    reportDefaultRequest.parse(request.body);
    const alert = await services.defaultAlerts.report(contextOf(request), id);
    void reply.status(201);
    return { alert };
  });

  app.post("/api/v1/alerts/:id/withdraw", owner, async (request) => {
    const { id } = idParams.parse(request.params);
    const { note } = withdrawAlertRequest.parse(request.body);
    await services.defaultAlerts.withdraw(contextOf(request), id, note);
    return { ok: true };
  });

  // ---------- Quien pide crédito ----------
  const applicant = { preHandler: authorize(services, "marketplace:request") };

  app.get("/api/v1/marketplace/identity", applicant, async (request) => ({ identity: await services.applicantIdentities.mine(contextOf(request)) }));

  app.post("/api/v1/marketplace/identity", { ...applicant, ...IDENTITY_UPLOAD }, async (request, reply) => {
    const body = submitIdentityRequest.parse(request.body);
    const identity = await services.applicantIdentities.submit(contextOf(request), body);
    void reply.status(201);
    return { identity };
  });

  app.post("/api/v1/marketplace/alerts/:id/dispute", { ...applicant, config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (request) => {
    const { id } = idParams.parse(request.params);
    const { reason } = disputeAlertRequest.parse(request.body);
    await services.defaultAlerts.dispute(contextOf(request), id, reason);
    return { ok: true };
  });

  app.post("/api/v1/marketplace/requests/:id/rating", applicant, async (request, reply) => {
    const { id } = idParams.parse(request.params);
    const { stars } = rateLenderRequest.parse(request.body);
    await services.trustRanking.rate(contextOf(request), id, stars);
    void reply.status(201);
    return { ok: true };
  });

  app.get("/api/v1/marketplace/requests/:id/rating", applicant, async (request) => {
    const { id } = idParams.parse(request.params);
    return { stars: await services.trustRanking.ratingOf(id) };
  });

  // ---------- La plataforma ----------
  const platform = { preHandler: authorize(services, "platform:manage") };

  app.get("/api/v1/platform/identities", platform, async () => ({ identities: await services.applicantIdentities.pending() }));

  app.get("/api/v1/platform/identities/:userId/photo/:which", platform, async (request, reply) => {
    const { userId, which } = photoParams.parse(request.params);
    const photo = await services.applicantIdentities.photo(userId, which);
    return reply.header("content-type", photo.contentType).header("cache-control", "no-store").header("x-content-type-options", "nosniff").send(Buffer.from(photo.bytes));
  });

  app.post("/api/v1/platform/identities/:userId/review", platform, async (request) => {
    const { userId } = z.object({ userId: z.uuid() }).parse(request.params);
    const body = reviewIdentityRequest.parse(request.body);
    await services.applicantIdentities.review(contextOf(request), userId, body);
    return { ok: true };
  });

  app.get("/api/v1/platform/alerts/disputed", platform, async () => ({ alerts: await services.defaultAlerts.disputed() }));

  app.post("/api/v1/platform/alerts/:id/review", platform, async (request) => {
    const { id } = idParams.parse(request.params);
    const body = reviewDisputeRequest.parse(request.body);
    await services.defaultAlerts.reviewDispute(contextOf(request), id, body);
    return { ok: true };
  });

  // ---------- Público ----------
  app.get("/api/v1/public/ranking", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } }, async (request) => {
    const query = rankingQuery.parse(request.query);
    return { ranking: await services.trustRanking.ranking(query) };
  });

  app.get("/api/v1/public/stats", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } }, async () => ({ stats: await services.trustRanking.publicStats() }));
}
