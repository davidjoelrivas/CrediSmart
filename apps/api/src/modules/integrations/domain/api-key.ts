import { createHash, randomBytes } from "node:crypto";

/** Todas las claves empiezan así: se reconocen a simple vista y los escáneres de secretos pueden detectarlas si alguien las pega por error. */
export const API_KEY_PREFIX = "cs_live_";
/** Cuántas claves activas puede tener un negocio a la vez (una por sistema conectado; más sería señal de descuido). */
export const MAX_ACTIVE_KEYS = 5;

export interface ApiKey {
  id: string;
  organizationId: string;
  /** Para qué sistema es («Contabilidad», «Hoja de cobros»). */
  name: string;
  /** El comienzo de la clave, solo para que el dueño reconozca cuál es cuál. */
  prefix: string;
  /** SHA-256 de la clave completa. La clave en sí nunca se guarda. */
  hash: string;
  createdBy: string;
  createdAt: Date;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
  revokedBy: string | null;
}

/** Una clave nueva: 8 caracteres fijos y 32 al azar (192 bits). Imposible de adivinar, por eso basta un resumen rápido para guardarla. */
export function generateApiKey(): string {
  return `${API_KEY_PREFIX}${randomBytes(24).toString("base64url")}`;
}

export const hashApiKey = (key: string): string => createHash("sha256").update(key).digest("hex");

export const prefixOf = (key: string): string => key.slice(0, API_KEY_PREFIX.length + 4);

const SHAPE = /^cs_live_[A-Za-z0-9_-]{32}$/;
export const looksLikeApiKey = (value: string): boolean => SHAPE.test(value);

/** La clave de la cabecera `Authorization: Bearer <clave>`, o null si no viene o no tiene la forma de una clave. */
export function keyFromHeader(header: string | string[] | undefined): string | null {
  if (typeof header !== "string") {
    return null;
  }
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return match && looksLikeApiKey(match[1]!) ? match[1]! : null;
}

/** Un instante como fecha del negocio (hora de Honduras). */
export function businessDay(instant: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Tegucigalpa", year: "numeric", month: "2-digit", day: "2-digit" }).format(instant);
}
