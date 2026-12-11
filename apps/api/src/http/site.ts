/**
 * Qué direcciones del navegador existen en la aplicación web. La pantalla es de una sola página, pero el servidor debe
 * distinguir las rutas reales de las inventadas: una dirección que no existe responde 404 (no la pantalla principal con
 * código 200), y las pantallas privadas no se entregan a quien no tiene sesión (se le manda al inicio de sesión).
 */

/** Pantallas que cualquiera puede abrir sin iniciar sesión. */
const PUBLIC_ROUTES = ["/", "/login", "/privacidad", "/planes", "/ranking", "/recuperar", "/restablecer"];
const PUBLIC_PREFIXES = ["/verificar", "/constancia", "/aplicar", "/prestamistas", "/l", "/credito"];

/** Pantallas que requieren una cuenta (personal o cliente del portal). */
const PRIVATE_PREFIXES = [
  "/clientes",
  "/prestamos",
  "/catalogo",
  "/planilla",
  "/precalificacion",
  "/pedidos",
  "/cobranza",
  "/pagos-reportados",
  "/contabilidad",
  "/importar",
  "/exportar",
  "/simulador",
  "/bitacora",
  "/usuarios",
  "/ruta",
  "/conciliacion",
  "/configuracion",
  "/portal",
  "/plataforma",
  "/mercado",
];

export type SiteRoute = "public" | "private" | "unknown";

function matchesPrefix(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`);
}

/** Quita las barras del final («/login//» → «/login»). Un recorrido simple en lugar de una expresión regular, que puede volverse lenta. */
function withoutTrailingSlashes(path: string): string {
  let end = path.length;
  while (end > 0 && path[end - 1] === "/") {
    end -= 1;
  }
  return path.slice(0, end);
}

/** Clasifica una dirección (solo la ruta, sin los parámetros después del «?»). */
export function classifySiteRoute(rawUrl: string): SiteRoute {
  const path = withoutTrailingSlashes(rawUrl.split("?")[0] ?? "/") || "/";
  if (PUBLIC_ROUTES.includes(path) || PUBLIC_PREFIXES.some((prefix) => matchesPrefix(path, prefix))) {
    return "public";
  }
  if (PRIVATE_PREFIXES.some((prefix) => matchesPrefix(path, prefix))) {
    return "private";
  }
  return "unknown";
}

/** Una dirección con extensión (/robots.txt, /imagen.png) pide un archivo, no una pantalla: si no existe, es un 404 de verdad. */
export function looksLikeFile(rawUrl: string): boolean {
  const path = rawUrl.split("?")[0] ?? "";
  const last = path.split("/").pop() ?? "";
  return /\.[a-z0-9]{1,8}$/i.test(last);
}
