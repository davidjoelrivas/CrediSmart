import {
  InvalidBankStatementError,
  parseBankStatement,
  RECONCILIATION_RULES,
  reconcileStatement,
  addDays,
  type ReconcilablePayment,
} from "@app/domain";
import type { ReconciliationLineView, ReconciliationTargetView, ReconciliationView } from "@app/contracts";
import { ValidationError } from "../../../shared/application/errors";
import type { RequestContext } from "../../../shared/application/ports";
import type { Repositories } from "../../../shared/application/repositories";

/** Cuántos pagos recientes se revisan como máximo (un estado de cuenta mensual cabe de sobra). */
const PAYMENT_SCAN_LIMIT = 3000;

/**
 * Compara el estado de cuenta del banco (CSV) con los pagos registrados y los avisos de pago pendientes.
 * Es solo lectura: no registra, aprueba ni cambia nada. La persona revisa y aprueba cada aviso con el flujo de siempre.
 */
export class BankReconciliation {
  constructor(private readonly deps: { repositories: Repositories }) {}

  async execute(context: RequestContext, csv: string): Promise<ReconciliationView> {
    let statement;
    try {
      statement = parseBankStatement(csv);
    } catch (error) {
      if (error instanceof InvalidBankStatementError) {
        throw new ValidationError(error.message);
      }
      throw error;
    }
    const { repositories } = this.deps;
    const organizationId = context.organizationId;
    const window = RECONCILIATION_RULES.reportedWindowDays;
    const from = statement.firstDate ? addDays(statement.firstDate, -window) : null;
    const to = statement.lastDate ? addDays(statement.lastDate, window) : null;

    // Pagos registrados por banco (no efectivo), sin reversos ni pagos ya revertidos, dentro del periodo con su tolerancia.
    const recent = await repositories.payments.listRecent(organizationId, PAYMENT_SCAN_LIMIT);
    const reversed = new Set(recent.flatMap((payment) => (payment.reversesPaymentId ? [payment.reversesPaymentId] : [])));
    const payments = recent.filter(
      (payment) =>
        payment.reversesPaymentId === null &&
        !reversed.has(payment.id) &&
        payment.method !== "CASH" &&
        payment.amount.toCents() > 0 &&
        (from === null || payment.receivedOn >= from) &&
        (to === null || payment.receivedOn <= to),
    );
    const reports = (await repositories.paymentReports.list(organizationId, { status: "PENDING" })).filter((report) => report.method !== "CASH");

    const loans = new Map((await repositories.loans.listByOrganization(organizationId)).map((loan) => [loan.id, loan]));
    const names = await repositories.borrowers.namesByIds(organizationId, [...new Set([...loans.values()].map((loan) => loan.borrowerId))]);
    const targetOf = (id: string, loanId: string, amountCents: number, date: string, reference: string | null): ReconciliationTargetView => {
      const loan = loans.get(loanId);
      return {
        id,
        loanId,
        loanCode: loan?.code ?? "—",
        borrowerName: (loan && names.get(loan.borrowerId)) || "Cliente",
        amountCents,
        date,
        reference,
      };
    };
    const paymentTargets = new Map(payments.map((payment) => [payment.id, targetOf(payment.id, payment.loanId, payment.amount.toCents(), payment.receivedOn, payment.reference)]));
    const reportTargets = new Map(reports.map((report) => [report.id, targetOf(report.id, report.loanId, report.amount.toCents(), report.paidOn, report.reference)]));

    const asReconcilable = (targets: Map<string, ReconciliationTargetView>): ReconcilablePayment[] =>
      [...targets.values()].map((target) => ({ id: target.id, amountCents: target.amountCents, date: target.date, reference: target.reference }));
    const outcome = reconcileStatement(statement, asReconcilable(paymentTargets), asReconcilable(reportTargets));

    const candidatesOf = (ids: readonly string[]): ReconciliationLineView["candidates"] => {
      const found: ReconciliationLineView["candidates"] = [];
      for (const id of ids) {
        const registered = paymentTargets.get(id);
        const reported = reportTargets.get(id);
        if (registered) {
          found.push({ ...registered, source: "REGISTERED" });
        } else if (reported) {
          found.push({ ...reported, source: "REPORTED" });
        }
      }
      return found;
    };

    const lines: ReconciliationLineView[] = outcome.matches.map((match) => ({
      row: match.line.row,
      date: match.line.date,
      description: match.line.description,
      amountCents: match.line.amountCents,
      kind: match.kind,
      reasons: match.reasons,
      target: match.kind === "REGISTERED" ? paymentTargets.get(match.targetId!) ?? null : match.kind === "REPORTED" ? reportTargets.get(match.targetId!) ?? null : null,
      candidates: candidatesOf(match.candidateIds),
    }));
    const count = (kind: ReconciliationLineView["kind"]) => lines.filter((line) => line.kind === kind);
    const sum = (items: ReconciliationLineView[]) => items.reduce((total, line) => total + line.amountCents, 0);

    return {
      periodFrom: statement.firstDate,
      periodTo: statement.lastDate,
      summary: {
        creditLines: lines.length,
        creditCents: sum(lines),
        registered: count("REGISTERED").length,
        reported: count("REPORTED").length,
        unexplained: count("UNEXPLAINED").length,
        unexplainedCents: sum(count("UNEXPLAINED")),
        ambiguous: count("AMBIGUOUS").length,
        missingInBank: outcome.missingInBank.length,
        debitsIgnored: statement.debitsIgnored,
      },
      lines,
      missingInBank: outcome.missingInBank.map((item) => paymentTargets.get(item.id)!),
      skipped: statement.skipped.slice(0, 20),
    };
  }
}
