import {
  ACCOUNT_CODES,
  balanceOf,
  capitalContributionEntry,
  capitalWithdrawalEntry,
  DEFAULT_CHART_OF_ACCOUNTS,
  findAccount,
  isBalanced,
  isValidIsoDate,
  Money,
  summarize,
  trialBalance,
  type JournalEntry,
  type PaymentMethod,
} from "@app/domain";
import type { AccountingReportView } from "@app/contracts";
import { ConflictError, ValidationError } from "../../../shared/application/errors";
import type { Clock, RequestContext, UnitOfWork } from "../../../shared/application/ports";
import type { Repositories } from "../../../shared/application/repositories";

export interface CapitalMovementInput {
  type: "CONTRIBUTION" | "WITHDRAWAL";
  amount: Money;
  method: Extract<PaymentMethod, "CASH" | "TRANSFER">;
  /** Fecha del movimiento; por defecto hoy. No puede ser futura. */
  date?: string;
  note?: string;
}

/**
 * Registra dinero que el dueño pone o saca del negocio. Un aporte es también la forma de declarar con cuánto
 * efectivo arranca el sistema (por ejemplo después de importar la cartera del cuaderno). Un retiro no puede
 * dejar la caja o el banco en negativo.
 */
export class RecordCapitalMovement {
  constructor(private readonly deps: { unitOfWork: UnitOfWork<Repositories>; clock: Clock }) {}

  async execute(context: RequestContext, input: CapitalMovementInput): Promise<{ balanceCents: number }> {
    const today = this.deps.clock.today();
    const date = input.date ?? today;
    if (!isValidIsoDate(date) || date > today) {
      throw new ValidationError("La fecha debe ser real y no puede ser futura");
    }
    if (input.amount.toCents() <= 0) {
      throw new ValidationError("El monto debe ser mayor que cero");
    }

    return this.deps.unitOfWork.run(async (repositories) => {
      const account = input.method === "CASH" ? ACCOUNT_CODES.CASH : ACCOUNT_CODES.BANK;
      const entries = await repositories.ledger.entriesOf(context.organizationId);
      const available = balanceOf(entries, account);

      if (input.type === "WITHDRAWAL" && input.amount.compareTo(available) === 1) {
        throw new ConflictError(
          `No hay suficiente en ${input.method === "CASH" ? "caja" : "bancos"}: disponible ${available.format()}, retiro ${input.amount.format()}`,
        );
      }
      const entry =
        input.type === "CONTRIBUTION"
          ? capitalContributionEntry({ date, amount: input.amount, method: input.method })
          : capitalWithdrawalEntry({ date, amount: input.amount, method: input.method });
      await repositories.ledger.append(context.organizationId, entry);
      await repositories.audit.record({
        organizationId: context.organizationId,
        actorId: context.actorId,
        action: input.type === "CONTRIBUTION" ? "CAPITAL_CONTRIBUTED" : "CAPITAL_WITHDRAWN",
        entity: "organization",
        entityId: context.organizationId,
        on: today,
        details: {
          amountCents: input.amount.toCents(),
          method: input.method,
          date,
          note: input.note?.trim().slice(0, 200) || null,
        },
      });
      const after = input.type === "CONTRIBUTION" ? available.add(input.amount) : available.subtract(input.amount);
      return { balanceCents: after.toCents() };
    });
  }
}

const MAX_JOURNAL = 200;

/** Reportes contables: libro diario, balance de comprobación, estado de resultados y balance general. */
export class AccountingQueries {
  constructor(private readonly deps: { repositories: Repositories; clock: Clock }) {}

  /**
   * `from` y `to` acotan el periodo del estado de resultados y del libro diario; el balance general siempre es
   * acumulado hasta `to` (un balance es una foto a una fecha, no un periodo).
   */
  async report(context: RequestContext, period: { from?: string; to?: string } = {}): Promise<AccountingReportView> {
    const today = this.deps.clock.today();
    const to = period.to ?? today;
    const from = period.from ?? "0000-01-01";
    for (const value of [period.from, period.to]) {
      if (value !== undefined && !isValidIsoDate(value)) {
        throw new ValidationError("Las fechas del reporte deben ser reales (AAAA-MM-DD)");
      }
    }
    if (from > to) {
      throw new ValidationError("La fecha inicial no puede ser posterior a la final");
    }

    const all = await this.deps.repositories.ledger.entriesOf(context.organizationId);
    const upToDate = all.filter((entry) => entry.date <= to);
    const inPeriod = upToDate.filter((entry) => entry.date >= from);

    const nameOf = (code: string) => findAccount(DEFAULT_CHART_OF_ACCOUNTS, code).name;
    const typeOf = (code: string) => findAccount(DEFAULT_CHART_OF_ACCOUNTS, code).type;

    const period_ = summarize(inPeriod);
    const cumulative = summarize(upToDate);
    const cash = balanceOf(upToDate, ACCOUNT_CODES.CASH);
    const bank = balanceOf(upToDate, ACCOUNT_CODES.BANK);
    const capital = balanceOf(upToDate, ACCOUNT_CODES.OWNER_CAPITAL);
    // 3102 es una cuenta de patrimonio con saldo deudor: su saldo sale negativo. Aquí se guarda cuánto se retiró, en positivo.
    const withdrawals = Money.zero().subtract(balanceOf(upToDate, ACCOUNT_CODES.OWNER_WITHDRAWALS));
    const assets = cash.add(bank).add(cumulative.portfolio);

    const journal = [...inPeriod]
      .map((entry, index) => ({ entry, index }))
      .sort((first, second) => second.entry.date.localeCompare(first.entry.date) || second.index - first.index)
      .slice(0, MAX_JOURNAL)
      .map(({ entry }) => this.journalLine(entry, nameOf));

    return {
      from: period.from ?? null,
      to,
      balanced: isBalanced(upToDate),
      trialBalance: trialBalance(inPeriod).map((row) => ({
        accountCode: row.accountCode,
        accountName: nameOf(row.accountCode),
        type: typeOf(row.accountCode),
        debitCents: row.debit.toCents(),
        creditCents: row.credit.toCents(),
      })),
      incomeStatement: {
        interestCents: period_.interestIncome.toCents(),
        lateFeeCents: period_.lateFeeIncome.toCents(),
        installmentSalesCents: period_.installmentSalesIncome.toCents(),
        badDebtCents: period_.badDebtExpense.toCents(),
        operatingCents: period_.operatingExpense.toCents(),
        netIncomeCents: period_.netIncome.toCents(),
      },
      balanceSheet: {
        cashCents: cash.toCents(),
        bankCents: bank.toCents(),
        portfolioCents: cumulative.portfolio.toCents(),
        totalAssetsCents: assets.toCents(),
        capitalCents: capital.toCents(),
        withdrawalsCents: withdrawals.toCents(),
        retainedEarningsCents: cumulative.netIncome.toCents(),
        totalEquityCents: capital.subtract(withdrawals).add(cumulative.netIncome).toCents(),
      },
      journal,
    };
  }

  private journalLine(entry: JournalEntry, nameOf: (code: string) => string) {
    return {
      date: entry.date,
      description: entry.description,
      lines: entry.lines.map((line) => ({
        accountCode: line.accountCode,
        accountName: nameOf(line.accountCode),
        debitCents: line.debit.toCents(),
        creditCents: line.credit.toCents(),
      })),
    };
  }
}
