import { NO_PLAN_LIMITS, type PlanGate } from "../../../shared/application/plans";
import { assertOpenLoansWithinPlan } from "./plan-limits";
import {
  allocatePayment,
  calculateScheduleApr,
  creditLine,
  createJournalEntry,
  ACCOUNT_CODES,
  daysOverdue,
  debitLine,
  InvalidLoanTermsError,
  InvalidPaymentError,
  isValidIsoDate,
  Money,
  NO_LATE_FEE,
  outstandingOf,
  buildSchedule,
  type Frequency,
  type InstallmentBalance,
  type InterestMethod,
  type LateFeeConfig,
  type LoanTerms,
  type PaymentAllocation,
} from "@app/domain";
import { ValidationError } from "../../../shared/application/errors";
import type { Clock, IdGenerator, RequestContext, UnitOfWork } from "../../../shared/application/ports";
import type { Repositories } from "../../../shared/application/repositories";
import { normalizeNationalId } from "../../borrowers/domain/borrower";
import { normalizePhone } from "../../identity/domain/user";
import type { Payment } from "../../collections/domain/payment";
import { activateLoan, approveLoan, recordPaymentOnLoan, type Loan } from "../domain/loan";

/** Una fila del cuaderno: un préstamo que ya está vivo, con sus condiciones originales y lo que ya se pagó. */
export interface PortfolioRow {
  /** Número de línea en el archivo del usuario, para decirle exactamente dónde está un error. */
  line: number;
  fullName: string;
  nationalId: string;
  phone?: string;
  principalCents: number;
  rateBp: number;
  ratePeriod: Frequency;
  paymentFrequency: Frequency;
  installments: number;
  interestMethod: InterestMethod;
  startDate: string;
  payments: Array<{ date: string; amountCents: number }>;
}

export interface ImportPortfolioInput {
  rows: PortfolioRow[];
  /** Política de mora que se asigna a todos los préstamos importados. */
  lateFee: LateFeeConfig;
  graceDays: number;
  /** Si es verdadero, solo se revisa y se muestra qué pasaría: no se guarda nada. */
  dryRun: boolean;
}

export interface RowPreview {
  line: number;
  fullName: string;
  ok: boolean;
  errors: string[];
  borrowerExists: boolean;
  principalCents: number;
  paidCents: number;
  outstandingCents: number;
  outstandingPrincipalCents: number;
  status: "ACTIVE" | "PAID_OFF" | null;
  daysOverdue: number;
  nextDueDate: string | null;
}

export interface ImportPortfolioResult {
  dryRun: boolean;
  rows: RowPreview[];
  totals: {
    loans: number;
    newBorrowers: number;
    outstandingPrincipalCents: number;
    outstandingCents: number;
    paidCents: number;
  };
  /** Verdadero solo si se guardó (no es simulación y no hubo errores). */
  imported: boolean;
}

/** Hay filas con errores: no se guarda nada (todo o nada) y se devuelve el detalle para corregir el archivo. */
export class PortfolioImportError extends ValidationError {
  constructor(readonly result: ImportPortfolioResult) {
    const bad = result.rows.filter((row) => !row.ok).length;
    super(`${bad} fila${bad === 1 ? "" : "s"} con errores. No se importó nada: corrige el archivo y vuelve a intentar.`);
    this.name = "PortfolioImportError";
  }
}

interface PlannedLoan {
  row: PortfolioRow;
  terms: LoanTerms;
  aprBp: number;
  balances: InstallmentBalance[];
  allocations: Array<{ date: string; amount: Money; allocations: PaymentAllocation[] }>;
  status: "ACTIVE" | "PAID_OFF";
  closedOn: string | null;
  outstandingPrincipal: Money;
  nationalId: string;
  phone: string | null;
}

const MAX_ROWS = 500;

/**
 * Pasa el cuaderno del prestamista al sistema (carga de cartera existente). Para cada préstamo vivo se reconstruye
 * el plan original, se aplican sus pagos históricos con las mismas reglas que un pago nuevo y se deja un asiento de
 * apertura por el capital que todavía está prestado. Los pagos históricos NO generan recibos ni asientos de caja:
 * el dinero que el negocio tiene hoy se registra con un aporte de capital.
 */
