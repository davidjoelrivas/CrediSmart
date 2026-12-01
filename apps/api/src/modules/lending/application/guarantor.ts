import type { GuarantorView } from "@app/contracts";
import { ConflictError, NotFoundError, ValidationError } from "../../../shared/application/errors";
import type { Clock, IdGenerator, RequestContext, UnitOfWork } from "../../../shared/application/ports";
import type { Repositories } from "../../../shared/application/repositories";
import { cleanAddress, cleanName, cleanPhone, maskNationalId, normalizeNationalId } from "../../borrowers/domain/borrower";
import type { Guarantor } from "../domain/guarantor";

export function guarantorViewOf(guarantor: Guarantor): GuarantorView {
  return {
    id: guarantor.id,
    loanId: guarantor.loanId,
    fullName: guarantor.fullName,
    nationalIdMasked: maskNationalId(guarantor.nationalId),
    phone: guarantor.phone,
    address: guarantor.address,
    relationship: guarantor.relationship,
  };
}

export interface SetGuarantorInput {
  loanId: string;
  fullName: string;
  nationalId: string;
  phone: string;
  address?: string;
  relationship?: string;
}

/** El fiador de un préstamo: se registra o se reemplaza mientras el préstamo siga vigente, y queda en la bitácora. */
export class GuarantorService {
  constructor(private readonly deps: { unitOfWork: UnitOfWork<Repositories>; clock: Clock; ids: IdGenerator }) {}

  async set(context: RequestContext, input: SetGuarantorInput): Promise<GuarantorView> {
    const fullName = cleanName(input.fullName);
    const nationalId = normalizeNationalId(input.nationalId);
    const phone = cleanPhone(input.phone);
    if (!phone) {
      throw new ValidationError("El fiador necesita un teléfono");
    }
    const address = cleanAddress(input.address);
    const relationship = input.relationship?.trim() || null;
    if (relationship && relationship.length > 60) {
      throw new ValidationError("La relación no puede pasar de 60 caracteres");
    }

    return this.deps.unitOfWork.run(async (repositories) => {
      const loan = await repositories.loans.findById(context.organizationId, input.loanId);
      if (!loan) {
        throw new NotFoundError("Préstamo", input.loanId);
      }
      if (loan.status !== "PENDING_SIGNATURE" && loan.status !== "ACTIVE") {
        throw new ConflictError(`El préstamo ${loan.code} ya no admite cambios de fiador`);
      }
      const borrower = await repositories.borrowers.findById(context.organizationId, loan.borrowerId);
      if (borrower && borrower.nationalId === nationalId) {
        throw new ValidationError("El fiador no puede ser el mismo cliente");
      }
      const existing = await repositories.guarantors.findByLoan(context.organizationId, loan.id);
      const guarantor: Guarantor = {
        id: existing?.id ?? this.deps.ids.newId(),
        organizationId: context.organizationId,
        loanId: loan.id,
        fullName,
        nationalId,
        phone,
        address,
        relationship,
      };
      await repositories.guarantors.save(guarantor);
      await repositories.audit.record({
        organizationId: context.organizationId,
        actorId: context.actorId,
        action: existing ? "GUARANTOR_REPLACED" : "GUARANTOR_ADDED",
        entity: "loan",
        entityId: loan.id,
        on: this.deps.clock.today(),
        details: { code: loan.code, guarantorName: fullName },
      });
      return guarantorViewOf(guarantor);
    });
  }

  async remove(context: RequestContext, loanId: string): Promise<void> {
    await this.deps.unitOfWork.run(async (repositories) => {
      const loan = await repositories.loans.findById(context.organizationId, loanId);
      if (!loan) {
        throw new NotFoundError("Préstamo", loanId);
      }
      const existing = await repositories.guarantors.findByLoan(context.organizationId, loanId);
      if (!existing) {
        return;
      }
      if (loan.status !== "PENDING_SIGNATURE" && loan.status !== "ACTIVE") {
        throw new ConflictError(`El préstamo ${loan.code} ya no admite cambios de fiador`);
      }
      await repositories.guarantors.remove(context.organizationId, loanId);
      await repositories.audit.record({
        organizationId: context.organizationId,
        actorId: context.actorId,
        action: "GUARANTOR_REMOVED",
        entity: "loan",
        entityId: loanId,
        on: this.deps.clock.today(),
        details: { code: loan.code, guarantorName: existing.fullName },
      });
    });
  }
}

export class GuarantorQueries {
  constructor(private readonly deps: { repositories: Repositories }) {}

  /** El fiador del préstamo, o null si no tiene. */
  async forLoan(context: RequestContext, loanId: string): Promise<GuarantorView | null> {
    const { repositories } = this.deps;
    if (!(await repositories.loans.findById(context.organizationId, loanId))) {
      throw new NotFoundError("Préstamo", loanId);
    }
    const guarantor = await repositories.guarantors.findByLoan(context.organizationId, loanId);
    return guarantor ? guarantorViewOf(guarantor) : null;
  }
}
