export const MAX_ATTACHMENT_BYTES = 2 * 1024 * 1024;

export const OWNER_TYPES = ["BORROWER", "LOAN", "PAYMENT_REPORT"] as const;
export type OwnerType = (typeof OWNER_TYPES)[number];

/** Qué tipo de documento se puede adjuntar a cada cosa, y cuántos como máximo. */
export const KINDS_BY_OWNER = {
  BORROWER: { kinds: ["ID_FRONT", "ID_BACK", "PROOF_OF_ADDRESS", "OTHER"], max: 10 },
  LOAN: { kinds: ["SIGNED_CONTRACT"], max: 3 },
  PAYMENT_REPORT: { kinds: ["VOUCHER"], max: 1 },
} as const satisfies Record<OwnerType, { kinds: readonly string[]; max: number }>;

export type AttachmentKind = (typeof KINDS_BY_OWNER)[OwnerType]["kinds"][number];
export type ContentType = "application/pdf" | "image/jpeg" | "image/png";

export interface Attachment {
  id: string;
  organizationId: string;
  ownerType: OwnerType;
  ownerId: string;
  kind: AttachmentKind;
  filename: string;
  contentType: ContentType;
  sizeBytes: number;
  uploadedBy: string;
  /** Fecha en que se subió (AAAA-MM-DD, hora de Honduras). */
  uploadedOn: string;
}

export interface StoredAttachment extends Attachment {
  content: Buffer;
}

/** El tipo real del archivo según sus primeros bytes. Lo que declare el navegador no se usa nunca. */
export function sniffContentType(bytes: Uint8Array): ContentType | null {
  const startsWith = (...signature: number[]) => signature.every((byte, index) => bytes[index] === byte);
  if (startsWith(0x25, 0x50, 0x44, 0x46, 0x2d)) {
    return "application/pdf";
  }
  if (startsWith(0xff, 0xd8, 0xff)) {
    return "image/jpeg";
  }
  if (startsWith(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) {
    return "image/png";
  }
  return null;
}

/** Deja un nombre seguro para mostrar y para la cabecera de descarga: sin rutas, sin comillas y sin caracteres de control. */
export function safeFilename(name: string, contentType: ContentType): string {
  const extension = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" }[contentType];
  const base = name
    .replace(/[\\/]/g, " ")
    .replace(/[^\p{L}\p{N} ._()-]/gu, "")
    .replace(/\.{2,}/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "")
    .slice(0, 100);
  const stem = base.replace(/\.[A-Za-z0-9]{1,5}$/, "").trim();
  return `${stem || "archivo"}.${extension}`;
}
