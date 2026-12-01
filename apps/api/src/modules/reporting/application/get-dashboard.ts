import {
  addDays,
  daysOverdue,
  Money,
  outstandingOf,
  summarize,
  type InstallmentBalance,
} from "@app/domain";
import type { Clock, RequestContext } from "../../../shared/application/ports";
import type { Repositories } from "../../../shared/application/repositories";
import type {
  DashboardAlertView,
  DashboardView,
  OverdueLoanView,
  RecentPaymentView,
  UpcomingInstallmentView,
} from "@app/contracts";
import type { Loan } from "../../lending/domain/loan";

export type { DashboardView, OverdueLoanView, RecentPaymentView, UpcomingInstallmentView };

const UPCOMING_DAYS = 7;
const TOP_OVERDUE = 5;
const UPCOMING_LIMIT = 10;
const RECENT_PAYMENTS = 8;
const LIQUIDITY_WINDOW_DAYS = 90;

function overdueAmountOf(balances: readonly InstallmentBalance[], asOf: string): Money {
  return balances
    .filter((balance) => balance.dueDate < asOf)
    .reduce((sum, balance) => sum.add(outstandingOf(balance).total), Money.zero());
}

function principalOutstandingOf(loan: Loan): Money {
  return loan.balances.reduce((sum, balance) => sum.add(outstandingOf(balance).principal), Money.zero());
}

function shareBp(part: Money, whole: Money): number {
  return whole.isZero() ? 0 : Math.round((part.toCents() * 10_000) / whole.toCents());
}

/**
 * Avisos cuando se pasan los límites que configuró el dueño. Sin límites no hay avisos: el sistema no inventa umbrales.
 * Son solo avisos; nunca bloquean un préstamo ni un pago.
 */
export function alertsOf(
  limits: { maxConcentrationBp: number | null; minLiquidityDays: number | null } | null,
  exposure: { largestBorrowerName: string | null; concentrationBp: number; liquidityDays: number | null },
): DashboardAlertView[] {
  const alerts: DashboardAlertView[] = [];
  const percent = (bp: number) => `${(bp / 100).toFixed(bp % 100 === 0 ? 0 : 1)} %`;
  if (limits?.maxConcentrationBp != null && exposure.largestBorrowerName !== null && exposure.concentrationBp > limits.maxConcentrationBp) {
    alerts.push({
      code: "CONCENTRATION",
      level: "WARNING",
      title: "Mucho dinero en una sola persona",
      detail: `${exposure.largestBorrowerName} tiene el ${percent(exposure.concentrationBp)} de tu capital y tu límite es ${percent(limits.maxConcentrationBp)}.`,
    });
  }
  if (limits?.minLiquidityDays != null && exposure.liquidityDays !== null && exposure.liquidityDays < limits.minLiquidityDays) {
    alerts.push({
      code: "LIQUIDITY",
      level: "WARNING",
      title: "Tu caja alcanza para pocos días",
      detail: `Tu caja cubre ${exposure.liquidityDays} ${exposure.liquidityDays === 1 ? "día" : "días"} de desembolsos y tu mínimo es ${limits.minLiquidityDays}.`,
    });
  }
  return alerts;
}

/** Arma el tablero del prestamista a partir de los préstamos, los pagos y la contabilidad. */
export class GetDashboard {
  constructor(private readonly deps: { repositories: Repositories; clock: Clock }) {}

