import type { FastifyRequest } from "fastify";
import { ForbiddenError, TwoFactorSetupRequiredError, UnauthorizedError } from "../shared/application/errors";
import type { ApiKeyIdentity } from "../modules/integrations/application/api-keys";
import { keyFromHeader } from "../modules/integrations/domain/api-key";
import type { AuthenticatedUser } from "../modules/identity/application/authenticate-session";
import type { Permission } from "../modules/identity/domain/user";
import type { RequestContext } from "../shared/application/ports";
import type { AppConfig } from "./config";
import type { Services } from "./services";

export const SESSION_COOKIE = "cs_session";

/** Lo que exige una ruta para usarse. Lo anotan `authorize` y `requireSession`; la documentación de la API lo lee de aquí. */
export interface RouteAccess {
  permission?: Permission;
  session: boolean;
  /** La ruta se abre con una clave de API (Authorization: Bearer) en lugar de una sesión. */
  apiKey?: true;
}

const ACCESS = Symbol.for("credismart.route-access");

function withAccess<T extends object>(handler: T, access: RouteAccess): T {
  Object.defineProperty(handler, ACCESS, { value: access });
  return handler;
}

/** El acceso que anotó un preHandler (o una lista de ellos); sin anotación, la ruta es pública. */
export function accessOf(preHandler: unknown): RouteAccess | undefined {
  const handlers = Array.isArray(preHandler) ? preHandler : [preHandler];
  for (const handler of handlers) {
    const access = handler && (handler as Record<symbol, RouteAccess | undefined>)[ACCESS];
    if (access) return access;
  }
  return undefined;
}

declare module "fastify" {
  interface FastifyRequest {
    /** Persona autenticada; solo existe en rutas protegidas. */
    auth?: AuthenticatedUser;
    /** Clave de API reconocida; solo existe en las rutas de integración. */
    integration?: ApiKeyIdentity;
  }
}

/** Exige sesión válida y el permiso indicado. El rol se vuelve a leer en cada solicitud: quitar un permiso surte efecto al instante. */
export function authorize(services: Services, permission: Permission) {
  return withAccess(
    async (request: FastifyRequest): Promise<void> => {
      const user = await services.authenticate.execute(request.cookies[SESSION_COOKIE]);
      if (!user.permissions.includes(permission)) {
        throw new ForbiddenError();
      }
      if (user.twoFactorSetupPending) {
        throw new TwoFactorSetupRequiredError();
      }
      request.auth = user;
    },
    { permission, session: true },
  );
}

/**
 * Exige solo sesión válida (cualquier rol). Quien debe activar la verificación en dos pasos y no lo ha hecho solo puede usar las
 * rutas que lo permiten expresamente (ver su estado, configurarla y su propio perfil).
 */
export function requireSession(services: Services, options: { allowTwoFactorSetup?: boolean } = {}) {
  return withAccess(
    async (request: FastifyRequest): Promise<void> => {
      const user = await services.authenticate.execute(request.cookies[SESSION_COOKIE]);
      if (user.twoFactorSetupPending && !options.allowTwoFactorSetup) {
        throw new TwoFactorSetupRequiredError();
      }
      request.auth = user;
    },
    { session: true },
  );
}

/**
 * Exige una clave de API válida (cabecera «Authorization: Bearer cs_live_…»). Las claves son de solo lectura: este preHandler se pone
 * únicamente en rutas GET. No acepta la cookie de sesión, y una clave no abre ninguna ruta de la aplicación.
 */
export function authorizeApiKey(services: Services) {
  return withAccess(
    async (request: FastifyRequest): Promise<void> => {
      request.integration = await services.apiKeys.authenticate(keyFromHeader(request.headers.authorization));
    },
    { session: false, apiKey: true },
  );
}

/** El negocio al que pertenece la clave (y, para lo que se registre, la persona que la creó). */
export function integrationContextOf(request: FastifyRequest): RequestContext {
  if (!request.integration) {
    throw new UnauthorizedError();
  }
  return { organizationId: request.integration.organizationId, actorId: request.integration.actorId };
}

export function contextOf(request: FastifyRequest): RequestContext {
  if (!request.auth) {
    throw new UnauthorizedError();
  }
  return { organizationId: request.auth.organizationId, actorId: request.auth.userId };
}

const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Defensa contra CSRF (que otro sitio haga acciones con tu sesión abierta). La cookie ya es SameSite=Lax;
 * además, toda solicitud que modifica datos debe venir del propio sistema: se revisa Origin y Sec-Fetch-Site.
 * Los clientes que no son navegadores (curl, pruebas) no envían esas cabeceras y no son vector de CSRF.
 */
export function originGuard(config: AppConfig) {
  const allowed = new Set([new URL(config.publicBaseUrl).origin, ...config.allowedOrigins]);
  return async (request: FastifyRequest): Promise<void> => {
    if (!UNSAFE_METHODS.has(request.method) || !request.url.startsWith("/api/")) {
      return;
    }
    const origin = request.headers.origin;
    const fetchSite = request.headers["sec-fetch-site"];
    const sameHost = origin !== undefined && request.headers.host !== undefined && hostOf(origin) === request.headers.host;
    const crossSite = fetchSite === "cross-site" || fetchSite === "same-site";
    const badOrigin = origin !== undefined && !sameHost && !allowed.has(origin);
    if (badOrigin || (crossSite && !(origin !== undefined && (sameHost || allowed.has(origin))))) {
      throw new ForbiddenError("La solicitud no viene de este sistema");
    }
  };
}

function hostOf(origin: string): string | null {
  try {
    return new URL(origin).host;
  } catch {
    return null;
  }
}
