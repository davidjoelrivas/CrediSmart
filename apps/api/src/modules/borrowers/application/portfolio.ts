import { daysOverdue, Money, outstandingOf } from "@app/domain";
import type { CollectorResultsView, CollectorResultView } from "@app/contracts";
import { ConflictError, NotFoundError, ValidationError } from "../../../shared/application/errors";
import type { Clock, RequestContext, UnitOfWork } from "../../../shared/application/ports";
import type { Repositories } from "../../../shared/application/repositories";
import type { AuthenticatedUser } from "../../identity/application/authenticate-session";
import type { UserRepository } from "../../identity/application/ports";

/** Cuántos clientes se pueden asignar en una sola operación. */
export const MAX_ASSIGNMENT = 500;

type Actor = Pick<AuthenticatedUser, "userId" | "organizationId" | "role">;

/**
 * La cartera de cada cobrador: un cobrador ve y toca solo los clientes que el dueño le asignó (y sus préstamos, cobros, contactos,
 * recibos y archivos). Lo demás «no existe» para él (404), igual que lo de otro negocio. El dueño, el contador y los demás roles
 * ven todo. Un cliente sin cobrador lo ve solo quien ve todo.
 */
export class PortfolioAccess {
  constructor(private readonly deps: { repositories: Repositories }) {}

  /** El cobrador cuya cartera es lo único que esta persona puede ver; `undefined` si ve todo. */
  scopeOf(actor: Pick<Actor, "userId" | "role">): string | undefined {
    return actor.role === "COLLECTOR" ? actor.userId : undefined;
  }

  /** Los clientes que esta persona puede ver; `undefined` si ve todos. */
  async visibleBorrowerIds(actor: Actor): Promise<ReadonlySet<string> | undefined> {
    const collectorId = this.scopeOf(actor);
    if (!collectorId) {
      return undefined;
    }
    const assignments = await this.deps.repositories.borrowers.collectorAssignments(actor.organizationId);
    return new Set([...assignments].filter(([, assignedTo]) => assignedTo === collectorId).map(([borrowerId]) => borrowerId));
  }

  async requireBorrower(actor: Actor, borrowerId: string): Promise<void> {
    if (!this.scopeOf(actor)) {
      return;
    }
    const borrower = await this.deps.repositories.borrowers.findById(actor.organizationId, borrowerId);
    // Si no existe, que lo diga la operación misma (404); si existe y no es suyo, «no existe» para él.
    if (borrower && borrower.collectorId !== actor.userId) {
      throw new NotFoundError("Cliente", borrowerId);
    }
  }

  async requireLoan(actor: Actor, loanId: string): Promise<void> {
    if (!this.scopeOf(actor)) {
      return;
    }
    const loan = await this.deps.repositories.loans.findById(actor.organizationId, loanId);
    if (loan && (await this.isOutsidePortfolio(actor, loan.borrowerId))) {
      throw new NotFoundError("Préstamo", loanId);
    }
  }

  async requirePayment(actor: Actor, paymentId: string): Promise<void> {
    if (!this.scopeOf(actor)) {
      return;
    }
    const payment = await this.deps.repositories.payments.findById(actor.organizationId, paymentId);
    if (payment) {
      const loan = await this.deps.repositories.loans.findById(actor.organizationId, payment.loanId);
      if (loan && (await this.isOutsidePortfolio(actor, loan.borrowerId))) {
        throw new NotFoundError("Pago", paymentId);
      }
    }
  }

  async requirePaymentReport(actor: Actor, reportId: string): Promise<void> {
    if (!this.scopeOf(actor)) {
      return;
    }
    const report = await this.deps.repositories.paymentReports.findById(actor.organizationId, reportId);
    if (report) {
      const loan = await this.deps.repositories.loans.findById(actor.organizationId, report.loanId);
      if (loan && (await this.isOutsidePortfolio(actor, loan.borrowerId))) {
        throw new NotFoundError("Pago reportado", reportId);
      }
    }
  }

