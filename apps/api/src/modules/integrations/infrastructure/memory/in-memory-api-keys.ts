import type { ApiKeyRepository } from "../../application/ports";
import type { ApiKey } from "../../domain/api-key";

const FIVE_MINUTES = 5 * 60 * 1000;

/** Las claves de API en memoria, para pruebas. Se comporta igual que la de PostgreSQL. */
export class InMemoryApiKeyRepository implements ApiKeyRepository {
  private readonly keys = new Map<string, ApiKey>();

  async add(key: ApiKey): Promise<void> {
    if ([...this.keys.values()].some((existing) => existing.hash === key.hash)) {
      throw new Error("La clave ya existe");
    }
    this.keys.set(key.id, { ...key });
  }

  async list(organizationId: string): Promise<ApiKey[]> {
    return [...this.keys.values()]
      .filter((key) => key.organizationId === organizationId)
      .map((key) => ({ ...key }))
      .reverse();
  }

  async findById(organizationId: string, id: string): Promise<ApiKey | null> {
    const key = this.keys.get(id);
    return key && key.organizationId === organizationId ? { ...key } : null;
  }

  async findByHash(hash: string): Promise<ApiKey | null> {
    const key = [...this.keys.values()].find((candidate) => candidate.hash === hash);
    return key ? { ...key } : null;
  }

  async countActive(organizationId: string): Promise<number> {
    return [...this.keys.values()].filter((key) => key.organizationId === organizationId && !key.revokedAt).length;
  }

  async revoke(organizationId: string, id: string, revokedBy: string, at: Date): Promise<boolean> {
    const key = this.keys.get(id);
    if (!key || key.organizationId !== organizationId || key.revokedAt) {
      return false;
    }
    key.revokedAt = at;
    key.revokedBy = revokedBy;
    return true;
  }

  async touch(id: string, at: Date): Promise<void> {
    const key = this.keys.get(id);
    if (key && (!key.lastUsedAt || at.getTime() - key.lastUsedAt.getTime() > FIVE_MINUTES)) {
      key.lastUsedAt = at;
    }
  }
}