export class ImportPortfolio {
  constructor(private readonly deps: { unitOfWork: UnitOfWork<Repositories>; clock: Clock; ids: IdGenerator; plans?: PlanGate }) {}

  async execute(context: RequestContext, input: ImportPortfolioInput): Promise<ImportPortfolioResult> {
    if (input.rows.length === 0) {
      throw new ValidationError("El archivo no tiene préstamos para importar");
    }
    if (input.rows.length > MAX_ROWS) {
      throw new ValidationError(`Se pueden importar hasta ${MAX_ROWS} préstamos por vez`);
    }
    const today = this.deps.clock.today();

    return this.deps.unitOfWork.run(async (repositories) => {
      const { previews, planned } = await this.plan(repositories, context, input, today);
      const totals = this.totalsOf(previews, planned);
      const result: ImportPortfolioResult = { dryRun: input.dryRun, rows: previews, totals, imported: false };

      if (previews.some((row) => !row.ok)) {
        throw new PortfolioImportError(result);
      }
      // Todo el archivo debe caber en el plan; se avisa ya en la vista previa, antes de importar nada.
      await assertOpenLoansWithinPlan(repositories, this.deps.plans ?? NO_PLAN_LIMITS, context.organizationId, planned.length);
      if (input.dryRun) {
        return result;
      }

      for (const item of planned as PlannedLoan[]) {
        await this.persist(repositories, context, input, item, today);
      }
      await repositories.audit.record({
        organizationId: context.organizationId,
        actorId: context.actorId,
        action: "PORTFOLIO_IMPORTED",
        entity: "organization",
        entityId: context.organizationId,
        on: today,
        details: {
          loans: totals.loans,
          newBorrowers: totals.newBorrowers,
          outstandingPrincipalCents: totals.outstandingPrincipalCents,
        },
      });
      return { ...result, imported: true };
    });
  }

  /** Revisa cada fila y arma, sin guardar nada, cómo quedaría cada préstamo. */
  private async plan(
    repositories: Repositories,
    context: RequestContext,
    input: ImportPortfolioInput,
    today: string,
  ): Promise<{ previews: RowPreview[]; planned: Array<PlannedLoan | null> }> {
    const previews: RowPreview[] = [];
    const planned: Array<PlannedLoan | null> = [];
    const seen = new Map<string, number>();

    for (const row of input.rows) {
      const errors: string[] = [];
      let plannedLoan: PlannedLoan | null = null;
      let borrowerExists = false;
      try {
        plannedLoan = this.planRow(row, today);
        const key = `${plannedLoan.nationalId}|${row.principalCents}|${row.startDate}`;
        if (seen.has(key)) {
          errors.push(`Es igual a la fila ${seen.get(key)} (mismo cliente, monto y fecha)`);
        }
        seen.set(key, row.line);

        const existing = await repositories.borrowers.findByNationalId(context.organizationId, plannedLoan.nationalId);
        borrowerExists = existing !== null;
        if (existing) {
          if (existing.status !== "ACTIVE") {
            errors.push("El cliente existe pero no está activo");
          }
          const loans = (await repositories.loans.listByOrganization(context.organizationId)).filter(
            (loan) => loan.borrowerId === existing.id,
          );
          if (loans.some((loan) => loan.terms.principal.toCents() === row.principalCents && loan.terms.startDate === row.startDate)) {
            errors.push("Ya existe un préstamo igual para este cliente: ¿ya lo importaste?");
          }
        }
      } catch (error) {
        errors.push(error instanceof Error ? error.message : "Fila inválida");
        plannedLoan = null;
      }

      const outstanding = plannedLoan
        ? plannedLoan.balances.reduce((sum, balance) => sum.add(outstandingOf(balance).total), Money.zero())
        : Money.zero();
      const paid = plannedLoan
        ? plannedLoan.allocations.reduce((sum, item) => sum.add(item.amount), Money.zero())
        : Money.zero();
      const next = plannedLoan?.balances.find((balance) => !outstandingOf(balance).total.isZero());
      previews.push({
        line: row.line,
        fullName: row.fullName,
        ok: errors.length === 0,
        errors,
        borrowerExists,
        principalCents: row.principalCents,
        paidCents: paid.toCents(),
        outstandingCents: outstanding.toCents(),
        outstandingPrincipalCents: plannedLoan?.outstandingPrincipal.toCents() ?? 0,
        status: plannedLoan?.status ?? null,
        daysOverdue: plannedLoan && plannedLoan.status === "ACTIVE" ? daysOverdue(plannedLoan.balances, today) : 0,
        nextDueDate: next?.dueDate ?? null,
      });
      planned.push(errors.length === 0 ? plannedLoan : null);
    }
    return { previews, planned };
  }

