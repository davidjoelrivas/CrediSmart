import { MODULE_INFO, MODULE_KEYS, PRICED_MODULES, moduleStates, type BillingModel, type BusinessProfileView, type BusinessType, type ModuleKey, type ModulePricesView, type ModuleStates, type PricedModule } from "@app/contracts";
import type { AuditLog } from "../../audit/application/ports";
import { ConflictError, NotFoundError, ValidationError } from "../../../shared/application/errors";
import type { Clock, InstantClock, RequestContext } from "../../../shared/application/ports";
import type { BrandingRepository, BusinessProfileRepository } from "./ports";

export interface ProfileNotifier {
  addNotifications(items: Array<{ userId: string; kind: string; title: string; body?: string | null; link?: string | null }>, at: Date): Promise<void>;
}

/**
 * El perfil del negocio: qué es (prestamista, casa comercial o empresa), su nombre comercial y qué módulos tiene encendidos
 * («Arma tu sistema»). Los módulos apagados quitan permisos en la API (ver `effectivePermissions`); aquí se guardan y se muestran.
 * Encender o apagar módulos y cambiar el tipo lo hace la plataforma (cambia lo que se cobra); el dueño ve su sistema y pide módulos.
 */
export class BusinessProfiles {
  constructor(
    private readonly deps: {
      repository: BusinessProfileRepository;
      branding: BrandingRepository;
      notifier: ProfileNotifier;
      audit: AuditLog;
      clock: Clock;
      instants: InstantClock;
    },
  ) {}

  /** Para la autenticación: los módulos apagados de un negocio. La plataforma no tiene módulos. */
  async disabledModulesOf(organizationId: string): Promise<ModuleKey[]> {
    const profile = await this.deps.repository.profile(organizationId);
    return profile && profile.kind === "LENDER" ? profile.disabledModules : [];
  }

  /** Lo que ve el personal del negocio (encabezado, palabras y «Mi sistema»). null para la plataforma. */
  async view(organizationId: string): Promise<BusinessProfileView | null> {
    const profile = await this.deps.repository.profile(organizationId);
    if (!profile || profile.kind !== "LENDER") {
      return null;
    }
    const brand = await this.deps.branding.get(organizationId);
    const branded = !profile.disabledModules.includes("BRANDING");
    return {
      name: profile.name,
      displayName: branded ? (brand?.displayName ?? null) : null,
      businessType: profile.businessType,
      slug: profile.slug,
      color: branded ? (brand?.color ?? null) : null,
      hasLogo: branded && Boolean(brand?.logo),
      modules: moduleStates(profile.disabledModules),
    };
  }

  /** El dueño cambia el nombre comercial que se ve en su panel, su portal y su entrada (requiere el módulo de marca propia). */
  async setDisplayName(context: RequestContext, displayName: string): Promise<BusinessProfileView> {
    const cleaned = displayName.trim();
    await this.deps.branding.saveDisplayName(context.organizationId, cleaned === "" ? null : cleaned);
    await this.record(context, "BUSINESS_NAME_CHANGED", context.organizationId, { displayName: cleaned === "" ? null : cleaned });
    return (await this.view(context.organizationId))!;
  }

  /** El dueño pide encender un módulo: se avisa a la plataforma, que lo enciende (y ajusta lo que se cobra). */
  async requestModule(context: RequestContext, module: ModuleKey): Promise<void> {
    const profile = await this.lender(context.organizationId);
    if (!profile.disabledModules.includes(module)) {
      throw new ConflictError("Ese módulo ya está encendido en tu sistema");
    }
    const admins = await this.deps.repository.platformAdminIds();
    await this.deps.notifier.addNotifications(
      admins.map((userId) => ({
        userId,
        kind: "MODULE_REQUESTED",
        title: `${profile.name} pide el módulo «${MODULE_INFO[module].label}»`,
        body: "Enciéndelo en Plataforma › Prestamistas › Módulos y ajusta su factura.",
        link: "/plataforma",
      })),
      this.deps.instants.now(),
    );
    await this.record(context, "MODULE_REQUESTED", context.organizationId, { module });
  }

  // ---------------------------------------------------------------------------------------------------------------------------
  // Plataforma
  // ---------------------------------------------------------------------------------------------------------------------------

  async setModules(context: RequestContext, organizationId: string, enabled: readonly ModuleKey[]): Promise<ModuleStates> {
    const profile = await this.lender(organizationId);
    const disabled = MODULE_KEYS.filter((key) => !enabled.includes(key));
    await this.deps.repository.saveDisabledModules(organizationId, disabled);
    const turnedOn = profile.disabledModules.filter((key) => !disabled.includes(key));
    const turnedOff = disabled.filter((key) => !profile.disabledModules.includes(key));
    if (turnedOn.length > 0 || turnedOff.length > 0) {
      await this.record(context, "LENDER_MODULES_CHANGED", organizationId, { on: turnedOn.join(", ") || null, off: turnedOff.join(", ") || null });
    }
    return moduleStates(disabled);
  }

  async setBusinessType(context: RequestContext, organizationId: string, businessType: BusinessType): Promise<void> {
    const profile = await this.lender(organizationId);
    if (profile.businessType === businessType) {
      return;
    }
    await this.deps.repository.saveBusinessType(organizationId, businessType);
    await this.record(context, "LENDER_BUSINESS_TYPE_CHANGED", organizationId, { from: profile.businessType, to: businessType });
  }

  /** La plataforma decide cómo se le cobra a un negocio: por el precio de su plan o por núcleo y módulos (ADR 0017). */
  async setBillingModel(context: RequestContext, organizationId: string, billingModel: BillingModel): Promise<void> {
    const profile = await this.lender(organizationId);
    if (profile.billingModel === billingModel) {
      return;
    }
    await this.deps.repository.saveBillingModel(organizationId, billingModel);
    await this.record(context, "LENDER_BILLING_MODEL_CHANGED", organizationId, { from: profile.billingModel, to: billingModel });
  }

  async prices(): Promise<ModulePricesView> {
    const saved = await this.deps.repository.modulePrices();
    return Object.fromEntries(PRICED_MODULES.map((key) => [key, saved[key] ?? null])) as ModulePricesView;
  }

  async setPrice(context: RequestContext, module: PricedModule, priceCents: number | null): Promise<ModulePricesView> {
    if (priceCents !== null && (!Number.isInteger(priceCents) || priceCents < 0)) {
      throw new ValidationError("El precio debe ser un monto en centavos, sin negativos");
    }
    await this.deps.repository.saveModulePrice(module, priceCents, context.actorId);
    await this.record(context, "MODULE_PRICE_CHANGED", context.organizationId, { module, priceCents });
    return this.prices();
  }

  private async lender(organizationId: string) {
    const profile = await this.deps.repository.profile(organizationId);
    if (!profile || profile.kind !== "LENDER") {
      throw new NotFoundError("Negocio", organizationId);
    }
    return profile;
  }

  private record(context: RequestContext, action: string, entityId: string, details: Record<string, string | number | null>): Promise<void> {
    return this.deps.audit.record({ organizationId: context.organizationId, actorId: context.actorId, action, entity: "organization", entityId, on: this.deps.clock.today(), details });
  }
}
