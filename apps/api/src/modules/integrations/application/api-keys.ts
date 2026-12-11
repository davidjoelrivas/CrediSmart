import type { ApiKeyView, CreatedApiKeyView } from "@app/contracts";
import type { AuditLog } from "../../audit/application/ports";
import { ConflictError, NotFoundError, UnauthorizedError, ValidationError } from "../../../shared/application/errors";
import type { Clock, IdGenerator, InstantClock, RequestContext } from "../../../shared/application/ports";
import { API_KEY_PREFIX, MAX_ACTIVE_KEYS, businessDay, generateApiKey, hashApiKey, looksLikeApiKey, prefixOf, type ApiKey } from "../domain/api-key";
import type { ApiKeyRepository } from "./ports";

/** Quién es la clave que hizo la petición: el negocio al que pertenece y la persona que la creó (a nombre de quien se leen los datos). */
export interface ApiKeyIdentity {
  organizationId: string;
  actorId: string;
  keyId: string;
  name: string;
}

export function apiKeyView(key: ApiKey): ApiKeyView {
  return {
    id: key.id,
    name: key.name,
    prefix: key.prefix,
    createdOn: businessDay(key.createdAt),
    lastUsedOn: key.lastUsedAt ? businessDay(key.lastUsedAt) : null,
    revokedOn: key.revokedAt ? businessDay(key.revokedAt) : null,
  };
}

/**
 * Las claves de API del negocio: el dueño crea una por cada sistema que quiera conectar, la ve una sola vez y puede revocarla cuando
 * quiera. Solo dan lectura. Crear y revocar queda en la bitácora; el uso se refleja en «último uso».
 */
export class ApiKeys {
  constructor(
    private readonly deps: {
      repository: ApiKeyRepository;
      /** Una clave de un negocio suspendido deja de funcionar, igual que sus sesiones. */
      organizationGate?: { isOrganizationActive(organizationId: string): Promise<boolean> };
      /** Con el módulo de API apagado, las claves del negocio dejan de funcionar (no se borran: vuelven si se enciende). */
      modules?: { disabledModulesOf(organizationId: string): Promise<readonly string[]> };
      audit: AuditLog;
      clock: Clock;
      instants: InstantClock;
      ids: IdGenerator;
    },
  ) {}

  async list(context: RequestContext): Promise<ApiKeyView[]> {
    return (await this.deps.repository.list(context.organizationId)).map(apiKeyView);
  }

  async create(context: RequestContext, name: string): Promise<CreatedApiKeyView> {
    const clean = name.trim().replace(/\s+/g, " ");
    if (clean.length < 2 || clean.length > 60) {
      throw new ValidationError("Ponle a la clave un nombre de 2 a 60 letras (por ejemplo, el sistema que la va a usar)");
    }
    if ((await this.deps.repository.countActive(context.organizationId)) >= MAX_ACTIVE_KEYS) {
      throw new ConflictError(`Ya tienes ${MAX_ACTIVE_KEYS} claves activas. Revoca una que ya no uses para crear otra.`);
    }
    const secret = generateApiKey();
    const key: ApiKey = {
      id: this.deps.ids.newId(),
      organizationId: context.organizationId,
      name: clean,
      prefix: prefixOf(secret),
      hash: hashApiKey(secret),
      createdBy: context.actorId,
      createdAt: this.deps.instants.now(),
      lastUsedAt: null,
      revokedAt: null,
      revokedBy: null,
    };
    await this.deps.repository.add(key);
    await this.record(context, "API_KEY_CREATED", key.id, { name: key.name, prefix: key.prefix });
    return { apiKey: apiKeyView(key), secret };
  }

  async revoke(context: RequestContext, id: string): Promise<ApiKeyView> {
    const key = await this.deps.repository.findById(context.organizationId, id);
    if (!key) {
      throw new NotFoundError("Clave de API", id);
    }
    if (await this.deps.repository.revoke(context.organizationId, id, context.actorId, this.deps.instants.now())) {
      await this.record(context, "API_KEY_REVOKED", id, { name: key.name, prefix: key.prefix });
    }
    return apiKeyView((await this.deps.repository.findById(context.organizationId, id)) ?? key);
  }

  /** Reconoce una clave. Toda falla responde igual: no se dice si la clave existe, está revocada o el negocio está suspendido. */
  async authenticate(secret: string | null): Promise<ApiKeyIdentity> {
    const rejected = new UnauthorizedError("Clave de API inválida o revocada. Envíala como «Authorization: Bearer cs_live_…».");
    if (!secret || !looksLikeApiKey(secret) || !secret.startsWith(API_KEY_PREFIX)) {
      throw rejected;
    }
    const key = await this.deps.repository.findByHash(hashApiKey(secret));
    if (!key || key.revokedAt) {
      throw rejected;
    }
    if (this.deps.organizationGate && !(await this.deps.organizationGate.isOrganizationActive(key.organizationId))) {
      throw rejected;
    }
    if (this.deps.modules && (await this.deps.modules.disabledModulesOf(key.organizationId)).includes("API")) {
      throw rejected;
    }
    // El último uso es información, no una condición: si no se puede anotar, la petición igual se atiende.
    await this.deps.repository.touch(key.id, this.deps.instants.now()).catch(() => undefined);
    return { organizationId: key.organizationId, actorId: key.createdBy, keyId: key.id, name: key.name };
  }

  private record(context: RequestContext, action: string, entityId: string, details: Record<string, string | number | null>): Promise<void> {
    return this.deps.audit.record({ organizationId: context.organizationId, actorId: context.actorId, action, entity: "api_key", entityId, on: this.deps.clock.today(), details });
  }
}
