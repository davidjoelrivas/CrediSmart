import { isValidIsoDate, Money, outstandingOf, type PaymentMethod } from "@app/domain";
import type { PaymentReportView } from "@app/contracts";
import { ConflictError, NotFoundError, ValidationError } from "../../../shared/application/errors";
import type { Clock, IdGenerator, RequestContext, UnitOfWork } from "../../../shared/application/ports";
import type { Repositories } from "../../../shared/application/repositories";
import type { PaymentReport } from "../domain/payment-report";
import type { RegisterPayment } from "./register-payment";

const MAX_PENDING_PER_LOAN = 3;

async function viewsOf(repositories: Repositories, organizationId: string, reports: PaymentReport[]): Promise<PaymentReportView[]> {
  const loans = new Map((await repositories.loans.listByOrganization(organizationId)).map((loan) => [loan.id, loan]));
  const names = await repositories.borrowers.namesByIds(organizationId, [
    ...new Set(reports.flatMap((report) => (loans.get(report.loanId) ? [loans.get(report.loanId)!.borrowerId] : []))),
  ]);
  const vouchers = new Map(
    (await repositories.attachments.listByOwners(organizationId, "PAYMENT_REPORT", reports.map((report) => report.id))).map((file) => [file.ownerId, file.id]),
  );
  return reports.map((report) => {
    const loan = loans.get(report.loanId);
    return {
      id: report.id,
      loanId: report.loanId,
      loanCode: loan?.code ?? "—",
      borrowerName: (loan && names.get(loan.borrowerId)) || "Cliente",
      amountCents: report.amount.toCents(),
      method: report.method,
      reference: report.reference,
      paidOn: report.paidOn,
      note: report.note,
      status: report.status,
      decisionNote: report.decisionNote,
      decidedOn: report.decidedOn,
      createdOn: report.createdOn,
      voucherId: vouchers.get(report.id) ?? null,
    };
  });
}

export interface ReportPaymentInput {
  /** Cliente al que pertenece la cuenta del portal: solo puede reportar pagos de sus propios préstamos. */
  borrowerId: string;
  loanId: string;
  amount: Money;
  method: PaymentMethod;
  reference?: string;
  paidOn: string;
  note?: string;
}

/** El cliente avisa que ya pagó. Queda pendiente: no cambia ningún saldo hasta que el prestamista lo apruebe. */
export class ReportPayment {
  constructor(private readonly deps: { unitOfWork: UnitOfWork<Repositories>; clock: Clock; ids: IdGenerator }) {}

  async execute(context: RequestContext, input: ReportPaymentInput): Promise<PaymentReportView> {
    const today = this.deps.clock.today();
    if (!isValidIsoDate(input.paidOn) || input.paidOn > today) {
      throw new ValidationError("La fecha del pago debe ser real y no puede ser futura");
    }
    if (input.amount.toCents() <= 0) {
      throw new ValidationError("El monto debe ser mayor que cero");
    }

    return this.deps.unitOfWork.run(async (repositories) => {
      const loan = await repositories.loans.findById(context.organizationId, input.loanId);
      // Un préstamo de otro cliente "no existe" para quien reporta.
      if (!loan || loan.borrowerId !== input.borrowerId) {
        throw new NotFoundError("Préstamo", input.loanId);
      }
      if (loan.status !== "ACTIVE") {
        throw new ConflictError(`El préstamo ${loan.code} no admite pagos porque está ${loan.status}`);
      }
      if (input.paidOn < loan.terms.startDate) {
        throw new ValidationError("La fecha del pago no puede ser anterior al inicio del préstamo");
      }
      const owed = loan.balances.reduce((sum, balance) => sum.add(outstandingOf(balance).total), Money.zero());
      if (input.amount.compareTo(owed) === 1) {
        throw new ConflictError(`El monto supera lo que se debe del préstamo ${loan.code} (${owed.format()})`);
      }
      const pending = (
        await repositories.paymentReports.list(context.organizationId, { status: "PENDING", loanId: loan.id })
      ).length;
      if (pending >= MAX_PENDING_PER_LOAN) {
        throw new ConflictError("Ya tienes pagos reportados esperando revisión en este préstamo. Espera a que se revisen.");
      }

      const report: PaymentReport = {
        id: this.deps.ids.newId(),
        organizationId: context.organizationId,
        loanId: loan.id,
        reportedBy: context.actorId,
        amount: input.amount,
        method: input.method,
        reference: input.reference?.trim() || null,
        paidOn: input.paidOn,
        note: input.note?.trim() || null,
        status: "PENDING",
        decidedBy: null,
        decidedOn: null,
        decisionNote: null,
        paymentId: null,
        createdOn: today,
      };
      await repositories.paymentReports.save(report);
      await repositories.audit.record({
        organizationId: context.organizationId,
        actorId: context.actorId,
        action: "PAYMENT_REPORTED",
        entity: "payment_report",
        entityId: report.id,
        on: today,
        details: { loanCode: loan.code, amountCents: input.amount.toCents(), method: input.method },
      });
      return (await viewsOf(repositories, context.organizationId, [report]))[0]!;
    });
  }
}

