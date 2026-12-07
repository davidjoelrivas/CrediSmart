import { attachCertificateRequest } from "@app/contracts";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { NotFoundError } from "../../shared/application/errors";
import { authorize, contextOf } from "../security";
import type { Services } from "../services";

const idParams = z.object({ id: z.uuid() });
const codeParams = z.object({ code: z.string().trim().min(6).max(40) });

/**
 * La constancia de pagos que controla el cliente: el prestamista la emite, la persona la ve en su portal, puede anularla y, si quiere, la
 * adjunta a su solicitud del mercado. Cualquiera con el código puede comprobarla.
 */
export function registerCertificateRoutes(app: FastifyInstance, services: Services): void {
  // El prestamista (dueño) emite la constancia de un cliente; quien ve a un cliente (su cobrador, el contador) ve sus constancias.
  app.post("/api/v1/borrowers/:id/certificates", { preHandler: authorize(services, "loans:approve"), config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, async (request, reply) => {
    const { id } = idParams.parse(request.params);
    void reply.status(201);
    return { certificate: await services.certificates.issue(contextOf(request), id) };
  });

  app.get("/api/v1/borrowers/:id/certificates", { preHandler: authorize(services, "borrowers:read") }, async (request) => {
    const { id } = idParams.parse(request.params);
    await services.portfolio.requireBorrower(request.auth!, id);
    return { certificates: await services.certificates.forBorrower(contextOf(request), id) };
  });

  app.post("/api/v1/certificates/:id/revoke", { preHandler: authorize(services, "loans:approve") }, async (request) => {
    const { id } = idParams.parse(request.params);
    return { certificate: await services.certificates.revokeAsLender(contextOf(request), id) };
  });

  // La persona (en su portal) ve sus constancias y puede anular cualquiera.
  app.get("/api/v1/portal/certificates", { preHandler: authorize(services, "portal:read") }, async (request) => ({
    certificates: await services.certificates.mine(contextOf(request), request.auth!.borrowerId),
  }));

  app.post("/api/v1/portal/certificates/:id/revoke", { preHandler: authorize(services, "portal:read") }, async (request) => {
    const { id } = idParams.parse(request.params);
    return { certificate: await services.certificates.revokeAsBorrower(contextOf(request), request.auth!.borrowerId, id) };
  });

  // Público: cualquiera con el código la comprueba. Poco a poco por dirección, para que nadie pruebe códigos al azar.
  app.get("/api/v1/public/certificates/:code", { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } }, async (request) => {
    const { code } = codeParams.parse(request.params);
    const certificate = await services.certificates.verify(code);
    if (!certificate) {
      throw new NotFoundError("Constancia", "código");
    }
    return { certificate };
  });

  // La persona que pide crédito en el mercado adjunta su constancia (o la quita).
  const applicant = { preHandler: authorize(services, "marketplace:request"), config: { rateLimit: { max: 20, timeWindow: "1 minute" } } };

  app.put("/api/v1/marketplace/requests/:id/certificate", applicant, async (request) => {
    const { id } = idParams.parse(request.params);
    const { code } = attachCertificateRequest.parse(request.body);
    return { certificate: await services.certificates.attach(contextOf(request), id, code) };
  });

  app.delete("/api/v1/marketplace/requests/:id/certificate", applicant, async (request, reply) => {
    const { id } = idParams.parse(request.params);
    await services.certificates.detach(contextOf(request), id);
    return reply.status(204).send();
  });
}
