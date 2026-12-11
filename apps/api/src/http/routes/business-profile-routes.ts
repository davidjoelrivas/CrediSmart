import { PRICED_MODULES, requestModuleRequest, setBillingModelRequest, setBusinessTypeRequest, setDisplayNameRequest, setModulePriceRequest, setModulesRequest } from "@app/contracts";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { authorize, contextOf } from "../security";
import type { Services } from "../services";

const idParams = z.object({ id: z.uuid() });
const moduleParams = z.object({ module: z.enum(PRICED_MODULES as unknown as [string, ...string[]]) });

/**
 * El perfil del negocio: tipo (prestamista, casa comercial o empresa), nombre comercial y módulos («Arma tu sistema»).
 * El personal recibe su perfil en la sesión (`/auth/me`); aquí se cambia. La plataforma enciende o apaga módulos y fija precios.
 */
export function registerBusinessProfileRoutes(app: FastifyInstance, services: Services): void {
  const platform = { preHandler: authorize(services, "platform:manage") };

  // Precios del núcleo y de cada módulo: los ve cualquiera en «Arma tu sistema». null = «a confirmar».
  app.get("/api/v1/public/module-prices", async () => ({ prices: await services.businessProfiles.prices() }));

  app.get("/api/v1/business", { preHandler: authorize(services, "settings:manage") }, async (request) => ({
    business: await services.businessProfiles.view(contextOf(request).organizationId),
  }));

  app.put("/api/v1/business/display-name", { preHandler: authorize(services, "branding:manage") }, async (request) => {
    const body = setDisplayNameRequest.parse(request.body);
    return { business: await services.businessProfiles.setDisplayName(contextOf(request), body.displayName) };
  });

  app.post("/api/v1/business/modules/request", { preHandler: authorize(services, "settings:manage"), config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (request) => {
    const body = requestModuleRequest.parse(request.body);
    await services.businessProfiles.requestModule(contextOf(request), body.module);
    return { ok: true };
  });

  app.put("/api/v1/platform/organizations/:id/modules", platform, async (request) => {
    const { id } = idParams.parse(request.params);
    const body = setModulesRequest.parse(request.body);
    return { modules: await services.businessProfiles.setModules(contextOf(request), id, body.enabled) };
  });

  app.put("/api/v1/platform/organizations/:id/business-type", platform, async (request) => {
    const { id } = idParams.parse(request.params);
    const body = setBusinessTypeRequest.parse(request.body);
    await services.businessProfiles.setBusinessType(contextOf(request), id, body.businessType);
    return { ok: true };
  });

  app.put("/api/v1/platform/organizations/:id/billing-model", platform, async (request) => {
    const { id } = idParams.parse(request.params);
    const body = setBillingModelRequest.parse(request.body);
    await services.businessProfiles.setBillingModel(contextOf(request), id, body.billingModel);
    return { ok: true };
  });

  app.put("/api/v1/platform/module-prices/:module", platform, async (request) => {
    const { module } = moduleParams.parse(request.params);
    const body = setModulePriceRequest.parse(request.body);
    return { prices: await services.businessProfiles.setPrice(contextOf(request), module as (typeof PRICED_MODULES)[number], body.priceCents) };
  });
}
