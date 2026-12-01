import type { BorrowerReferenceView } from "@app/contracts";
import { ConflictError, NotFoundError, ValidationError } from "../../../shared/application/errors";
import type { Clock, IdGenerator, RequestContext, UnitOfWork } from "../../../shared/application/ports";
import type { Repositories } from "../../../shared/application/repositories";
import { cleanName, cleanPhone } from "../domain/borrower";
import type { BorrowerReference } from "../domain/reference";

const MAX_REFERENCES = 5;

function viewOf(reference: BorrowerReference): BorrowerReferenceView {
  return { id: reference.id, fullName: reference.fullName, phone: reference.phone, relationship: reference.relationship };
}

export interface AddReferenceInput {
  borrowerId: string;
  fullName: string;
  phone: string;
  relationship?: string;
}

/** Referencias personales de un cliente: se agregan y se quitan; cada cambio queda en la bitácora. */
export class BorrowerReferences {
  constructor(private readonly deps: { unitOfWork: UnitOfWork<Repositories>; clock: Clock; ids: IdGenerator }) {}

  async add(context: RequestContext, input: AddReferenceInput): Promise<BorrowerReferenceView> {
    const fullName = cleanName(input.fullName);
    const phone = cleanPhone(input.phone);
    if (!phone) {
      throw new ValidationError("La referencia necesita un teléfono para poder llamarla");
    }
    const relationship = input.relationship?.trim() || null;
    if (relationship && relationship.length > 60) {
      throw new ValidationError("La relación no puede pasar de 60 caracteres");
    }

    return this.deps.unitOfWork.run(async (repositories) => {
      if ((await repositories.borrowers.statusOf(context.organizationId, input.borrowerId)) === null) {
        throw new NotFoundError("Cliente", input.borrowerId);
      }
      const existing = await repositories.references.listByBorrower(context.organizationId, input.borrowerId);
      if (existing.length >= MAX_REFERENCES) {
        throw new ConflictError(`Un cliente puede tener hasta ${MAX_REFERENCES} referencias`);
      }
      if (existing.some((item) => item.phone === phone)) {
        throw new ConflictError("Ya hay una referencia con ese teléfono");
      }
      const reference: BorrowerReference = {
        id: this.deps.ids.newId(),
        organizationId: context.organizationId,
        borrowerId: input.borrowerId,
        fullName,
        phone,
        relationship,
      };
      await repositories.references.save(reference);
      await repositories.audit.record({
        organizationId: context.organizationId,
        actorId: context.actorId,
        action: "BORROWER_REFERENCE_ADDED",
        entity: "borrower",
        entityId: input.borrowerId,
        on: this.deps.clock.today(),
        details: { referenceName: fullName },
      });
      return viewOf(reference);
    });
  }

  async remove(context: RequestContext, borrowerId: string, referenceId: string): Promise<void> {
    await this.deps.unitOfWork.run(async (repositories) => {
      const reference = (await repositories.references.listByBorrower(context.organizationId, borrowerId)).find((item) => item.id === referenceId);
      if (!reference) {
        throw new NotFoundError("Referencia", referenceId);
      }
      await repositories.references.remove(context.organizationId, referenceId);
      await repositories.audit.record({
        organizationId: context.organizationId,
        actorId: context.actorId,
        action: "BORROWER_REFERENCE_REMOVED",
        entity: "borrower",
        entityId: borrowerId,
        on: this.deps.clock.today(),
        details: { referenceName: reference.fullName },
      });
    });
  }
}

export class ReferenceQueries {
  constructor(private readonly deps: { repositories: Repositories }) {}

  async forBorrower(context: RequestContext, borrowerId: string): Promise<BorrowerReferenceView[]> {
    const { repositories } = this.deps;
    if ((await repositories.borrowers.statusOf(context.organizationId, borrowerId)) === null) {
      throw new NotFoundError("Cliente", borrowerId);
    }
    return (await repositories.references.listByBorrower(context.organizationId, borrowerId)).map(viewOf);
  }
}