  async execute(context: RequestContext): Promise<DashboardView> {
    const { repositories } = this.deps;
    const asOf = this.deps.clock.today();
    const monthStart = `${asOf.slice(0, 7)}-01`;

    const [loans, entries, collected, recent] = await Promise.all([
      repositories.loans.listByOrganization(context.organizationId),
      repositories.ledger.entriesOf(context.organizationId),
      repositories.payments.netReceivedBetween(context.organizationId, monthStart, asOf),
      repositories.payments.listRecent(context.organizationId, RECENT_PAYMENTS),
    ]);
    const borrowerIds = [...new Set(loans.map((loan) => loan.borrowerId))];
    const borrowerName = await repositories.borrowers.namesByIds(context.organizationId, borrowerIds);
    const nameOf = (loan: Loan) => borrowerName.get(loan.borrowerId) ?? "Cliente";
    const loanById = new Map(loans.map((loan) => [loan.id, loan]));

    const summary = summarize(entries);
    const activeLoans = loans.filter((loan) => loan.status === "ACTIVE");

    let outstandingPrincipal = Money.zero();
    let atRisk7 = Money.zero();
    let atRisk30 = Money.zero();
    let overdueAmount = Money.zero();
    const overdue: OverdueLoanView[] = [];
    for (const loan of activeLoans) {
      const principal = principalOutstandingOf(loan);
      outstandingPrincipal = outstandingPrincipal.add(principal);
      const days = daysOverdue(loan.balances, asOf);
      if (days === 0) {
        continue;
      }
      const amount = overdueAmountOf(loan.balances, asOf);
      overdueAmount = overdueAmount.add(amount);
      if (days > 7) {
        atRisk7 = atRisk7.add(principal);
      }
      if (days > 30) {
        atRisk30 = atRisk30.add(principal);
      }
      overdue.push({
        loanId: loan.id,
        loanCode: loan.code,
        borrowerId: loan.borrowerId,
        borrowerName: nameOf(loan),
        daysOverdue: days,
        overdueCents: amount.toCents(),
      });
    }
    // Concentración: el cliente que más capital tiene pendiente, frente al capital total del negocio.
    const exposureByBorrower = new Map<string, Money>();
    for (const loan of activeLoans) {
      exposureByBorrower.set(loan.borrowerId, (exposureByBorrower.get(loan.borrowerId) ?? Money.zero()).add(principalOutstandingOf(loan)));
    }
    let largestBorrowerId: string | null = null;
    let largest = Money.zero();
    for (const [borrowerId, exposure] of exposureByBorrower) {
      if (exposure.compareTo(largest) === 1) {
        largest = exposure;
        largestBorrowerId = borrowerId;
      }
    }

    // Liquidez: la caja dividida entre lo que se desembolsa por día, en promedio, en los últimos 90 días.
    const windowStart = addDays(asOf, -LIQUIDITY_WINDOW_DAYS);
    const disbursedRecently = loans
      .filter((loan) => loan.disbursedOn !== null && loan.disbursedOn >= windowStart)
      .reduce((sum, loan) => sum.add(loan.terms.principal), Money.zero());
    const dailyDisbursement = disbursedRecently.toCents() / LIQUIDITY_WINDOW_DAYS;
    const liquidityDays = dailyDisbursement === 0 ? null : summary.cash.isNegative() ? 0 : Math.floor(summary.cash.toCents() / dailyDisbursement);

    const limits = (await repositories.organizations.getSettings(context.organizationId))?.riskLimits ?? null;
    const concentrationBp = shareBp(largest, summary.totalCapital.isNegative() ? Money.zero() : summary.totalCapital);
    const largestBorrowerName = largestBorrowerId ? (borrowerName.get(largestBorrowerId) ?? "Cliente") : null;

    overdue.sort((first, second) => second.daysOverdue - first.daysOverdue || second.overdueCents - first.overdueCents);

    const horizon = addDays(asOf, UPCOMING_DAYS);
    const upcoming: UpcomingInstallmentView[] = [];
    for (const loan of activeLoans) {
      for (const balance of loan.balances) {
        const outstanding = outstandingOf(balance);
        if (balance.dueDate >= asOf && balance.dueDate <= horizon && !outstanding.total.isZero()) {
          upcoming.push({
            loanId: loan.id,
            loanCode: loan.code,
            borrowerName: nameOf(loan),
            installmentNumber: balance.number,
            dueDate: balance.dueDate,
            amountCents: outstanding.total.toCents(),
          });
        }
      }
    }
    upcoming.sort((first, second) => first.dueDate.localeCompare(second.dueDate));

    return {
      asOf,
      capital: {
        cashCents: summary.cash.toCents(),
        portfolioCents: summary.portfolio.toCents(),
        totalCents: summary.totalCapital.toCents(),
      },
      income: {
        interestCents: summary.interestIncome.toCents(),
        lateFeeCents: summary.lateFeeIncome.toCents(),
        netIncomeCents: summary.netIncome.toCents(),
        collectedThisMonthCents: collected.toCents(),
      },
      loans: {
        active: activeLoans.length,
        pendingSignature: loans.filter((loan) => loan.status === "PENDING_SIGNATURE").length,
        paidOff: loans.filter((loan) => loan.status === "PAID_OFF").length,
        total: loans.length,
      },
      risk: {
        outstandingPrincipalCents: outstandingPrincipal.toCents(),
        overdueLoans: overdue.length,
        overdueAmountCents: overdueAmount.toCents(),
        par7Bp: shareBp(atRisk7, outstandingPrincipal),
        par30Bp: shareBp(atRisk30, outstandingPrincipal),
      },
      exposure: {
        largestBorrowerName,
        largestBorrowerCents: largest.toCents(),
        concentrationBp,
        liquidityDays,
      },
      alerts: alertsOf(limits, { largestBorrowerName, concentrationBp, liquidityDays }),
      topOverdue: overdue.slice(0, TOP_OVERDUE),
      upcoming: upcoming.slice(0, UPCOMING_LIMIT),
      recentPayments: recent.map((payment) => {
        const loan = loanById.get(payment.loanId);
        return {
          paymentId: payment.id,
          loanCode: loan?.code ?? "—",
          borrowerName: loan ? nameOf(loan) : "Cliente",
          amountCents: payment.amount.toCents(),
          method: payment.method,
          receivedOn: payment.receivedOn,
          isReversal: payment.reversesPaymentId !== null,
        };
      }),
    };
  }
}