  /** Valida una fila y reconstruye su préstamo aplicando los pagos históricos en orden de fecha. */
  private planRow(row: PortfolioRow, today: string): PlannedLoan {
    const fullName = row.fullName.trim().replace(/\s+/g, " ");
    if (fullName.length < 3) {
      throw new ValidationError("Falta el nombre del cliente");
    }
    const nationalId = normalizeNationalId(row.nationalId);
    let phone: string | null = null;
    if (row.phone?.trim()) {
      try {
        phone = normalizePhone(row.phone);
      } catch {
        throw new ValidationError("El teléfono debe tener 8 dígitos");
      }
    }
    if (!isValidIsoDate(row.startDate) || row.startDate > today) {
      throw new ValidationError("La fecha de inicio debe ser una fecha real y no puede ser futura");
    }
    if (!Number.isInteger(row.principalCents) || row.principalCents <= 0) {
      throw new ValidationError("El monto prestado debe ser mayor que cero");
    }

    const terms: LoanTerms = {
      principal: Money.fromCents(row.principalCents),
      rateBp: row.rateBp,
      ratePeriod: row.ratePeriod,
      paymentFrequency: row.paymentFrequency,
      installments: row.installments,
      interestMethod: row.interestMethod,
      startDate: row.startDate,
    };
    let schedule;
    try {
      schedule = buildSchedule(terms);
    } catch (error) {
      if (error instanceof InvalidLoanTermsError) {
        throw new ValidationError(error.message);
      }
      throw error;
    }
    const aprBp = calculateScheduleApr(terms.principal, terms.startDate, schedule);

    let loan = activateLoan(
      approveLoan({
        id: "planificado",
        organizationId: "planificado",
        borrowerId: "planificado",
        code: "planificado",
        terms,
        aprBp,
        aprCapOverrideReason: null,
        approvedOn: row.startDate,
      }),
      row.startDate,
    );

    const ordered = [...row.payments].sort((first, second) => first.date.localeCompare(second.date));
    const allocations: PlannedLoan["allocations"] = [];
    for (const [index, payment] of ordered.entries()) {
      const label = `Pago ${index + 1} (${payment.date})`;
      if (!isValidIsoDate(payment.date) || payment.date > today || payment.date < row.startDate) {
        throw new ValidationError(`${label}: la fecha debe ser real, no futura y no anterior al inicio del préstamo`);
      }
      if (!Number.isInteger(payment.amountCents) || payment.amountCents <= 0) {
        throw new ValidationError(`${label}: el monto debe ser mayor que cero`);
      }
      const amount = Money.fromCents(payment.amountCents);
      let allocation;
      try {
        allocation = allocatePayment(loan.balances, amount);
      } catch (error) {
        if (error instanceof InvalidPaymentError) {
          throw new ValidationError(`${label}: ${error.message}`);
        }
        throw error;
      }
      if (!allocation.unallocated.isZero()) {
        throw new ValidationError(`${label}: supera lo que se debía en ese momento por ${allocation.unallocated.format()}`);
      }
      loan = recordPaymentOnLoan(loan, allocation.balances, payment.date);
      allocations.push({ date: payment.date, amount, allocations: allocation.allocations });
    }

    const outstandingPrincipal = loan.balances.reduce((sum, balance) => sum.add(outstandingOf(balance).principal), Money.zero());
    return {
      row,
      terms,
      aprBp,
      balances: [...loan.balances],
      allocations,
      status: loan.status === "PAID_OFF" ? "PAID_OFF" : "ACTIVE",
      closedOn: loan.closedOn,
      outstandingPrincipal,
      nationalId,
      phone,
    };
  }

