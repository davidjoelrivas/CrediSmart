import type { PayrollApplyResultView, PayrollPreviewView, PayrollRowView, PayrollRunView } from "@app/contracts";
import { InvalidPayrollError, isValidIsoDate, payrollDeduction } from "@app/domain";
import type { Clock, RequestContext, UnitOfWork } from "../../../shared/application/ports";
import type { Repositories } from "../../../shared/application/repositories";
import type { RegisterPayment } from "../../collections/application/register-payment";
import { formatReceiptFolio } from "../../collections/domain/receipt";
import type { Loan } from "../../lending/domain/loan";
import { toCsv, type ExportFile } from "../../reporting/application/export-data";

/** Hasta cuántas planillas aplicadas se muestran en el historial. */
const RUNS_SHOWN = 24;

/** El pago de planilla entra a Bancos: es dinero que la empresa retiene del salario, no efectivo en mano. */
const PAYROLL_METHOD = "TRANSFER" as const;

export const payrollReference = (payDate: string) => `Planilla ${payDate}`;
export const payrollIdempotencyKey = (payDate: string, loanId: string) => `payroll:${payDate}:${loanId}`;

function assertPayDate(payDate: string): void {
  if (!isValidIsoDate(payDate)) {
    throw new InvalidPayrollError("La fecha de pago de la planilla no es válida");
  }
}

/** Los créditos que se cobran por planilla, en un orden fijo (por código): así dos planillas a la vez bloquean en el mismo orden. */
const byCode = (first: Loan, second: Loan) => first.code.localeCompare(second.code);

/**
 * La planilla de deducciones de una empresa que presta a sus colaboradores: en cada fecha de pago, cuánto se le descuenta a cada uno
 * (todo lo vencido hasta ese día), el archivo para Recursos Humanos y el historial de planillas aplicadas. Solo lectura.
 */
export class PayrollQueries {
  constructor(private readonly deps: { unitOfWork: UnitOfWork<Repositories>; clock: Clock }) {}

  async preview(context: RequestContext, payDate: string): Promise<PayrollPreviewView> {
    assertPayDate(payDate);
    const rows = await this.deps.unitOfWork.run(async (repositories) => {
      const organizationId = context.organizationId;
      const loans = (await repositories.loans.listByOrganization(organizationId)).sort(byCode);
      const applied = await repositories.payroll.appliedOn(organizationId, payDate);
      const lines: Array<Omit<PayrollRowView, "borrowerName" | "employeeCode">> = [];
      for (const loan of loans) {
        const done = applied.get(loan.id);
        if (done) {
          lines.push({
            loanId: loan.id,
            loanCode: loan.code,
            borrowerId: loan.borrowerId,
            installments: done.installmentNumbers,
            principalCents: done.principalCents,
            interestCents: done.interestCents,
            lateFeeCents: done.lateFeeCents,
            amountCents: done.amountCents,
            applied: true,
            receiptFolio: done.receiptFolio === null ? null : formatReceiptFolio(done.receiptFolio),
          });
          continue;
        }
        if (loan.status !== "ACTIVE") {
          continue;
        }
        const deduction = payrollDeduction(loan.balances, payDate);
        if (deduction.total.isZero()) {
          continue;
        }
        lines.push({
          loanId: loan.id,
          loanCode: loan.code,
          borrowerId: loan.borrowerId,
          installments: deduction.installments,
          principalCents: deduction.principal.toCents(),
          interestCents: deduction.interest.toCents(),
          lateFeeCents: deduction.lateFee.toCents(),
          amountCents: deduction.total.toCents(),
          applied: false,
          receiptFolio: null,
        });
      }
      const people = await repositories.borrowers.collaboratorsByIds(organizationId, [...new Set(lines.map((line) => line.borrowerId))]);
      return lines.map((line) => ({
        ...line,
        borrowerName: people.get(line.borrowerId)?.fullName ?? "",
        employeeCode: people.get(line.borrowerId)?.employeeCode ?? null,
      }));
    });
    // Como la lee Recursos Humanos: por código de empleado (los que no tienen, al final) y luego por nombre.
    rows.sort(
      (first, second) =>
        Number(first.employeeCode === null) - Number(second.employeeCode === null) ||
        (first.employeeCode ?? "").localeCompare(second.employeeCode ?? "", "es", { numeric: true }) ||
        first.borrowerName.localeCompare(second.borrowerName, "es") ||
        first.loanCode.localeCompare(second.loanCode),
    );
    const pending = rows.filter((row) => !row.applied);
    const done = rows.filter((row) => row.applied);
    const sum = (list: PayrollRowView[]) => list.reduce((total, row) => total + row.amountCents, 0);
    return {
      payDate,
      rows,
      pendingCount: pending.length,
      pendingCents: sum(pending),
      appliedCount: done.length,
      appliedCents: sum(done),
      canApply: payDate <= this.deps.clock.today() && pending.length > 0,
    };
  }