/** Lecturas: la bandeja del prestamista y "mis reportes" del cliente. */
export class PaymentReportQueries {
  constructor(private readonly deps: { repositories: Repositories }) {}

  async forStaff(context: RequestContext, filter: { status?: PaymentReport["status"] } = {}): Promise<PaymentReportView[]> {
    const reports = await this.deps.repositories.paymentReports.list(context.organizationId, filter);
    return viewsOf(this.deps.repositories, context.organizationId, reports);
  }

  async mine(context: RequestContext): Promise<PaymentReportView[]> {
    const reports = await this.deps.repositories.paymentReports.list(context.organizationId, { reportedBy: context.actorId });
    return viewsOf(this.deps.repositories, context.organizationId, reports);
  }
}

/**
 * El prestamista decide sobre un reporte. Aprobar registra el pago REAL (con su recibo, reparto y asiento) usando una
 * clave de idempotencia propia del reporte: si algo falla a mitad de camino, repetir la aprobación no cobra dos veces.
 * Rechazar exige un motivo, que el cliente puede leer.
 */
export class DecidePaymentReport {
  constructor(
    private readonly deps: { unitOfWork: UnitOfWork<Repositories>; clock: Clock; registerPayment: RegisterPayment },
  ) {}

  async execute(
    context: RequestContext,
    input: { reportId: string; decision: "APPROVE" | "REJECT"; note?: string },
  ): Promise<PaymentReportView> {
    const today = this.deps.clock.today();
    const note = input.note?.trim() || null;
    if (input.decision === "REJECT" && (note === null || note.length < 5)) {
      throw new ValidationError("Rechazar un pago reportado requiere un motivo de al menos 5 caracteres");
    }

    const report = await this.deps.unitOfWork.run((repositories) =>
      repositories.paymentReports.findById(context.organizationId, input.reportId),
    );
    if (!report) {
      throw new NotFoundError("Pago reportado", input.reportId);
    }
    if (report.status !== "PENDING") {
      throw new ConflictError("Este pago reportado ya fue revisado");
    }

    let paymentId: string | null = null;
    if (input.decision === "APPROVE") {
      const registered = await this.deps.registerPayment.execute(context, {
        loanId: report.loanId,
        amount: report.amount,
        method: report.method,
        reference: report.reference ?? undefined,
        receivedOn: report.paidOn,
        idempotencyKey: `reported:${report.id}`,
      });
      paymentId = registered.payment.id;
    }

    return this.deps.unitOfWork.run(async (repositories) => {
      const loan = await repositories.loans.findById(context.organizationId, report.loanId);
      if (input.decision === "APPROVE") {
        await repositories.paymentReports.markApproved(context.organizationId, report.id, {
          decidedBy: context.actorId,
          decidedOn: today,
          note,
          paymentId: paymentId!,
        });
      } else {
        await repositories.paymentReports.markRejected(context.organizationId, report.id, {
          decidedBy: context.actorId,
          decidedOn: today,
          note: note!,
        });
      }
      await repositories.audit.record({
        organizationId: context.organizationId,
        actorId: context.actorId,
        action: input.decision === "APPROVE" ? "PAYMENT_REPORT_APPROVED" : "PAYMENT_REPORT_REJECTED",
        entity: "payment_report",
        entityId: report.id,
        on: today,
        details: { loanCode: loan?.code ?? null, amountCents: report.amount.toCents(), note },
      });
      const updated = (await repositories.paymentReports.findById(context.organizationId, report.id))!;
      return (await viewsOf(repositories, context.organizationId, [updated]))[0]!;
    });
  }
}
