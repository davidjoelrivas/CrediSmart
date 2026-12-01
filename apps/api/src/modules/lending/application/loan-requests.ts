import { daysOverdue, Money } from "@app/domain";
import type { LoanRequestView } from "@app/contracts";
import { ConflictError, NotFoundError, ValidationError } from "../../../shared/application/errors";
import type { Clock, IdGenerator, RequestContext, UnitOfWork } from "../../../shared/application/ports";
import type { Repositories } from "../../../shared/application/repositories";
import {
  MAX_PENDING_REQUESTS,
  MAX_REQUEST_CENTS,
  MAX_REQUEST_INSTALLMENTS,
  type LoanRequest,
  type LoanRequestStatus,
  type RequestFrequency,
} from "../domain/loan-request";
import { assertCanLend, lendingCapacity } from "./lending-capacity";
import { assessBorrowers } from "./risk-queries";

/** `withRisk` solo es verdadero para el personal: el cliente nunca recibe la guía de riesgo sobre sí mismo. */
async function viewsOf(repositories: Repositories, organizationId: string, requests: LoanRequest[], today: string, withRisk: boolean): Promise<LoanRequestView[]> {
  const loans = await repositories.loans.listByOrganization(organizationId);
  const names = await repositories.borrowers.namesByIds(organizationId, [...new Set(requests.map((request) => request.borrowerId))]);
  const phones = new Map<string, string | null>();
  for (const borrowerId of new Set(requests.map((request) => request.borrowerId))) {
    phones.set(borrowerId, (await repositories.borrowers.findById(organizationId, borrowerId))?.phone ?? null);
  }
  const risks = withRisk ? await assessBorrowers(repositories, organizationId, [...new Set(requests.map((request) => request.borrowerId))], today) : new Map<string, never>();
  return requests.map((request) => {
    const active = loans.filter((loan) => loan.borrowerId === request.borrowerId && loan.status === "ACTIVE");
    return {
      id: request.id,
      borrowerId: request.borrowerId,
      borrowerName: names.get(request.borrowerId) ?? "Cliente",
      borrowerPhone: phones.get(request.borrowerId) ?? null,
      amountCents: request.amount.toCents(),
      installments: request.installments,
      paymentFrequency: request.paymentFrequency,
      purpose: request.purpose,
      status: request.status,
      decisionNote: request.decisionNote,
      decidedOn: request.decidedOn,
      createdOn: request.createdOn,
      activeLoans: active.length,
      maxDaysOverdue: active.reduce((max, loan) => Math.max(max, daysOverdue(loan.balances, today)), 0),
      risk: risks.get(request.borrowerId) ?? null,
    };
  });
}

export interface RequestLoanInput {
  borrowerId: string;
  amount: Money;
  installments: number;
  paymentFrequency: RequestFrequency;
  purpose?: string;
}

/**
 * El cliente pide un préstamo desde su portal. No se decide nada aquí: el pedido espera a que una persona lo revise.
 */
export class LoanRequests {
  constructor(private readonly deps: { unitOfWork: UnitOfWork<Repositories>; clock: Clock; ids: IdGenerator; requireFunds?: boolean }) {}

  async request(context: RequestContext, input: RequestLoanInput): Promise<LoanRequestView> {
    const cents = input.amount.toCents();
    if (cents <= 0 || cents > MAX_REQUEST_CENTS) {
      throw new ValidationError("El monto debe ser mayor que cero y razonable (hasta L 5,000,000)");
    }
    if (!Number.isInteger(input.installments) || input.installments < 1 || input.installments > MAX_REQUEST_INSTALLMENTS) {
      throw new ValidationError(`Las cuotas deben ser entre 1 y ${MAX_REQUEST_INSTALLMENTS}`);
    }
    const purpose = input.purpose?.trim() || null;
    if (purpose && purpose.length > 300) {
      throw new ValidationError("El motivo no puede pasar de 300 caracteres");
    }
    const today = this.deps.clock.today();

    return this.deps.unitOfWork.run(async (repositories) => {
      // Solo un cliente activo de esta organización puede pedir; para cualquier otro, el cliente "no existe".
      if ((await repositories.borrowers.statusOf(context.organizationId, input.borrowerId)) !== "ACTIVE") {
        throw new NotFoundError("Cliente", input.borrowerId);
      }
      // Un pedido por más de lo que el prestamista puede prestar no se tramita (sin mostrar sus cifras al cliente).
      if (this.deps.requireFunds ?? true) {
        assertCanLend(await lendingCapacity(repositories, context.organizationId), input.amount, "CLIENT");
      }
      const pending = await repositories.loanRequests.list(context.organizationId, { status: "PENDING", requestedBy: context.actorId });
      if (pending.length >= MAX_PENDING_REQUESTS) {
        throw new ConflictError(`Ya tienes ${MAX_PENDING_REQUESTS} pedidos esperando respuesta. Espera a que tu prestamista los revise`);
      }
      const request: LoanRequest = {
        id: this.deps.ids.newId(),
        organizationId: context.organizationId,
        borrowerId: input.borrowerId,
        requestedBy: context.actorId,
        amount: input.amount,
        installments: input.installments,
        paymentFrequency: input.paymentFrequency,
        purpose,
        status: "PENDING",
        decidedBy: null,
        decidedOn: null,
        decisionNote: null,
        createdOn: today,
      };
      await repositories.loanRequests.save(request);
      await repositories.audit.record({
        organizationId: context.organizationId,
        actorId: context.actorId,
        action: "LOAN_REQUESTED",
        entity: "loan_request",
        entityId: request.id,
        on: today,
        details: { amountCents: cents, installments: input.installments, paymentFrequency: input.paymentFrequency },
      });
      return (await viewsOf(repositories, context.organizationId, [request], today, false))[0]!;
    });
  }

