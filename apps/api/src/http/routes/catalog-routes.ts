import { deliverSaleRequest, installmentSaleRequest, productRequest, updateProductRequest } from "@app/contracts";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { authorize, contextOf } from "../security";
import type { Services } from "../services";

const idParams = z.object({ id: z.uuid() });

/**
 * Catálogo y venta a plazos (casas comerciales, módulo CATALOG). Vender crea un crédito con el mismo motor de cuotas, contrato,
 * recibos y mora; entregar el artículo no saca dinero de caja.
 */
export function registerCatalogRoutes(app: FastifyInstance, services: Services): void {
  app.get("/api/v1/catalog/products", { preHandler: authorize(services, "catalog:read") }, async (request) => ({
    products: await services.productCatalog.list(contextOf(request)),
  }));

  app.post("/api/v1/catalog/products", { preHandler: authorize(services, "catalog:manage") }, async (request, reply) => {
    const body = productRequest.parse(request.body);
    void reply.status(201);
    return { product: await services.productCatalog.create(contextOf(request), body) };
  });

  app.patch("/api/v1/catalog/products/:id", { preHandler: authorize(services, "catalog:manage") }, async (request) => {
    const { id } = idParams.parse(request.params);
    const body = updateProductRequest.parse(request.body);
    return { product: await services.productCatalog.update(contextOf(request), id, body) };
  });

  // Vender a plazos aprueba un crédito: «catalog:manage» es solo del dueño, igual que aprobar préstamos.
  app.post("/api/v1/catalog/sales", { preHandler: authorize(services, "catalog:manage") }, async (request, reply) => {
    const body = installmentSaleRequest.parse(request.body);
    const context = contextOf(request);
    const loan = await services.createInstallmentSale.execute(context, body);
    void reply.status(201);
    return { loan: await services.loanQueries.get(context, loan.id) };
  });

  app.post("/api/v1/loans/:id/deliver", { preHandler: authorize(services, "loans:disburse") }, async (request) => {
    const { id } = idParams.parse(request.params);
    const body = deliverSaleRequest.parse(request.body ?? {});
    const context = contextOf(request);
    await services.deliverSale.execute(context, id, { downPaymentMethod: body.downPaymentMethod });
    return { loan: await services.loanQueries.get(context, id) };
  });
}
