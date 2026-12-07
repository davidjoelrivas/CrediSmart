import type { AttachmentView } from "@app/contracts";
import { ConflictError, NotFoundError, ValidationError } from "../../../shared/application/errors";
import type { Clock, IdGenerator, RequestContext, UnitOfWork } from "../../../shared/application/ports";
import type { Repositories } from "../../../shared/application/repositories";
import {
  KINDS_BY_OWNER,
  MAX_ATTACHMENT_BYTES,
  safeFilename,
  sniffContentType,
  type Attachment,
  type AttachmentKind,
  type OwnerType,
  type StoredAttachment,
} from "../domain/attachment";

export function attachmentViewOf(attachment: Attachment): AttachmentView {
  return {
    id: attachment.id,
    kind: attachment.kind,
    filename: attachment.filename,
    contentType: attachment.contentType,
    sizeBytes: attachment.sizeBytes,
    uploadedOn: attachment.uploadedOn,
  };
}

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** Decodifica y valida el archivo: tamaño, formato real (por su contenido) y nombre seguro. */
export function decode(input: { filename: string; dataBase64: string }) {
  const data = input.dataBase64.replace(/\s+/g, "");
  if (!BASE64.test(data) || data.length % 4 !== 0) {
    throw new ValidationError("El archivo no llegó completo. Vuelve a elegirlo e inténtalo de nuevo");
  }
  const content = Buffer.from(data, "base64");
  if (content.length === 0) {
    throw new ValidationError("El archivo está vacío");
  }
  if (content.length > MAX_ATTACHMENT_BYTES) {
    throw new ValidationError("El archivo pesa más de 2 MB. Usa una foto más pequeña o un PDF más liviano");
  }
  const contentType = sniffContentType(content);
  if (!contentType) {
    throw new ValidationError("Solo se aceptan fotos JPG o PNG y archivos PDF");
  }
  return { content, contentType, filename: safeFilename(input.filename, contentType) };
}

export interface UploadInput {
  ownerType: OwnerType;
  ownerId: string;
  kind: AttachmentKind;
  filename: string;
  dataBase64: string;
}

/**
 * Archivos adjuntos: documentos del cliente, contrato firmado y comprobantes de pago. Se guardan en la base de datos;
 * quien llama (la capa HTTP) decide con qué permiso entra a cada tipo de dueño.
 */
export class Attachments {
  constructor(private readonly deps: { unitOfWork: UnitOfWork<Repositories>; clock: Clock; ids: IdGenerator }) {}

  /** El personal sube un documento de un cliente o el contrato firmado de un préstamo. */
  async uploadForStaff(context: RequestContext, input: UploadInput): Promise<AttachmentView> {
    if (input.ownerType === "PAYMENT_REPORT") {
      throw new ValidationError("Los comprobantes los sube el cliente desde su portal");
    }
    return this.store(context, input, async (repositories) => {
      const exists =
        input.ownerType === "BORROWER"
          ? (await repositories.borrowers.statusOf(context.organizationId, input.ownerId)) !== null
          : (await repositories.loans.findById(context.organizationId, input.ownerId)) !== null;
      if (!exists) {
        throw new NotFoundError(input.ownerType === "BORROWER" ? "Cliente" : "Préstamo", input.ownerId);
      }
    });
  }

  /** El cliente sube el comprobante de un pago que él mismo avisó y que aún no se revisa. */
  async uploadVoucher(context: RequestContext, reportId: string, file: { filename: string; dataBase64: string }): Promise<AttachmentView> {
    return this.store(context, { ownerType: "PAYMENT_REPORT", ownerId: reportId, kind: "VOUCHER", ...file }, async (repositories) => {
      const report = await repositories.paymentReports.findById(context.organizationId, reportId);
      // Un reporte de otra persona "no existe" para quien intenta adjuntarle algo.
      if (!report || report.reportedBy !== context.actorId) {
        throw new NotFoundError("Pago reportado", reportId);
      }
      if (report.status !== "PENDING") {
        throw new ConflictError("Ese aviso de pago ya fue revisado y no admite más archivos");
      }
    });
  }

