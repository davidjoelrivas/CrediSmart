import type { ApiKey } from "../domain/api-key";

export interface ApiKeyRepository {
  add(key: ApiKey): Promise<void>;
  /** Todas las del negocio (activas y revocadas), de la más nueva a la más antigua. */
  list(organizationId: string): Promise<ApiKey[]>;
  findById(organizationId: string, id: string): Promise<ApiKey | null>;
  findByHash(hash: string): Promise<ApiKey | null>;
  countActive(organizationId: string): Promise<number>;
  /** Revoca la clave. Falso si ya estaba revocada. */
  revoke(organizationId: string, id: string, revokedBy: string, at: Date): Promise<boolean>;
  /** Anota el último uso. Para no escribir en cada petición, solo cambia si pasaron más de 5 minutos desde el anterior. */
  touch(id: string, at: Date): Promise<void>;
}
