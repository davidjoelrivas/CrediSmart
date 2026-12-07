import { z, type ZodType } from "zod";
import { ROUTE_DOCS } from "./openapi-catalog";
import { accessOf } from "./security";

/** Una ruta tal como la registró el servidor (lo recoge `buildApp` con el gancho onRoute). */
export interface RegisteredRoute {
  method: string;
  url: string;
  preHandler?: unknown;
}

export interface ApiDocsResult {
  spec: Record<string, unknown>;
  /** Rutas registradas que no están en el catálogo (la prueba exige que no haya ninguna). */
  missing: string[];
  /** Rutas sin sesión que el catálogo no declara públicas: posible ruta desprotegida por error. */
  unprotected: string[];
  /** Entradas del catálogo de rutas que ya no existen. */
  stale: string[];
}

type JsonSchema = Record<string, unknown> & { properties?: Record<string, unknown>; required?: string[] };

const jsonSchemaOf = (schema: ZodType): JsonSchema => {
  const json = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as JsonSchema;
  delete json.$schema;
  return json;
};

const errorResponse = (description: string) => ({ description, content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } });

/**
 * Arma la documentación OpenAPI 3.1 de la API. Los métodos, rutas y permisos salen del servidor mismo; la descripción y los
 * esquemas de entrada, del catálogo (que usa los mismos esquemas que validan cada petición). Así no puede quedar desactualizada.
 */
export function buildOpenApi(routes: RegisteredRoute[]): ApiDocsResult {
  const paths: Record<string, Record<string, unknown>> = {};
  const missing: string[] = [];
  const unprotected: string[] = [];
  const seen = new Set<string>();

  for (const route of routes) {
    if (!route.url.startsWith("/api/") || route.method === "HEAD" || route.method === "OPTIONS") continue;
    const key = `${route.method} ${route.url}`;
    seen.add(key);
    const doc = ROUTE_DOCS[key];
    if (!doc) {
      missing.push(key);
      continue;
    }
    const access = accessOf(route.preHandler);
    if (!access && !doc.public) {
      unprotected.push(key);
    }

    const parameters: Array<Record<string, unknown>> = [...route.url.matchAll(/:(\w+)/g)].map((match) => ({
      name: match[1],
      in: "path",
      required: true,
      schema: { type: "string" },
    }));
    if (doc.query) {
      const query = jsonSchemaOf(doc.query);
      for (const [name, schema] of Object.entries(query.properties ?? {})) {
        parameters.push({ name, in: "query", required: (query.required ?? []).includes(name), schema });
      }
    }

    let description = "Pública: no requiere sesión.";
    if (access?.apiKey) {
      description = "Requiere una clave de API de solo lectura: cabecera `Authorization: Bearer cs_live_…` (el dueño la crea en Configuración). Cada clave tiene su propio límite de 60 peticiones por minuto.";
    } else if (access) {
      description = access.permission ? `Requiere sesión y el permiso \`${access.permission}\`.` : "Requiere sesión (cualquier rol).";
    }
    const operation: Record<string, unknown> = {
      tags: [doc.tag],
      summary: doc.summary,
      description,
      operationId: key.replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_|_$/g, ""),
      parameters,
      security: access?.apiKey ? [{ apiKey: [] }] : access ? [{ session: [] }] : [],
      responses: {
        "2XX": doc.produces ? { description: "Correcto", content: { [doc.produces]: {} } } : { description: "Correcto", content: { "application/json": {} } },
        "400": errorResponse("Datos con formato inválido"),
        ...(access?.apiKey
          ? { "401": errorResponse("Falta la clave de API, o es inválida o fue revocada") }
          : access
            ? { "401": errorResponse("Sin sesión o sesión vencida"), "403": errorResponse("Sin permiso para esto") }
            : {}),
        "404": errorResponse("No existe (o es de otro negocio)"),
        "409": errorResponse("Conflicto con el estado actual"),
        "422": errorResponse("Regla de negocio no cumplida (el mensaje dice cuál)"),
        "429": errorResponse("Demasiadas solicitudes"),
      },
    };
    if (access?.permission) operation["x-permission"] = access.permission;
    if (doc.body) {
      operation.requestBody = { required: true, content: { "application/json": { schema: jsonSchemaOf(doc.body) } } };
    }
    const path = route.url.replace(/:(\w+)/g, "{$1}");
    paths[path] = { ...paths[path], [route.method.toLowerCase()]: operation };
  }

  const spec = {
    openapi: "3.1.0",
    info: {
      title: "API de CrediSmart",
      version: "1.0.0",
      description:
        "API del sistema del prestamista y del mercado de ofertas. La sesión viaja en una cookie HttpOnly (`cs_session`) que se obtiene con `POST /api/v1/auth/login`. Otros sistemas leen datos con una clave de API (`Authorization: Bearer cs_live_…`) en las rutas `/api/v1/integration/*`. Los montos van en centavos enteros y las tasas en puntos básicos. Las listas aceptan `limit` (25 por omisión, hasta 100) y `offset` y responden con `page: { total, limit, offset }`.",
    },
    servers: [{ url: "/" }],
    tags: [...new Set(Object.values(ROUTE_DOCS).map((doc) => doc.tag))].map((name) => ({ name })),
    paths: Object.fromEntries(Object.entries(paths).sort(([first], [second]) => first.localeCompare(second))),
    components: {
      securitySchemes: {
        session: { type: "apiKey", in: "cookie", name: "cs_session" },
        apiKey: { type: "http", scheme: "bearer", description: "Clave de API de solo lectura (`cs_live_…`) que el dueño crea en Configuración." },
      },
      schemas: {
        Error: {
          type: "object",
          properties: {
            error: {
              type: "object",
              properties: { code: { type: "string" }, message: { type: "string", description: "En español, para mostrar a la persona" }, details: {} },
              required: ["code", "message"],
            },
          },
          required: ["error"],
        },
      },
    },
  };
  const stale = Object.keys(ROUTE_DOCS).filter((key) => !seen.has(key));
  return { spec, missing, unprotected, stale };
}