  /** El cliente retira un pedido suyo que todavía no se ha revisado. */
  async cancel(context: RequestContext, id: string): Promise<void> {
    const today = this.deps.clock.today();
    await this.deps.unitOfWork.run(async (repositories) => {
      const request = await repositories.loanRequests.findById(context.organizationId, id);
      if (!request || request.requestedBy !== context.actorId) {
        throw new NotFoundError("Pedido de préstamo", id);
      }
      const closed = await repositories.loanRequests.closeIfPending(context.organizationId, id, { status: "CANCELLED", decidedBy: null, decidedOn: null, note: null });
      if (!closed) {
        throw new ConflictError("Ese pedido ya fue revisado y no se puede retirar");
      }
      await repositories.audit.record({
        organizationId: context.organizationId,
        actorId: context.actorId,
        action: "LOAN_REQUEST_CANCELLED",
        entity: "loan_request",
        entityId: id,
        on: today,
        details: {},
      });
    });
  }

  /** Una persona decide: aprobar (para seguir con el préstamo) o rechazar (con motivo, que el cliente puede leer). */
  async decide(context: RequestContext, input: { id: string; decision: "APPROVE" | "REJECT"; note?: string }): Promise<LoanRequestView> {
    const today = this.deps.clock.today();
    const note = input.note?.trim() || null;
    if (input.decision === "REJECT" && (!note || note.length < 3)) {
      throw new ValidationError("Para rechazar un pedido escribe el motivo; el cliente lo podrá leer");
    }
    return this.deps.unitOfWork.run(async (repositories) => {
      const request = await repositories.loanRequests.findById(context.organizationId, input.id);
      if (!request) {
        throw new NotFoundError("Pedido de préstamo", input.id);
      }
      // Dar el visto bueno también exige que el monto quepa hoy en el capital disponible.
      if (input.decision === "APPROVE" && (this.deps.requireFunds ?? true)) {
        assertCanLend(await lendingCapacity(repositories, context.organizationId), request.amount, "STAFF");
      }
      const status: LoanRequestStatus = input.decision === "APPROVE" ? "APPROVED" : "REJECTED";
      const closed = await repositories.loanRequests.closeIfPending(context.organizationId, input.id, { status, decidedBy: context.actorId, decidedOn: today, note });
      if (!closed) {
        throw new ConflictError("Ese pedido ya fue revisado");
      }
      await repositories.audit.record({
        organizationId: context.organizationId,
        actorId: context.actorId,
        action: "LOAN_REQUEST_DECIDED",
        entity: "loan_request",
        entityId: input.id,
        on: today,
        details: { decision: status, amountCents: request.amount.toCents() },
      });
      const updated = (await repositories.loanRequests.findById(context.organizationId, input.id))!;
      return (await viewsOf(repositories, context.organizationId, [updated], today, true))[0]!;
    });
  }
}

export class LoanRequestQueries {
  constructor(private readonly deps: { repositories: Repositories; clock: Clock }) {}

  /** Los pedidos de quien consulta (su portal). */
  async mine(context: RequestContext): Promise<LoanRequestView[]> {
    const requests = await this.deps.repositories.loanRequests.list(context.organizationId, { requestedBy: context.actorId });
    return viewsOf(this.deps.repositories, context.organizationId, requests, this.deps.clock.today(), false);
  }

  async forStaff(context: RequestContext, filter: { status?: LoanRequestStatus } = {}): Promise<LoanRequestView[]> {
    const requests = await this.deps.repositories.loanRequests.list(context.organizationId, filter);
    return viewsOf(this.deps.repositories, context.organizationId, requests, this.deps.clock.today(), true);
  }
}
