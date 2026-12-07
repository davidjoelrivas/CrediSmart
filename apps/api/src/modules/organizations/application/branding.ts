import type { BrandingView, PublicBrandView } from "@app/contracts";
import type { AuditLog } from "../../audit/application/ports";
import { decode } from "../../documents/application/attachments";
import { NotFoundError, ValidationError } from "../../../shared/application/errors";
import type { Clock, RequestContext } from "../../../shared/application/ports";
import { MAX_LOGO_BYTES, validateBrandColor } from "../domain/branding";
import type { BrandingRepository, OrganizationLogo } from "./ports";

/** Lo que usan los PDF: el color y el logo del prestamista, o nada. */
export interface PdfBrand {
  color: string | null;
  logo: OrganizationLogo | null;
}

/**
 * La marca del prestamista: el dueño sube su logo y elige el color de su negocio. Se ven en su entrada pública (/l/<dirección>), en el
 * inicio de sesión de esa dirección y en lo que imprime. Los cambios quedan en la bitácora.
 */
export class Branding {
  constructor(
    private readonly deps: {
      repository: BrandingRepository;
      /** Traduce la dirección corta de un prestamista a su negocio. */
      directory: { idBySlug(slug: string): Promise<string | null> };
      audit: AuditLog;
      clock: Clock;
    },
  ) {}

  async get(context: RequestContext): Promise<BrandingView> {
    const brand = await this.require(context.organizationId);
    return { color: brand.color, hasLogo: brand.logo !== null };
  }

  async setColor(context: RequestContext, color: string | null): Promise<BrandingView> {
    await this.require(context.organizationId);
    const normalized = color === null || color.trim() === "" ? null : validateBrandColor(color);
    await this.deps.repository.saveColor(context.organizationId, normalized);
    await this.record(context, "BRANDING_COLOR_CHANGED", { color: normalized });
    return this.get(context);
  }

  async uploadLogo(context: RequestContext, file: { filename: string; dataBase64: string }): Promise<BrandingView> {
    await this.require(context.organizationId);
    const { content, contentType } = decode(file);
    if (contentType !== "image/png" && contentType !== "image/jpeg") {
      throw new ValidationError("El logo debe ser una imagen PNG o JPG");
    }
    if (content.length > MAX_LOGO_BYTES) {
      throw new ValidationError("El logo pesa más de 256 KB. Usa una imagen más pequeña (con 400 píxeles de ancho basta)");
    }
    await this.deps.repository.saveLogo(context.organizationId, { contentType, content });
    await this.record(context, "BRANDING_LOGO_CHANGED", { sizeBytes: content.length });
    return this.get(context);
  }

  async removeLogo(context: RequestContext): Promise<BrandingView> {
    await this.require(context.organizationId);
    await this.deps.repository.saveLogo(context.organizationId, null);
    await this.record(context, "BRANDING_LOGO_REMOVED", {});
    return this.get(context);
  }

  async logo(organizationId: string): Promise<OrganizationLogo> {
    const brand = await this.require(organizationId);
    if (!brand.logo) {
      throw new NotFoundError("Logo", organizationId);
    }
    return brand.logo;
  }

  /** Para imprimir: nunca falla por la marca; sin ella, los PDF salen con los colores de CrediSmart. */
  async forPdf(organizationId: string): Promise<PdfBrand> {
    const brand = await this.deps.repository.get(organizationId);
    return { color: brand?.color ?? null, logo: brand?.logo ?? null };
  }

  /** Lo que ve cualquiera que abre la dirección de un prestamista. */
  async publicBySlug(slug: string): Promise<PublicBrandView & { organizationId: string }> {
    const organizationId = await this.deps.directory.idBySlug(slug.trim().toLowerCase());
    const brand = organizationId ? await this.deps.repository.get(organizationId) : null;
    if (!organizationId || !brand) {
      throw new NotFoundError("Prestamista", slug);
    }
    return { organizationId, name: brand.name, color: brand.color, hasLogo: brand.logo !== null };
  }

  private async require(organizationId: string) {
    const brand = await this.deps.repository.get(organizationId);
    if (!brand) {
      throw new NotFoundError("Organización", organizationId);
    }
    return brand;
  }

  private record(context: RequestContext, action: string, details: Record<string, string | number | null>): Promise<void> {
    return this.deps.audit.record({ organizationId: context.organizationId, actorId: context.actorId, action, entity: "organization", entityId: context.organizationId, on: this.deps.clock.today(), details });
  }
}
