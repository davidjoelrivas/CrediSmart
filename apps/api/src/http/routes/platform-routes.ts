import { LENDER_APPLICATION_STATUSES, lenderApplicationRequest, rejectLenderApplicationRequest } from "@app/contracts";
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
    const { status } = z.object({ status: z.enum(LENDER_APPLICATION_STATUSES).optional() }).parse(request.query);
    return { applications: await services.platformQueries.applications(status) };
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

  app.get("/api/v1/platform/organizations", platform, async () => ({ organizations: await services.platformQueries.organizations() }));

  app.post("/api/v1/platform/organizations/:id/suspend", platform, async (request) => {
    const { id } = idParams.parse(request.params);
    await services.setLenderStatus.execute(contextOf(request), id, "SUSPENDED");
    return { ok: true };
  });

  app.post("/api/v1/platform/organizations/:id/reactivate", platform, async (request) => {
    const { id } = idParams.parse(request.params);
    await services.setLenderStatus.execute(contextOf(request), id, "VERIFIED");
    return { ok: true };
  });
}
