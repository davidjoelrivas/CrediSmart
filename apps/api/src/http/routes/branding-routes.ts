import { brandColorRequest, brandLogoRequest } from "@app/contracts";
import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import type { OrganizationLogo } from "../../modules/organizations/application/ports";
import { authorize, contextOf } from "../security";
import type { Services } from "../services";

const slugParams = z.object({ slug: z.string().trim().min(2).max(60) });

function sendLogo(reply: FastifyReply, logo: OrganizationLogo) {
  return reply
    .header("content-type", logo.contentType)
    .header("x-content-type-options", "nosniff")
    // Poco tiempo en caché: si el prestamista cambia su logo, se ve pronto.
    .header("cache-control", "public, max-age=300")
    .send(logo.content);
}

/** La marca del prestamista: el dueño sube su logo y elige su color; su dirección pública y lo que imprime los usan. */
export function registerBrandingRoutes(app: FastifyInstance, services: Services): void {
  const owner = { preHandler: authorize(services, "branding:manage") };

  app.get("/api/v1/branding", owner, async (request) => ({ branding: await services.branding.get(contextOf(request)) }));

  app.put("/api/v1/branding/color", owner, async (request) => {
    const { color } = brandColorRequest.parse(request.body);
    return { branding: await services.branding.setColor(contextOf(request), color) };
  });

  app.put("/api/v1/branding/logo", { ...owner, bodyLimit: 600_000, config: { rateLimit: { max: 20, timeWindow: "1 minute" } } }, async (request) => {
    const body = brandLogoRequest.parse(request.body);
    return { branding: await services.branding.uploadLogo(contextOf(request), body) };
  });

  app.delete("/api/v1/branding/logo", owner, async (request) => ({ branding: await services.branding.removeLogo(contextOf(request)) }));

  app.get("/api/v1/branding/logo", owner, async (request, reply) => sendLogo(reply, await services.branding.logo(contextOf(request).organizationId)));

  // Público: lo que ven los clientes al abrir la dirección de su prestamista (/l/<dirección>).
  const publicLimit = { config: { rateLimit: { max: 120, timeWindow: "1 minute" } } };

  app.get("/api/v1/public/lenders/:slug/brand", publicLimit, async (request) => {
    const { slug } = slugParams.parse(request.params);
    const { organizationId: _organizationId, ...brand } = await services.branding.publicBySlug(slug);
    return { brand };
  });

  app.get("/api/v1/public/lenders/:slug/logo", publicLimit, async (request, reply) => {
    const { slug } = slugParams.parse(request.params);
    const { organizationId } = await services.branding.publicBySlug(slug);
    return sendLogo(reply, await services.branding.logo(organizationId));
  });
}