  /** El archivo para Recursos Humanos: una fila por crédito, con el monto a descontar (CSV protegido contra fórmulas). */
  async csv(context: RequestContext, payDate: string): Promise<ExportFile> {
    const preview = await this.preview(context, payDate);
    const money = (cents: number) => (cents / 100).toFixed(2);
    return {
      filename: `planilla-${payDate}.csv`,
      content: toCsv(
        ["Código de empleado", "Colaborador", "Crédito", "Cuotas", "Capital (L)", "Interés (L)", "Mora (L)", "Deducción (L)", "Estado", "Recibo"],
        [
          ...preview.rows.map((row) => [
            row.employeeCode,
            row.borrowerName,
            row.loanCode,
            row.installments.join(" "),
            money(row.principalCents),
            money(row.interestCents),
            money(row.lateFeeCents),
            money(row.amountCents),
            row.applied ? "Aplicada" : "Por aplicar",
            row.receiptFolio,
          ]),
          ["", "Total", "", "", "", "", "", money(preview.pendingCents + preview.appliedCents), "", ""],
        ],
      ),
    };
  }

  async runs(context: RequestContext): Promise<PayrollRunView[]> {
    return this.deps.unitOfWork.run((repositories) => repositories.payroll.runs(context.organizationId, RUNS_SHOWN));
  }
}

/**
 * Aplica la planilla de una fecha de pago: por cada crédito con algo vencido, registra un pago por lo que se descontó (con su recibo,
 * su asiento en Bancos y su bitácora) y anota la deducción. Todo en una sola transacción: o se aplica la planilla completa, o nada.
 * Es idempotente: lo ya aplicado en esa fecha no se vuelve a cobrar (la llave es negocio, fecha y crédito), así que repetirla después
 * de un corte solo aplica lo que faltó.
 */
export class ApplyPayroll {
  constructor(private readonly deps: { unitOfWork: UnitOfWork<Repositories>; clock: Clock; registerPayment: RegisterPayment }) {}

  async execute(context: RequestContext, payDate: string): Promise<PayrollApplyResultView> {
    assertPayDate(payDate);
    if (payDate > this.deps.clock.today()) {
      throw new InvalidPayrollError("La planilla se aplica el día de pago o después, no antes");
    }
    const organizationId = context.organizationId;
    return this.deps.unitOfWork.run(async (repositories) => {
      const candidates = (await repositories.loans.listByOrganization(organizationId)).filter((loan) => loan.status === "ACTIVE").sort(byCode);
      let applied = 0;
      let appliedCents = 0;
      for (const candidate of candidates) {
        // Leer el préstamo dentro de la transacción lo bloquea: si otra persona aplica la misma planilla a la vez, espera aquí y, al
        // seguir, ya ve la deducción anotada y no cobra dos veces.
        const loan = await repositories.loans.findById(organizationId, candidate.id);
        if (!loan || loan.status !== "ACTIVE" || (await repositories.payroll.isApplied(organizationId, payDate, loan.id))) {
          continue;
        }
        const deduction = payrollDeduction(loan.balances, payDate);
        if (deduction.total.isZero()) {
          continue;
        }
        const { payment } = await this.deps.registerPayment.registerWithin(repositories, context, {
          loanId: loan.id,
          amount: deduction.total,
          method: PAYROLL_METHOD,
          reference: payrollReference(payDate),
          idempotencyKey: payrollIdempotencyKey(payDate, loan.id),
          receivedOn: payDate,
        });
        await repositories.payroll.record({
          organizationId,
          payDate,
          loanId: loan.id,
          paymentId: payment.id,
          installmentNumbers: deduction.installments,
          principalCents: deduction.principal.toCents(),
          interestCents: deduction.interest.toCents(),
          lateFeeCents: deduction.lateFee.toCents(),
          amountCents: deduction.total.toCents(),
          appliedBy: context.actorId,
        });
        applied += 1;
        appliedCents += deduction.total.toCents();
      }
      const alreadyApplied = (await repositories.payroll.appliedOn(organizationId, payDate)).size - applied;
      if (applied > 0) {
        await repositories.audit.record({
          organizationId,
          actorId: context.actorId,
          action: "PAYROLL_APPLIED",
          entity: "payroll",
          entityId: payDate,
          on: this.deps.clock.today(),
          details: { payDate, applied, appliedCents, alreadyApplied },
        });
      }
      return { payDate, applied, appliedCents, alreadyApplied };
    });
  }
}