  private totalsOf(previews: RowPreview[], planned: Array<PlannedLoan | null>) {
    const good = previews.filter((preview) => preview.ok);
    const newDnis = new Set(
      planned.flatMap((item, index) => (item && !previews[index]!.borrowerExists ? [item.nationalId] : [])),
    );
    return {
      loans: good.length,
      newBorrowers: newDnis.size,
      outstandingPrincipalCents: good.reduce((sum, preview) => sum + preview.outstandingPrincipalCents, 0),
      outstandingCents: good.reduce((sum, preview) => sum + preview.outstandingCents, 0),
      paidCents: good.reduce((sum, preview) => sum + preview.paidCents, 0),
    };
  }

  private async persist(
    repositories: Repositories,
    context: RequestContext,
    input: ImportPortfolioInput,
    item: PlannedLoan,
    today: string,
  ): Promise<void> {
    const { organizationId, actorId } = context;
    let borrower = await repositories.borrowers.findByNationalId(organizationId, item.nationalId);
    if (!borrower) {
      borrower = {
        id: this.deps.ids.newId(),
        organizationId,
        fullName: item.row.fullName.trim().replace(/\s+/g, " "),
        nationalId: item.nationalId,
        phone: item.phone,
        address: null,
        status: "ACTIVE",
        // Los clientes que vienen del cuaderno todavía no han firmado el aviso de privacidad.
        privacyConsentOn: null,
        employeeCode: null,
        collectorId: null,
        createdOn: today,
      };
      await repositories.borrowers.save(borrower);
    }

    const code = await repositories.loanCodes.next(organizationId);
    const fresh = activateLoan(
      approveLoan({
        id: this.deps.ids.newId(),
        organizationId,
        borrowerId: borrower.id,
        code,
        terms: item.terms,
        aprBp: item.aprBp,
        aprCapOverrideReason: "Préstamo existente importado del cuaderno",
        lateFee: input.lateFee ?? NO_LATE_FEE,
        graceDays: input.graceDays,
        approvedOn: item.row.startDate,
      }),
      item.row.startDate,
    );
    const loan: Loan = { ...fresh, balances: item.balances, status: item.status, closedOn: item.closedOn };
    await repositories.loans.save(loan);

    for (const [index, entry] of item.allocations.entries()) {
      const payment: Payment = {
        id: this.deps.ids.newId(),
        organizationId,
        loanId: loan.id,
        amount: entry.amount,
        method: "CASH",
        reference: "Importado del cuaderno",
        receivedOn: entry.date,
        receivedBy: actorId,
        idempotencyKey: `import:${loan.id}:${index + 1}`,
        allocations: entry.allocations,
        reversesPaymentId: null,
        reversalReason: null,
      };
      await repositories.payments.save(payment);
    }

    if (!item.outstandingPrincipal.isZero()) {
      await repositories.ledger.append(
        organizationId,
        createJournalEntry({
          date: today,
          description: `Apertura: cartera existente ${code}`,
          lines: [
            debitLine(ACCOUNT_CODES.LOAN_PORTFOLIO, item.outstandingPrincipal, loan.id),
            creditLine(ACCOUNT_CODES.OWNER_CAPITAL, item.outstandingPrincipal),
          ],
        }),
      );
    }
    await repositories.audit.record({
      organizationId,
      actorId,
      action: "LOAN_IMPORTED",
      entity: "loan",
      entityId: loan.id,
      on: today,
      details: {
        code,
        principalCents: item.row.principalCents,
        historicPayments: item.allocations.length,
        outstandingPrincipalCents: item.outstandingPrincipal.toCents(),
      },
    });
  }
}
