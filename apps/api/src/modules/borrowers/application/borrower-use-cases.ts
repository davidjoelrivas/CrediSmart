import { ConflictError, NotFoundError, ValidationError } from "../../../shared/application/errors";
import type { Clock, IdGenerator, RequestContext, UnitOfWork } from "../../../shared/application/ports";
import type { Repositories } from "../../../shared/application/repositories";
import {
  cleanAddress,
  cleanEmployeeCode,
  cleanName,
  cleanPhone,
  normalizeNationalId,
  viewOf,
  type Borrower,
  type BorrowerStatus,
  type BorrowerView,
} from "../domain/borrower";

export interface CreateBorrowerInput {
  fullName: string;
  nationalId: string;
  phone?: string;
  address?: string;
  /** El cliente aceptó el aviso de privacidad (obligatorio para guardar sus datos). */
  privacyConsent: boolean;
  /** Quien lo registra es un cobrador: el cliente nace en su cartera. El dueño lo deja sin cobrador y lo asigna después. */
  collectorId?: string | null;
  /** Código de empleado (empresas que prestan a sus colaboradores). */
  employeeCode?: string;
}

const EMPLOYEE_CODE_TAKEN = (code: string) => `Ya tienes a alguien con el código de empleado «${code}».`;

/** Registra un cliente nuevo. El DNI no se puede repetir dentro de la organización. */
export class CreateBorrower {
  constructor(private readonly deps: { unitOfWork: UnitOfWork<Repositories>; clock: Clock; ids: IdGenerator }) {}

  async execute(context: RequestContext, input: CreateBorrowerInput): Promise<BorrowerView> {
    if (!input.privacyConsent) {
      throw new ValidationError("Se necesita el consentimiento del cliente para guardar sus datos");
    }
    const nationalId = normalizeNationalId(input.nationalId);
    const employeeCode = cleanEmployeeCode(input.employeeCode);
    const today = this.deps.clock.today();

    return this.deps.unitOfWork.run(async (repositories) => {
      if (await repositories.borrowers.findByNationalId(context.organizationId, nationalId)) {
        throw new ConflictError("Ya existe un cliente con ese DNI");
      }
      if (employeeCode && (await repositories.borrowers.employeeCodeTaken(context.organizationId, employeeCode, null))) {
        throw new ConflictError(EMPLOYEE_CODE_TAKEN(employeeCode));
      }
      const borrower: Borrower = {
        id: this.deps.ids.newId(),
        organizationId: context.organizationId,
        fullName: cleanName(input.fullName),
        nationalId,
        phone: cleanPhone(input.phone),
        address: cleanAddress(input.address),
        status: "ACTIVE",
        privacyConsentOn: today,
        createdOn: today,
        collectorId: input.collectorId ?? null,
        employeeCode,
      };
      await repositories.borrowers.save(borrower);
      await repositories.audit.record({
        organizationId: context.organizationId,
        actorId: context.actorId,
        action: "BORROWER_CREATED",
        entity: "borrower",
        entityId: borrower.id,
        on: today,
        details: { fullName: borrower.fullName },
      });
      return viewOf(borrower);
    });
  }
}

export interface UpdateBorrowerInput {
  borrowerId: string;
  fullName?: string;
  phone?: string | null;
  address?: string | null;
  status?: BorrowerStatus;
  employeeCode?: string | null;
}

/** Corrige datos de contacto o cambia el estado de un cliente. El DNI no se edita. */
export class UpdateBorrower {
  constructor(private readonly deps: { unitOfWork: UnitOfWork<Repositories>; clock: Clock }) {}

  async execute(context: RequestContext, input: UpdateBorrowerInput): Promise<BorrowerView> {
    const today = this.deps.clock.today();
    return this.deps.unitOfWork.run(async (repositories) => {
      const existing = await repositories.borrowers.findById(context.organizationId, input.borrowerId);
      if (!existing) {
        throw new NotFoundError("Cliente", input.borrowerId);
      }
      const updated: Borrower = {
        ...existing,
        fullName: input.fullName === undefined ? existing.fullName : cleanName(input.fullName),
        phone: input.phone === undefined ? existing.phone : cleanPhone(input.phone),
        address: input.address === undefined ? existing.address : cleanAddress(input.address),
        status: input.status ?? existing.status,
        employeeCode: input.employeeCode === undefined ? existing.employeeCode : cleanEmployeeCode(input.employeeCode),
      };
      if (
        updated.employeeCode &&
        updated.employeeCode !== existing.employeeCode &&
        (await repositories.borrowers.employeeCodeTaken(context.organizationId, updated.employeeCode, updated.id))
      ) {
        throw new ConflictError(EMPLOYEE_CODE_TAKEN(updated.employeeCode));
      }
      await repositories.borrowers.save(updated);
      await repositories.audit.record({
        organizationId: context.organizationId,
        actorId: context.actorId,
        action: "BORROWER_UPDATED",
        entity: "borrower",
        entityId: updated.id,
        on: today,
        details: { status: updated.status, ...(updated.employeeCode === existing.employeeCode ? {} : { employeeCode: updated.employeeCode }) },
      });
      return viewOf(updated);
    });
  }
}

/** Lecturas de clientes. */
export class BorrowerQueries {
  constructor(private readonly deps: { repositories: Repositories }) {}

  async get(context: RequestContext, borrowerId: string): Promise<BorrowerView> {
    const borrower = await this.deps.repositories.borrowers.findById(context.organizationId, borrowerId);
    if (!borrower) {
      throw new NotFoundError("Cliente", borrowerId);
    }
    return viewOf(borrower);
  }

  /** Busca por nombre o teléfono, o por DNI completo si el texto tiene 13 dígitos. */
  /** Cuántos clientes coinciden con la búsqueda (para paginar la lista). */
  async count(context: RequestContext, text?: string, collectorId?: string | null): Promise<number> {
    const trimmed = text?.trim() ?? "";
    if (/^[\d\s-]{13,17}$/.test(trimmed) && trimmed.replace(/[\s-]/g, "").length === 13) {
      return (await this.search(context, { text: trimmed, collectorId })).length;
    }
    return this.deps.repositories.borrowers.count(context.organizationId, trimmed === "" ? undefined : trimmed, collectorId);
  }

  async search(
    context: RequestContext,
    input: { text?: string; limit?: number; offset?: number; collectorId?: string | null },
  ): Promise<BorrowerView[]> {
    const text = input.text?.trim() ?? "";
    const limit = Math.min(Math.max(input.limit ?? 50, 1), 200);
    const offset = Math.max(input.offset ?? 0, 0);

    if (/^[\d\s-]{13,17}$/.test(text) && text.replace(/[\s-]/g, "").length === 13) {
      const found = await this.deps.repositories.borrowers.findByNationalId(
        context.organizationId,
        text.replace(/[\s-]/g, ""),
      );
      // Quien solo ve su cartera no encuentra por DNI a un cliente de otro.
      return found && (input.collectorId === undefined || found.collectorId === input.collectorId) ? [viewOf(found)] : [];
    }
    const borrowers = await this.deps.repositories.borrowers.search(context.organizationId, {
      text: text === "" ? undefined : text,
      collectorId: input.collectorId,
      limit,
      offset,
    });
    return borrowers.map(viewOf);
  }
}
