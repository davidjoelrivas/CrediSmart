import { registerBillingRoutes } from "./routes/billing-routes";
import { registerBrandingRoutes } from "./routes/branding-routes";
import { registerCertificateRoutes } from "./routes/certificate-routes";
import { registerIntegrationRoutes } from "./routes/integration-routes";
import { registerTrustRoutes } from "./routes/trust-routes";
import { registerBusinessProfileRoutes } from "./routes/business-profile-routes";
import { buildOpenApi, type RegisteredRoute } from "./openapi";
import cookie from "@fastify/cookie";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyInstance } from "fastify";
import { DEFAULT_CONFIG, type AppConfig } from "./config";
import { errorHandler } from "./errors";
import { registerAuthRoutes } from "./routes/auth-routes";
import { registerBusinessRoutes } from "./routes/business-routes";
import { registerCatalogRoutes } from "./routes/catalog-routes";
import { registerPayrollRoutes } from "./routes/payroll-routes";
import { registerMarketplaceRoutes } from "./routes/marketplace-routes";
import { registerPlatformRoutes } from "./routes/platform-routes";
import { originGuard, SESSION_COOKIE } from "./security";
import { classifySiteRoute, looksLikeFile } from "./site";
import type { Services } from "./services";

/**
 * Arma el servidor HTTP. No abre ningún puerto: así se puede probar con `app.inject` y el mismo código
 * sirve en producción (ver server.ts).
 */
export async function buildApp(services: Services, overrides: Partial<AppConfig> = {}): Promise<FastifyInstance> {
  const config: AppConfig = { ...DEFAULT_CONFIG, ...overrides };
  const app = Fastify({
    logger: config.logLevel === "silent" ? false : { level: config.logLevel },
    trustProxy: config.trustProxy,
    bodyLimit: 256 * 1024,
    // Los ids de solicitud ayudan a seguir un error en los registros sin guardar datos personales.
    requestIdHeader: false,
  });

  // Todas las rutas que se registran quedan anotadas: con ellas se arma la documentación OpenAPI (y su prueba).
  const routeInventory: RegisteredRoute[] = [];
  app.addHook("onRoute", (route) => {
    for (const method of Array.isArray(route.method) ? route.method : [route.method]) {
      routeInventory.push({ method, url: route.url, preHandler: route.preHandler });
    }
  });
  app.decorate("routeInventory", routeInventory);

  // Cabeceras de seguridad que envía cada respuesta (las pone @fastify/helmet según esta configuración):
  //   Content-Security-Policy: default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; script-src-attr 'none'; object-src 'none';
  //                            frame-ancestors 'none'; form-action 'self'; base-uri 'self'; connect-src 'self'; ...
  //     -> el navegador solo ejecuta scripts de este mismo sitio y no deja enviar datos a otros dominios (frena XSS y fugas).
  //   Strict-Transport-Security: max-age=15552000; includeSubDomains   -> solo HTTPS.
  //   X-Content-Type-Options: nosniff, X-Frame-Options: SAMEORIGIN, Referrer-Policy: no-referrer.
  //   Permissions-Policy: se agrega más abajo (hook onSend).
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        // wasm-unsafe-eval: solo permite compilar WebAssembly (el lector de comprobantes, que corre en el navegador); NO permite eval() ni
        // new Function() de JavaScript. Todo script, trabajador y motor sale de este mismo sitio.
        scriptSrc: ["'self'", "'wasm-unsafe-eval'"],
        workerSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:"],
        connectSrc: ["'self'"],
        frameAncestors: ["'none'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        // Solo se fuerza HTTPS cuando de verdad se sirve por HTTPS (en local, http://localhost debe funcionar).
        upgradeInsecureRequests: config.secureCookies ? [] : null,
      },
    },
    // La aplicación se usa solo por HTTPS en producción; HSTS lo recuerda al navegador.
    hsts: config.secureCookies ? { maxAge: 15_552_000, includeSubDomains: true } : false,
  });
  await app.register(cookie);
  await app.register(rateLimit, { global: true, max: config.globalRateLimitPerMinute, timeWindow: "1 minute" });

  app.setErrorHandler(errorHandler);
  app.addHook("onRequest", originGuard(config));
  app.addHook("onSend", async (request, reply) => {
    // El navegador solo puede usar la ubicación (opcional al cobrar) desde este mismo sitio; cámara, micrófono y pagos no se usan.
    void reply.header("permissions-policy", "geolocation=(self), camera=(), microphone=(), payment=(), usb=()");
    // Nada de la API (datos de clientes, recibos) debe quedar guardado en cachés del navegador o de intermediarios.
    if (request.url.startsWith("/api/")) {
      void reply.header("cache-control", "no-store");
    }
  });

  app.get("/api/v1/health", { config: { rateLimit: false } }, async (_request, reply) => {
    try {
      await services.checkHealth();
      return { status: "ok" };
    } catch (error) {
      app.log.error({ err: error }, "la base de datos no responde");
      void reply.status(503);
      return { status: "degraded" };
    }
  });

  // La documentación de la API (OpenAPI 3.1). Pública: describe rutas y permisos, nunca datos.
  let apiDocs: Record<string, unknown> | null = null;
  app.get("/api/v1/openapi.json", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, async () => {
    apiDocs ??= buildOpenApi(routeInventory).spec;
    return apiDocs;
  });

  registerAuthRoutes(app, services, config);
  registerBusinessRoutes(app, services, config);
  registerPlatformRoutes(app, services);
  registerMarketplaceRoutes(app, services);
  registerBillingRoutes(app, services);
  registerBrandingRoutes(app, services);
  registerCertificateRoutes(app, services);
  registerIntegrationRoutes(app, services);
  registerTrustRoutes(app, services);
  registerBusinessProfileRoutes(app, services);
  registerCatalogRoutes(app, services);
  registerPayrollRoutes(app, services);

  if (config.webDist) {
    await app.register(fastifyStatic, {
      root: config.webDist,
      wildcard: false,
      // Los archivos con huella (/assets) no cambian nunca y se guardan un año; la pantalla principal y el service
      // worker se revisan siempre, para que una versión nueva llegue en la siguiente visita.
      setHeaders(response, path) {
        const immutable = path.replace(/\\/g, "/").includes("/assets/");
        response.header("cache-control", immutable ? "public, max-age=31536000, immutable" : "no-cache");
      },
    });
  }
  app.setNotFoundHandler(async (request, reply) => {
    const isPageRequest = (request.method === "GET" || request.method === "HEAD") && !request.url.startsWith("/api/");
    if (config.webDist && isPageRequest && !looksLikeFile(request.url)) {
      // Aplicación de una sola página: las pantallas reales cargan la misma página; las inventadas dan 404.
      const route = classifySiteRoute(request.url);
      if (route === "private" && !request.cookies[SESSION_COOKIE]) {
        // Sin sesión no se entrega la pantalla privada: se manda al inicio de sesión.
        return reply.redirect("/login", 302);
      }
      if (route !== "unknown") {
        return reply.sendFile("index.html");
      }
      void reply.status(404);
      if (String(request.headers.accept ?? "").includes("text/html")) {
        return reply.type("text/html; charset=utf-8").sendFile("404.html");
      }
    }
    void reply.status(404);
    return { error: { code: "NOT_FOUND", message: "Ruta no encontrada" } };
  });

  return app;
}

declare module "fastify" {
  interface FastifyInstance {
    /** Las rutas registradas (método, dirección y protección), para la documentación de la API. */
    routeInventory: RegisteredRoute[];
  }
}
