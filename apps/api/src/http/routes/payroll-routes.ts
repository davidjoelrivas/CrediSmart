import { applyPayrollRequest, payrollQuery } from "@app/contracts";
import type { FastifyInstance } from "fastify";
import { authorize, contextOf } from "../security";
import type { Services } from "../services";

/**
 * Planilla de deducciones (empresas que prestan a sus colaboradores, módulo PAYROLL). Ver la planilla de una fecha y su archivo para
 * Recursos Humanos es de lectura; aplicarla registra los pagos (con sus recibos) y es solo del dueño.
 */
export function registerPayrollRoutes(app: FastifyInstance, services: Services): void {
  app.get("/api/v1/payroll", { preHandler: authorize(services, "payroll:read") }, async (request) => {
    const { payDate } = payrollQuery.parse(request.query);
    return { payroll: await services.payrollQueries.preview(contextOf(request), payDate) };
  });

  app.get("/api/v1/payroll/deductions.csv", { preHandler: authorize(services, "payroll:read") }, async (request, reply) => {
    const { payDate } = payrollQuery.parse(request.query);
    const file = await services.payrollQueries.csv(contextOf(request), payDate);
    return reply
      .header("content-type", "text/csv; charset=utf-8")
      .header("content-disposition", `attachment; filename="${file.filename}"`)
      .header("cache-control", "no-store")
      .send(file.content);
  });

  app.get("/api/v1/payroll/runs", { preHandler: authorize(services, "payroll:read") }, async (request) => ({
    runs: await services.payrollQueries.runs(contextOf(request)),
  }));

  app.post(
    "/api/v1/payroll/apply",
    { config: { rateLimit: { max: 10, timeWindow: "1 minute" } }, preHandler: authorize(services, "payroll:apply") },
    async (request) => {
      const { payDate } = applyPayrollRequest.parse(request.body);
      return { result: await services.applyPayroll.execute(contextOf(request), payDate) };
    },
  );
}
