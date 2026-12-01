import type { SettingsView, UpdateSettingsRequest } from "@app/contracts";
import { NotFoundError, ValidationError } from "../../../shared/application/errors";
import type { Clock, RequestContext, UnitOfWork } from "../../../shared/application/ports";
import type { Repositories } from "../../../shared/application/repositories";
import { cleanAddress, cleanPhone } from "../../borrowers/domain/borrower";
import { normalizeRtn, type OrganizationSettings } from "../domain/settings";

function viewOf(settings: OrganizationSettings): SettingsView {
  return { ...settings };
}

/** Lee la configuración del negocio. Quien crea préstamos solo necesita los valores iniciales. */
export class SettingsQueries {
  constructor(private readonly deps: { repositories: Repositories }) {}

  async get(context: RequestContext): Promise<SettingsView> {
    const settings = await this.deps.repositories.organizations.getSettings(context.organizationId);
    if (!settings) {
      throw new NotFoundError("Organización", context.organizationId);
    }
    return viewOf(settings);
  }
}

/** El dueño cambia los datos de su negocio, el tope legal de la tasa y los valores iniciales de sus préstamos. */
export class UpdateSettings {
  constructor(private readonly deps: { unitOfWork: UnitOfWork<Repositories>; clock: Clock }) {}

  async execute(context: RequestContext, input: UpdateSettingsRequest): Promise<SettingsView> {
    const name = input.name.trim().replace(/\s+/g, " ");
    if (name.length < 3) {
      throw new ValidationError("El nombre del negocio debe tener al menos 3 letras");
    }
    const rtnText = input.rtn?.trim() ?? "";
    const rtn = rtnText === "" ? null : normalizeRtn(rtnText);
    if (rtnText !== "" && rtn === null) {
      throw new ValidationError("El RTN debe tener 14 dígitos (por ejemplo 0801-1990-123456)");
    }
    const phoneText = input.phone?.trim() ?? "";
    let phone: string | null = null;
    if (phoneText !== "") {
      try {
        phone = cleanPhone(phoneText);
      } catch {
        phone = null;
      }
      if (!phone) {
        throw new ValidationError("El teléfono debe tener 8 dígitos");
      }
    }
    const permitNumber = input.permitNumber?.trim() || null;
    const address = cleanAddress(input.address);

    return this.deps.unitOfWork.run(async (repositories) => {
      const current = await repositories.organizations.getSettings(context.organizationId);
      if (!current) {
        throw new NotFoundError("Organización", context.organizationId);
      }
      const next: OrganizationSettings = {
        name,
        rtn,
        permitNumber,
        address,
        phone,
        // Lo que no se envía se conserva: así un formulario parcial no borra el tope legal ni los valores iniciales.
        aprCapBp: input.aprCapBp === undefined ? current.aprCapBp : input.aprCapBp,
        loanDefaults: input.loanDefaults === undefined ? current.loanDefaults : input.loanDefaults,
        riskLimits: input.riskLimits === undefined ? current.riskLimits : input.riskLimits === null || (input.riskLimits.maxConcentrationBp === null && input.riskLimits.minLiquidityDays === null) ? null : input.riskLimits,
      };
      await repositories.organizations.saveSettings(context.organizationId, next);
      const changed = (Object.keys(next) as Array<keyof OrganizationSettings>).filter((key) => JSON.stringify(next[key]) !== JSON.stringify(current[key]));
      await repositories.audit.record({
        organizationId: context.organizationId,
        actorId: context.actorId,
        action: "SETTINGS_UPDATED",
        entity: "organization",
        entityId: context.organizationId,
        on: this.deps.clock.today(),
        details: {
          changed: changed.join(",") || "nada",
          ...(changed.includes("aprCapBp") ? { aprCapBp: next.aprCapBp } : {}),
        },
      });
      return viewOf(next);
    });
  }
}
