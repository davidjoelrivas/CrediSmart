import { daysOverdue, Money, outstandingOf } from "@app/domain";
import type { PaymentLocationView, RouteStopView } from "@app/contracts";
import { NotFoundError } from "../../../shared/application/errors";
import type { Clock, RequestContext } from "../../../shared/application/ports";
import type { Repositories } from "../../../shared/application/repositories";

const MAX_STOPS = 200;
const CONTACT_SCAN = 1000;

/**
 * La ruta del día de quien cobra: a quién ver hoy, en orden. Primero a quien prometió pagar hoy, luego los atrasados
 * (los de más días primero) y al final los que vencen hoy. Es una lectura: no cambia nada.
 */
export class RouteQueries {
  constructor(private readonly deps: { repositories: Repositories; clock: Clock }) {}

  async today(context: RequestContext): Promise<RouteStopView[]> {
    const { repositories } = this.deps;
    const today = this.deps.clock.today();
    const loans = (await repositories.loans.listByOrganization(context.organizationId)).filter((loan) => loan.status === "ACTIVE");

    const contacts = await repositories.contacts.list(context.organizationId, { limit: CONTACT_SCAN });
    const contactsByLoan = new Map<string, typeof contacts>();
    for (const contact of contacts) {
      contactsByLoan.set(contact.loanId, [...(contactsByLoan.get(contact.loanId) ?? []), contact]);
    }

    const stops: RouteStopView[] = [];
    const borrowers = new Map<string, Awaited<ReturnType<typeof repositories.borrowers.findById>>>();
    for (const loan of loans) {
      const dueNow = loan.balances
        .filter((balance) => balance.dueDate <= today)
        .reduce((sum, balance) => sum.add(outstandingOf(balance).total), Money.zero());
      if (dueNow.isZero()) {
        continue;
      }
      if (!borrowers.has(loan.borrowerId)) {
        borrowers.set(loan.borrowerId, await repositories.borrowers.findById(context.organizationId, loan.borrowerId));
      }
      const borrower = borrowers.get(loan.borrowerId);
      const mine = contactsByLoan.get(loan.id) ?? [];
      const promise = mine
        .filter((contact) => contact.outcome === "PROMISED" && contact.promisedOn !== null)
        .sort((a, b) => b.createdOn.localeCompare(a.createdOn))[0];
      const overdueDays = daysOverdue(loan.balances, today);
      const promisedToday = promise?.promisedOn === today;
      stops.push({
        loanId: loan.id,
        loanCode: loan.code,
        borrowerId: loan.borrowerId,
        borrowerName: borrower?.fullName ?? "Cliente",
        phone: borrower?.phone ?? null,
        address: borrower?.address ?? null,
        dueNowCents: dueNow.toCents(),
        daysOverdue: overdueDays,
        contactedToday: mine.some((contact) => contact.createdOn === today),
        promisedOn: promise?.promisedOn ?? null,
        promisedAmountCents: promise?.promisedAmount?.toCents() ?? null,
        reason: promisedToday ? "PROMISED_TODAY" : overdueDays > 0 ? "OVERDUE" : "DUE_TODAY",
      });
    }

    const rank = { PROMISED_TODAY: 0, OVERDUE: 1, DUE_TODAY: 2 } as const;
    stops.sort((a, b) => rank[a.reason] - rank[b.reason] || b.daysOverdue - a.daysOverdue || b.dueNowCents - a.dueNowCents || a.loanCode.localeCompare(b.loanCode));
    return stops.slice(0, MAX_STOPS);
  }
}

/** Dónde se cobró cada pago de un préstamo. Solo el dueño lo ve: es información de las personas que cobran. */
export class PaymentLocationQueries {
  constructor(private readonly deps: { repositories: Repositories }) {}

  async forLoan(context: RequestContext, loanId: string): Promise<PaymentLocationView[]> {
    const { repositories } = this.deps;
    if (!(await repositories.loans.findById(context.organizationId, loanId))) {
      throw new NotFoundError("Préstamo", loanId);
    }
    const payments = await repositories.payments.listByLoan(context.organizationId, loanId);
    return payments.flatMap((payment) =>
      payment.location && payment.reversesPaymentId === null
        ? [{ paymentId: payment.id, latitude: payment.location.latitude, longitude: payment.location.longitude, accuracyM: payment.location.accuracyM, receivedOn: payment.receivedOn }]
        : [],
    );
  }
}