  /** Un archivo es de un cliente, de un préstamo o del comprobante de un pago reportado: se mide por el cliente. */
  async requireFile(actor: Actor, fileId: string): Promise<void> {
    if (!this.scopeOf(actor)) {
      return;
    }
    const file = await this.deps.repositories.attachments.findById(actor.organizationId, fileId);
    if (!file) {
      return;
    }
    try {
      if (file.ownerType === "BORROWER") await this.requireBorrower(actor, file.ownerId);
      else if (file.ownerType === "LOAN") await this.requireLoan(actor, file.ownerId);
      else await this.requirePaymentReport(actor, file.ownerId);
    } catch (error) {
      if (error instanceof NotFoundError) {
        throw new NotFoundError("Archivo", fileId);
      }
      throw error;
    }
  }

  /** De los préstamos de una lista, cuáles son de la cartera visible (los ids de préstamo que sí puede ver). */
  async visibleLoanIds(actor: Actor): Promise<ReadonlySet<string> | undefined> {
    const borrowers = await this.visibleBorrowerIds(actor);
    if (!borrowers) {
      return undefined;
    }
    const loans = await this.deps.repositories.loans.listByOrganization(actor.organizationId);
    return new Set(loans.filter((loan) => borrowers.has(loan.borrowerId)).map((loan) => loan.id));
  }

  private async isOutsidePortfolio(actor: Actor, borrowerId: string): Promise<boolean> {
    const borrower = await this.deps.repositories.borrowers.findById(actor.organizationId, borrowerId);
    return borrower?.collectorId !== actor.userId;
  }
}

/** El cobrador al que se asigna debe ser alguien activo del equipo con el rol de cobrador. */
async function requireActiveCollector(users: UserRepository, organizationId: string, collectorId: string) {
  const collector = await users.findById(collectorId);
  if (!collector || collector.organizationId !== organizationId || collector.role !== "COLLECTOR" || collector.status !== "ACTIVE") {
    throw new ValidationError("Elige a un cobrador activo de tu equipo");
  }
  return collector;
}

interface PortfolioDeps {
  unitOfWork: UnitOfWork<Repositories>;
  users: UserRepository;
  clock: Clock;
}

/** El dueño asigna clientes a un cobrador (o los deja sin cobrador, con `collectorId` en null). Todo queda en la bitácora. */
export class AssignPortfolio {
  constructor(private readonly deps: PortfolioDeps) {}

  async execute(context: RequestContext, input: { borrowerIds: readonly string[]; collectorId: string | null }): Promise<{ assigned: number }> {
    const borrowerIds = [...new Set(input.borrowerIds)];
    if (borrowerIds.length === 0 || borrowerIds.length > MAX_ASSIGNMENT) {
      throw new ValidationError(`Elige entre 1 y ${MAX_ASSIGNMENT} clientes`);
    }
    const collector = input.collectorId ? await requireActiveCollector(this.deps.users, context.organizationId, input.collectorId) : null;
    const on = this.deps.clock.today();

    return this.deps.unitOfWork.run(async (repositories) => {
      const known = await repositories.borrowers.collectorAssignments(context.organizationId);
      const missing = borrowerIds.find((id) => !known.has(id));
      if (missing) {
        throw new NotFoundError("Cliente", missing);
      }
      const assigned = await repositories.borrowers.assignCollector(context.organizationId, borrowerIds, collector?.id ?? null);
      await repositories.audit.record({
        organizationId: context.organizationId,
        actorId: context.actorId,
        action: "PORTFOLIO_ASSIGNED",
        entity: collector ? "user" : "organization",
        entityId: collector?.id ?? context.organizationId,
        on,
        details: { count: assigned, collectorId: collector?.id ?? null, ...(borrowerIds.length === 1 ? { borrowerId: borrowerIds[0]! } : {}) },
      });
      return { assigned };
    });
  }
}

/** Toda la cartera de un cobrador pasa a otro (o queda sin cobrador): para cuando alguien se va o cambia de zona. */
export class ReassignPortfolio {
  constructor(private readonly deps: PortfolioDeps) {}

