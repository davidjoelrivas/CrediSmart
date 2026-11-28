import { isValidIsoDate, Money } from "@app/domain";
import type { ContactView, PromiseStatus } from "@app/contracts";
import { ConflictError, NotFoundError, ValidationError } from "../../../shared/application/errors";
import type { Clock, IdGenerator, RequestContext, UnitOfWork } from "../../../shared/application/ports";
import type { Repositories } from "../../../shared/application/repositories";
import type { CollectionContact, ContactChannel, ContactOutcome } from "../domain/contact";
import type { Payment } from "../domain/payment";

const RECENT_LIMIT = 300;

/**
 * Una promesa se cumple si, entre el día del contacto y la fecha prometida, el cliente pagó al menos lo prometido
 * (pagos menos reversos). Si la fecha ya pasó y no se cumplió, está incumplida; si no, sigue pendiente.
 */
export function promiseStatusOf(contact: CollectionContact, payments: readonly Payment[], today: string): PromiseStatus | null {
  if (contact.outcome !== "PROMISED" || !contact.promisedOn || !contact.promisedAmount) {
    return null;
  }
  const paid = payments
    .filter((payment) => payment.receivedOn >= contact.createdOn && payment.receivedOn <= contact.promisedOn!)
    .reduce((sum, payment) => sum.add(payment.amount), Money.zero());
  if (paid.compareTo(contact.promisedAmount) >= 0) {
    return "KEPT";
  }
  return today > contact.promisedOn ? "BROKEN" : "PENDING";
}

async function viewsOf(
  repositories: Repositories,
  organizationId: string,
  contacts: CollectionContact[],
  today: string,
): Promise<ContactView[]> {
  const loans = new Map((await repositories.loans.listByOrganization(organizationId)).map((loan) => [loan.id, loan]));
  const names = await repositories.borrowers.namesByIds(organizationId, [
    ...new Set(contacts.flatMap((contact) => (loans.get(contact.loanId) ? [loans.get(contact.loanId)!.borrowerId] : []))),
  ]);
  const paymentsByLoan = new Map<string, Payment[]>();
  for (const loanId of new Set(contacts.filter((contact) => contact.outcome === "PROMISED").map((contact) => contact.loanId))) {
    paymentsByLoan.set(loanId, await repositories.payments.listByLoan(organizationId, loanId));
  }
  return contacts.map((contact) => {
    const loan = loans.get(contact.loanId);
    return {
      id: contact.id,
      loanId: contact.loanId,
      loanCode: loan?.code ?? "—",
      borrowerName: (loan && names.get(loan.borrowerId)) || "Cliente",
      channel: contact.channel,
      outcome: contact.outcome,
      note: contact.note,
      promisedOn: contact.promisedOn,
      promisedAmountCents: contact.promisedAmount?.toCents() ?? null,
      promiseStatus: promiseStatusOf(contact, paymentsByLoan.get(contact.loanId) ?? [], today),
      createdOn: contact.createdOn,
    };
  });
}

export interface LogContactInput {
  loanId: string;
  channel: ContactChannel;
  outcome: ContactOutcome;
  note?: string;
  promisedOn?: string;
  promisedAmount?: Money;
}

/** Registra un intento de cobro: a quién se contactó, por qué medio, qué respondió y, si prometió pagar, cuándo y cuánto. */
export class LogContact {
  constructor(private readonly deps: { unitOfWork: UnitOfWork<Repositories>; clock: Clock; ids: IdGenerator }) {}

  async execute(context: RequestContext, input: LogContactInput): Promise<ContactView> {
    const today = this.deps.clock.today();
    const note = input.note?.trim() || null;
    if (note && note.length > 500) {
      throw new ValidationError("La nota no puede pasar de 500 caracteres");
    }
    if (input.outcome === "PROMISED") {
      if (!input.promisedOn || !isValidIsoDate(input.promisedOn)) {
        throw new ValidationError("Una promesa de pago necesita la fecha en que el cliente dijo que pagará");
      }
      if (input.promisedOn < today) {
        throw new ValidationError("La fecha prometida no puede estar en el pasado");
      }
      if (!input.promisedAmount || input.promisedAmount.toCents() <= 0) {
        throw new ValidationError("Una promesa de pago necesita el monto que el cliente dijo que pagará");
      }
    } else if (input.promisedOn || input.promisedAmount) {
      throw new ValidationError("Solo una promesa de pago lleva fecha y monto prometidos");
    }

    return this.deps.unitOfWork.run(async (repositories) => {
      const loan = await repositories.loans.findById(context.organizationId, input.loanId);
      if (!loan) {
        throw new NotFoundError("Préstamo", input.loanId);
      }
      if (loan.status !== "ACTIVE") {
        throw new ConflictError(`El préstamo ${loan.code} no está activo, no hay nada que cobrar`);
      }
      const contact: CollectionContact = {
        id: this.deps.ids.newId(),
        organizationId: context.organizationId,
        loanId: loan.id,
        contactedBy: context.actorId,
        channel: input.channel,
        outcome: input.outcome,
        note,
        promisedOn: input.outcome === "PROMISED" ? input.promisedOn! : null,
        promisedAmount: input.outcome === "PROMISED" ? input.promisedAmount! : null,
        createdOn: today,
      };
      await repositories.contacts.save(contact);
      await repositories.audit.record({
        organizationId: context.organizationId,
        actorId: context.actorId,
        action: "COLLECTION_CONTACT_LOGGED",
        entity: "loan",
        entityId: loan.id,
        on: today,
        details: {
          loanCode: loan.code,
          channel: input.channel,
          outcome: input.outcome,
          promisedOn: contact.promisedOn,
          promisedAmountCents: contact.promisedAmount?.toCents() ?? null,
        },
      });
      return (await viewsOf(repositories, context.organizationId, [contact], today))[0]!;
    });
  }
}

/** Lecturas: el historial de un préstamo y los contactos más recientes de toda la cartera. */
export class ContactQueries {
  constructor(private readonly deps: { repositories: Repositories; clock: Clock }) {}

  async forLoan(context: RequestContext, loanId: string): Promise<ContactView[]> {
    const { repositories, clock } = this.deps;
    const loan = await repositories.loans.findById(context.organizationId, loanId);
    if (!loan) {
      throw new NotFoundError("Préstamo", loanId);
    }
    const contacts = await repositories.contacts.list(context.organizationId, { loanId });
    return viewsOf(repositories, context.organizationId, contacts, clock.today());
  }

  async recent(context: RequestContext): Promise<ContactView[]> {
    const { repositories, clock } = this.deps;
    const contacts = await repositories.contacts.list(context.organizationId, { limit: RECENT_LIMIT });
    return viewsOf(repositories, context.organizationId, contacts, clock.today());
  }
}
