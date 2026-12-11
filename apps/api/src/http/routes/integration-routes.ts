import { createApiKeyRequest, integrationBorrowersQuery, integrationLoansQuery, accountingReportQuery, type IntegrationBorrowerView } from "@app/contracts";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { hashApiKey, keyFromHeader } from "../../modules/integrations/domain/api-key";
import { authorize, authorizeApiKey, contextOf, integrationContextOf } from "../security";
import type { Services } from "../services";

const idParams = z.object({ id: z.uuid() });

/** Cuántas peticiones por minuto puede hacer cada clave. Suficiente para una sincronización cada pocos segundos. */
export const INTEGRATION_RATE_LIMIT = 60;

/**
 * Cada clave tiene su propio cupo: un sistema que se descontrola no deja sin servicio a los demás. Sin una clave con la forma correcta
 * (la petición será rechazada) el cupo es por dirección IP.
 */
function limitKeyOf(request: FastifyRequest): string {
  const key = keyFromHeader(request.headers.authorization);
  return key ? `api-key:${hashApiKey(key).slice(0, 24)}` : request.ip;
}

/**
 * Claves de API: el dueño crea una por cada sistema que quiera conectar (contabilidad, hojas de cálculo) y esos sistemas leen datos
 * del negocio con ella. Son de solo lectura y entregan lo mínimo: el DNI sale enmascarado y no hay teléfonos ni direcciones.
 */
export function registerIntegrationRoutes(app: FastifyInstance, services: Services): void {
  // ---------- Administración de las claves (dueño, con sesión) ----------
  const owner = { preHandler: authorize(services, "integrations:manage") };

  app.get("/api/v1/api-keys", owner, async (request) => ({ apiKeys: await services.apiKeys.list(contextOf(request)) }));

  app.post("/api/v1/api-keys", { ...owner, config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (request, reply) => {
    const { name } = createApiKeyRequest.parse(request.body);
    const created = await services.apiKeys.create(contextOf(request), name);
    void reply.status(201);
    return created;
  });

  app.delete("/api/v1/api-keys/:id", owner, async (request) => {
    const { id } = idParams.parse(request.params);
    return { apiKey: await services.apiKeys.revoke(contextOf(request), id) };
  });

  // ---------- Lo que lee un sistema conectado (clave de API, solo lectura) ----------
  const reader = { preHandler: authorizeApiKey(services), config: { rateLimit: { max: INTEGRATION_RATE_LIMIT, timeWindow: "1 minute", keyGenerator: limitKeyOf } } };

  app.get("/api/v1/integration/loans", reader, async (request) => {
    const { status, borrowerId, limit, offset } = integrationLoansQuery.parse(request.query);
    const { loans, total } = await services.loanQueries.page(integrationContextOf(request), { status, borrowerId }, limit, offset);
    return { loans, page: { total, limit, offset } };
  });

  app.get("/api/v1/integration/loans/:id", reader, async (request) => {
    const { id } = idParams.parse(request.params);
    return { loan: await services.loanQueries.get(integrationContextOf(request), id) };
  });

  app.get("/api/v1/integration/borrowers", reader, async (request) => {
    const { q, limit, offset } = integrationBorrowersQuery.parse(request.query);
    const context = integrationContextOf(request);
    const [found, total] = await Promise.all([services.borrowerQueries.search(context, { text: q, limit, offset }), services.borrowerQueries.count(context, q)]);
    // Solo lo necesario para identificar al cliente: sin teléfono, dirección ni cobrador.
    const borrowers: IntegrationBorrowerView[] = found.map((borrower) => ({
      id: borrower.id,
      fullName: borrower.fullName,
      nationalIdMasked: borrower.nationalIdMasked,
      status: borrower.status,
      createdOn: borrower.createdOn,
    }));
    return { borrowers, page: { total, limit, offset } };
  });

  app.get("/api/v1/integration/summary", reader, async (request) => services.getDashboard.execute(integrationContextOf(request)));

  app.get("/api/v1/integration/accounting", reader, async (request) => {
    const period = accountingReportQuery.parse(request.query);
    return services.accountingQueries.report(integrationContextOf(request), period);
  });
}
