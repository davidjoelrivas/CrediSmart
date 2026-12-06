import { pageOf, slicePage } from "../paging";
import { LENDER_APPLICATION_STATUSES, lenderApplicationRequest, rejectLenderApplicationRequest, searchAccountsQuery, setLenderPlanRequest } from "@app/contracts";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { authorize, contextOf } from "../security";
import type { Services } from "../services";

const idParams = z.object({ id: z.uuid() });

/** Portada pública (un prestamista pide acceso) y panel del administrador de plataforma (verifica prestamistas). */
export function registerPlatformRoutes(app: FastifyInstance, services: Services): void {
  // Sin sesión: cualquiera puede pedir acceso. Se limita por dirección para que no se llene de basura.
  app.post("/api/v1/public/lender-applications", { config: { rateLimit: { max: 5, timeWindow: "1 minute" } } }, async (request, reply) => {
    const body = lenderApplicationRequest.parse(request.body);
    const result = await services.submitLenderApplication.execute(body);
    void reply.status(201);
    return result;
  });

  const platform = { preHandler: authorize(services, "platform:manage") };

  app.get("/api/v1/platform/applications", platform, async (request) => {
    const { status, open } = z.object({ status: z.enum(LENDER_APPLICATION_STATUSES).optional(), open: z.enum(["true", "false"]).optional() }).parse(request.query);
    // «Por decidir» = recibidas o en revisión.
    const all = await services.platformQueries.applications(status);
    const filtered = open === "true" ? all.filter((application) => application.status === "REQUESTED" || application.status === "IN_REVIEW") : all;
    const { items, page } = slicePage(filtered, pageOf(request.query));
    return { applications: items, page };
  });

  app.get("/api/v1/platform/applications/:id", platform, async (request) => {
    const { id } = idParams.parse(request.params);
    return { application: await services.platformQueries.application(id) };
  });

  app.post("/api/v1/platform/applications/:id/verify", { ...platform, config: { rateLimit: { max: 20, timeWindow: "1 minute" } } }, async (request) => {
    const { id } = idParams.parse(request.params);
    return { lender: await services.verifyLenderApplication.execute(contextOf(request), id) };
  });

  app.post("/api/v1/platform/applications/:id/reject", platform, async (request) => {
    const { id } = idParams.parse(request.params);
    const body = rejectLenderApplicationRequest.parse(request.body);
    return { application: await services.rejectLenderApplication.execute(contextOf(request), id, body.note) };
  });

  app.get("/api/v1/platform/organizations", platform, async (request) => {
    const { items, page } = slicePage(await services.platformQueries.organizations(), pageOf(request.query));
    return { organizations: items, page };
  });

  app.post("/api/v1/platform/organizations/:id/suspend", platform, async (request) => {
    const { id } = idParams.parse(request.params);
    await services.setLenderStatus.execute(contextOf(request), id, "SUSPENDED");
    return { ok: true };
  });

  // Soporte de cuentas: encontrar a un solicitante o a un dueño, restablecer su contraseña y suspender solicitantes.
  app.get("/api/v1/platform/accounts", platform, async (request) => {
    const { q } = searchAccountsQuery.parse(request.query);
    const accounts = await services.platformQueries.accounts(q);
    const withTwoFactor = await services.twoFactor.enabledAmong(accounts.map((account) => account.id));
    return { accounts: accounts.map((account) => ({ ...account, twoFactor: withTwoFactor.has(account.id) })) };
  });

  // Quitar la verificación en dos pasos de quien perdió su teléfono (queda en la bitácora y se cierran sus sesiones).
  app.post("/api/v1/platform/accounts/:id/two-factor/reset", { ...platform, config: { rateLimit: { max: 20, timeWindow: "1 minute" } } }, async (request) => {
    const { id } = idParams.parse(request.params);
    return services.resetTwoFactor.execute(contextOf(request), id, "PLATFORM");
  });

  app.post("/api/v1/platform/accounts/:id/reset-password", { ...platform, config: { rateLimit: { max: 20, timeWindow: "1 minute" } } }, async (request) => {
    const { id } = idParams.parse(request.params);
    return { reset: await services.resetAccountPassword.execute(contextOf(request), id) };
  });

  app.post("/api/v1/platform/accounts/:id/suspend", platform, async (request) => {
    const { id } = idParams.parse(request.params);
    await services.setApplicantStatus.execute(contextOf(request), id, "DISABLED");
    return { ok: true };
  });

  app.post("/api/v1/platform/accounts/:id/reactivate", platform, async (request) => {
    const { id } = idParams.parse(request.params);
    await services.setApplicantStatus.execute(contextOf(request), id, "ACTIVE");
    return { ok: true };
  });

  app.post("/api/v1/platform/organizations/:id/plan", platform, async (request) => {
    const { id } = idParams.parse(request.params);
    const body = setLenderPlanRequest.parse(request.body);
    await services.setLenderPlan.execute(contextOf(request), id, body.plan);
    return { ok: true };
  });

  // El prestamista ve su plan y cuánto usa (el dueño, que es quien decide si sube de plan).
  app.get("/api/v1/plan", { preHandler: authorize(services, "settings:manage") }, async (request) => ({ plan: await services.planUsage.execute(contextOf(request)) }));

  app.post("/api/v1/platform/organizations/:id/reactivate", platform, async (request) => {
    const { id } = idParams.parse(request.params);
    await services.setLenderStatus.execute(contextOf(request), id, "VERIFIED");
    return { ok: true };
  });
}