  async execute(context: RequestContext, input: { fromCollectorId: string; toCollectorId: string | null }): Promise<{ moved: number }> {
    if (input.fromCollectorId === input.toCollectorId) {
      throw new ValidationError("Elige a otra persona: la cartera ya es de ella");
    }
    const from = await this.deps.users.findById(input.fromCollectorId);
    if (!from || from.organizationId !== context.organizationId || from.role !== "COLLECTOR") {
      throw new NotFoundError("Cobrador", input.fromCollectorId);
    }
    const to = input.toCollectorId ? await requireActiveCollector(this.deps.users, context.organizationId, input.toCollectorId) : null;
    const on = this.deps.clock.today();

    return this.deps.unitOfWork.run(async (repositories) => {
      const assignments = await repositories.borrowers.collectorAssignments(context.organizationId);
      const ids = [...assignments].filter(([, collectorId]) => collectorId === from.id).map(([borrowerId]) => borrowerId);
      if (ids.length === 0) {
        throw new ConflictError("Ese cobrador no tiene clientes asignados");
      }
      const moved = await repositories.borrowers.assignCollector(context.organizationId, ids, to?.id ?? null);
      await repositories.audit.record({
        organizationId: context.organizationId,
        actorId: context.actorId,
        action: "PORTFOLIO_REASSIGNED",
        entity: "user",
        entityId: from.id,
        on,
        details: { count: moved, toCollectorId: to?.id ?? null },
      });
      return { moved };
    });
  }
}

const MONTH_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/;

/**
 * Resultados por cobrador: de la cartera de cada uno, cuántos clientes y préstamos tiene, cuánto debe, cuánto está atrasado y cuánto
 * se cobró en el mes. La fila «Sin cobrador» junta lo que nadie tiene asignado: así las filas suman el total del negocio.
 */
export class CollectorResults {
  constructor(private readonly deps: { repositories: Repositories; users: UserRepository; clock: Clock }) {}

  async execute(context: RequestContext, month?: string): Promise<CollectorResultsView> {
    const { repositories } = this.deps;
    const today = this.deps.clock.today();
    const selected = month ?? today.slice(0, 7);
    const match = MONTH_PATTERN.exec(selected);
    if (!match) {
      throw new ValidationError("El mes debe tener la forma AAAA-MM (por ejemplo 2026-12)");
    }
    const last = new Date(Date.UTC(Number(match[1]), Number(match[2]), 0)).getUTCDate();

    const [assignments, loans, collected, team] = await Promise.all([
      repositories.borrowers.collectorAssignments(context.organizationId),
      repositories.loans.listByOrganization(context.organizationId),
      repositories.payments.netReceivedByLoanBetween(context.organizationId, `${selected}-01`, `${selected}-${String(last).padStart(2, "0")}`),
      this.deps.users.listByOrganization(context.organizationId),
    ]);

    const rows = new Map<string | null, CollectorResultView>();
    const rowOf = (collectorId: string | null): CollectorResultView => {
      let row = rows.get(collectorId);
      if (!row) {
        const person = team.find((user) => user.id === collectorId);
        row = {
          collectorId,
          collectorName: collectorId ? (person?.fullName ?? "Cobrador") : "Sin cobrador",
          active: collectorId ? person?.status === "ACTIVE" : true,
          borrowers: 0,
          activeLoans: 0,
          outstandingCents: 0,
          overdueLoans: 0,
          overdueCents: 0,
          collectedCents: 0,
        };
        rows.set(collectorId, row);
      }
      return row;
    };

    for (const user of team) {
      if (user.role === "COLLECTOR" && user.status === "ACTIVE") rowOf(user.id);
    }
    for (const collectorId of assignments.values()) {
      rowOf(collectorId).borrowers += 1;
    }
    for (const loan of loans) {
      const row = rowOf(assignments.get(loan.borrowerId) ?? null);
      row.collectedCents += collected.get(loan.id)?.toCents() ?? 0;
      if (loan.status !== "ACTIVE") {
        continue;
      }
      row.activeLoans += 1;
      row.outstandingCents += loan.balances.reduce((sum, balance) => sum.add(outstandingOf(balance).total), Money.zero()).toCents();
      if (daysOverdue(loan.balances, today) > 0) {
        row.overdueLoans += 1;
        row.overdueCents += loan.balances.filter((balance) => balance.dueDate < today).reduce((sum, balance) => sum.add(outstandingOf(balance).total), Money.zero()).toCents();
      }
    }

    // La fila «Sin cobrador» y las de cobradores que ya no están solo se muestran si tienen algo.
    const shown = [...rows.values()].filter((row) => (row.collectorId && row.active) || row.borrowers > 0 || row.collectedCents !== 0);
    shown.sort((a, b) => Number(a.collectorId === null) - Number(b.collectorId === null) || b.outstandingCents - a.outstandingCents || a.collectorName.localeCompare(b.collectorName));
    return { month: selected, rows: shown };
  }
}