  private async store(context: RequestContext, input: UploadInput, checkOwner: (repositories: Repositories) => Promise<void>): Promise<AttachmentView> {
    const rule = KINDS_BY_OWNER[input.ownerType];
    if (!(rule.kinds as readonly string[]).includes(input.kind)) {
      throw new ValidationError("Ese tipo de documento no corresponde aquí");
    }
    const file = decode(input);

    return this.deps.unitOfWork.run(async (repositories) => {
      await checkOwner(repositories);
      const existing = await repositories.attachments.listByOwner(context.organizationId, input.ownerType, input.ownerId);
      if (existing.length >= rule.max) {
        throw new ConflictError(`Ya hay ${rule.max} archivo(s) en este lugar; quita alguno antes de subir otro`);
      }
      const stored: StoredAttachment = {
        id: this.deps.ids.newId(),
        organizationId: context.organizationId,
        ownerType: input.ownerType,
        ownerId: input.ownerId,
        kind: input.kind,
        filename: file.filename,
        contentType: file.contentType,
        sizeBytes: file.content.length,
        uploadedBy: context.actorId,
        uploadedOn: this.deps.clock.today(),
        content: file.content,
      };
      await repositories.attachments.save(stored);
      await repositories.audit.record({
        organizationId: context.organizationId,
        actorId: context.actorId,
        action: "FILE_UPLOADED",
        entity: input.ownerType.toLowerCase(),
        entityId: input.ownerId,
        on: stored.uploadedOn,
        details: { kind: input.kind, sizeBytes: stored.sizeBytes },
      });
      const { content: _content, ...meta } = stored;
      return attachmentViewOf(meta);
    });
  }

  /** Quita un documento del cliente o un contrato firmado subido por error. Los comprobantes no se quitan. */
  async remove(context: RequestContext, id: string): Promise<void> {
    await this.deps.unitOfWork.run(async (repositories) => {
      const attachment = await repositories.attachments.findById(context.organizationId, id);
      if (!attachment) {
        throw new NotFoundError("Archivo", id);
      }
      if (attachment.ownerType === "PAYMENT_REPORT") {
        throw new ConflictError("Un comprobante de pago no se puede quitar");
      }
      await repositories.attachments.remove(context.organizationId, id);
      await repositories.audit.record({
        organizationId: context.organizationId,
        actorId: context.actorId,
        action: "FILE_REMOVED",
        entity: attachment.ownerType.toLowerCase(),
        entityId: attachment.ownerId,
        on: this.deps.clock.today(),
        details: { kind: attachment.kind, sizeBytes: attachment.sizeBytes },
      });
    });
  }
}

export interface DownloadedFile {
  ownerType: OwnerType;
  ownerId: string;
  filename: string;
  contentType: string;
  content: Buffer;
}

export class AttachmentQueries {
  constructor(private readonly deps: { repositories: Repositories }) {}

  async forOwner(context: RequestContext, ownerType: OwnerType, ownerId: string): Promise<AttachmentView[]> {
    return (await this.deps.repositories.attachments.listByOwner(context.organizationId, ownerType, ownerId)).map(attachmentViewOf);
  }

  /** Qué tipo de dueño tiene un archivo (para que la capa HTTP elija el permiso). Null si no existe. */
  async ownerTypeOf(context: RequestContext, id: string): Promise<OwnerType | null> {
    return (await this.deps.repositories.attachments.findById(context.organizationId, id))?.ownerType ?? null;
  }

  async download(context: RequestContext, id: string): Promise<DownloadedFile> {
    const file = await this.deps.repositories.attachments.findWithContent(context.organizationId, id);
    if (!file) {
      throw new NotFoundError("Archivo", id);
    }
    return { ownerType: file.ownerType, ownerId: file.ownerId, filename: file.filename, contentType: file.contentType, content: file.content };
  }

  /** El comprobante de un pago reportado, solo para quien lo reportó. */
  async voucherOfMyReport(context: RequestContext, reportId: string): Promise<DownloadedFile> {
    const { repositories } = this.deps;
    const report = await repositories.paymentReports.findById(context.organizationId, reportId);
    if (!report || report.reportedBy !== context.actorId) {
      throw new NotFoundError("Pago reportado", reportId);
    }
    const [voucher] = await repositories.attachments.listByOwner(context.organizationId, "PAYMENT_REPORT", reportId);
    if (!voucher) {
      throw new NotFoundError("Comprobante", reportId);
    }
    return this.download(context, voucher.id);
  }
}
