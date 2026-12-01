import { INTERVIEW_ITEMS, type InterviewChecklistView, type InterviewItemKey } from "@app/contracts";
import { NotFoundError, ValidationError } from "../../../shared/application/errors";
import type { Clock, RequestContext, UnitOfWork } from "../../../shared/application/ports";
import type { Repositories } from "../../../shared/application/repositories";

const VALID_KEYS = new Set<string>(INTERVIEW_ITEMS.map((item) => item.key));

function viewOf(submissionId: string, saved: { checked: string[]; updatedOn: string } | null): InterviewChecklistView {
  const checked = new Set(saved?.checked ?? []);
  return {
    submissionId,
    items: INTERVIEW_ITEMS.map((item) => ({ key: item.key, label: item.label, checked: checked.has(item.key) })),
    checkedCount: INTERVIEW_ITEMS.filter((item) => checked.has(item.key)).length,
    totalCount: INTERVIEW_ITEMS.length,
    updatedOn: saved?.updatedOn ?? null,
  };
}

/** Lista de verificación de la entrevista: ayuda a no olvidar nada antes de decidir. No decide por nadie. */
export class InterviewChecklist {
  constructor(private readonly deps: { unitOfWork: UnitOfWork<Repositories>; clock: Clock }) {}

  async get(context: RequestContext, submissionId: string): Promise<InterviewChecklistView> {
    return this.deps.unitOfWork.run(async (repositories) => {
      await this.requireSubmission(repositories, context, submissionId);
      return viewOf(submissionId, await repositories.interviewChecklists.find(context.organizationId, submissionId));
    });
  }

  async save(context: RequestContext, submissionId: string, checked: readonly InterviewItemKey[]): Promise<InterviewChecklistView> {
    if (checked.some((key) => !VALID_KEYS.has(key))) {
      throw new ValidationError("Hay un punto de la entrevista que no existe");
    }
    const unique = [...new Set(checked)];
    return this.deps.unitOfWork.run(async (repositories) => {
      await this.requireSubmission(repositories, context, submissionId);
      await repositories.interviewChecklists.save(context.organizationId, submissionId, unique, context.actorId);
      await repositories.audit.record({
        organizationId: context.organizationId,
        actorId: context.actorId,
        action: "INTERVIEW_CHECKLIST_UPDATED",
        entity: "prescreening_submission",
        entityId: submissionId,
        on: this.deps.clock.today(),
        details: { checked: unique.length, total: INTERVIEW_ITEMS.length },
      });
      return viewOf(submissionId, await repositories.interviewChecklists.find(context.organizationId, submissionId));
    });
  }

  private async requireSubmission(repositories: Repositories, context: RequestContext, submissionId: string): Promise<void> {
    if (!(await repositories.prescreening.findSubmission(context.organizationId, submissionId))) {
      throw new NotFoundError("Solicitud", submissionId);
    }
  }
}
