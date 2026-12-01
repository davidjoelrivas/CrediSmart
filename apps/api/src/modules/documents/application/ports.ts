import type { Attachment, OwnerType, StoredAttachment } from "../domain/attachment";

export interface AttachmentRepository {
  save(attachment: StoredAttachment): Promise<void>;
  /** Solo los datos, sin el contenido. */
  findById(organizationId: string, id: string): Promise<Attachment | null>;
  findWithContent(organizationId: string, id: string): Promise<StoredAttachment | null>;
  listByOwner(organizationId: string, ownerType: OwnerType, ownerId: string): Promise<Attachment[]>;
  /** Los adjuntos de varios dueños a la vez (para no consultar uno por uno). */
  listByOwners(organizationId: string, ownerType: OwnerType, ownerIds: readonly string[]): Promise<Attachment[]>;
  remove(organizationId: string, id: string): Promise<void>;
}
