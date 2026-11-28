import {
  accrueLateFees,
  allocatePayment,
  InvalidSettlementError,
  paymentEntryFromAllocations,
  quoteEarlySettlement,
  type Money,
  type PaymentMethod,
} from "@app/domain";
import type { SettlementQuoteView } from "@app/contracts";
import { ConflictError, NotFoundError, ValidationError } from "../../../shared/application/errors";
import type { Clock, IdGenerator, RequestContext, UnitOfWork } from "../../../shared/application/ports";
import type { Repositories } from "../../../shared/application/repositories";
import { recordPaymentOnLoan, type Loan } from "../../lending/domain/loan";
import type { Payment } from "../domain/payment";
import type { Receipt } from "../domain/receipt";
import type { VerificationCodeGenerator } from "./ports";

/** Texto con el que queda marcado el pago de una liquidación: lo reconocen el reverso y las pantallas. */
export const EARLY_SETTLEMENT_REFERENCE = "Liquidación anticipada";

function viewOf(quote: ReturnType<typeof quoteEarlySettlement>, loan: Loan): SettlementQuoteView {
  return {
    loanId: loan.id,
    loanCode: loan.code,
    asOf: quote.asOf,
    principalCents: quote.principal.toCents(),
    overdueInterestCents: quote.overdueInterest.toCents(),
    accruedInterestCents: quote.accruedInterest.toCents(),
    lateFeeCents: quote.lateFee.toCents(),
    totalCents: quote.total.toCents(),
    waivedInterestCents: quote.waivedInterest.toCents(),
  };
}

function requireActive(loan: Loan): void {
  if (loan.status !== "ACTIVE") {
    throw new ConflictError(`El préstamo ${loan.code} no se puede liquidar porque está ${loan.status}`);
  }
}

export interface SettleLoanInput {
  loanId: string;
  method: Extract<PaymentMethod, "CASH" | "TRANSFER" | "DEPOSIT">;
  /** Lo que la persona vio en pantalla: si el cálculo cambió desde entonces (otro pago, otro día), se rechaza. */
  expectedTotal: Money;
  reference?: string;
  idempotencyKey: string;
}

/** Cotiza y ejecuta la liquidación anticipada de un préstamo (ver `quoteEarlySettlement` para la regla de cálculo). */
export class EarlySettlement {
  constructor(
    private readonly deps: {
      unitOfWork: UnitOfWork<Repositories>;
      clock: Clock;
      ids: IdGenerator;
      verificationCodes: VerificationCodeGenerator;
    },
  ) {}

  /** Cuánto hay que pagar hoy para cancelar. No guarda nada. */
  async quote(context: RequestContext, loanId: string): Promise<SettlementQuoteView> {
    const today = this.deps.clock.today();
    return this.deps.unitOfWork.run(async (repositories) => {
      const loan = await repositories.loans.findById(context.organizationId, loanId);
      if (!loan) {
        throw new NotFoundError("Préstamo", loanId);
      }
      requireActive(loan);
      return viewOf(this.compute(loan, today).quote, loan);
    });
  }

  /**
   * Cobra la liquidación: perdona el interés futuro, aplica el pago, cierra el préstamo, emite el recibo y deja
   * el asiento y la bitácora, todo en una transacción. Es idempotente como cualquier cobro.
   */
  async settle(context: RequestContext, input: SettleLoanInput) {
    if (input.idempotencyKey.trim() === "") {
      throw new ValidationError("La clave de idempotencia es obligatoria");
    }
    const today = this.deps.clock.today();

    return this.deps.unitOfWork.run(async (repositories) => {
      const loan = await repositories.loans.findById(context.organizationId, input.loanId);
      if (!loan) {
        throw new NotFoundError("Préstamo", input.loanId);
      }

      const existing = await repositories.payments.findByIdempotencyKey(context.organizationId, input.idempotencyKey);
      if (existing) {
        if (existing.loanId !== loan.id || existing.reference !== EARLY_SETTLEMENT_REFERENCE) {
          throw new ConflictError("La clave de idempotencia ya se usó con otro cobro");
        }
        const receipt = await repositories.receipts.findByPaymentId(context.organizationId, existing.id);
        if (!receipt) throw new NotFoundError("Recibo del pago", existing.id);
        return { payment: existing, receipt, loan, replayed: true };
      }

      requireActive(loan);
      const { quote, accrued } = this.compute(loan, today);
      if (quote.total.isZero()) {
        throw new ConflictError("No hay nada que liquidar en este préstamo");
      }
      if (!quote.total.equals(input.expectedTotal)) {
        throw new ConflictError(
          `La liquidación cambió: era ${input.expectedTotal.format()} y ahora es ${quote.total.format()}. Vuelve a consultarla.`,
        );
      }

      const allocation = allocatePayment(quote.adjustedBalances, quote.total);
      if (!allocation.unallocated.isZero()) {
        throw new InvalidSettlementError("La liquidación no cerró el préstamo: revisa los montos");
      }
      const closed = recordPaymentOnLoan({ ...loan, balances: accrued }, allocation.balances, today);

      const payment: Payment = {
        id: this.deps.ids.newId(),
        organizationId: context.organizationId,
        loanId: loan.id,
        amount: quote.total,
        method: input.method,
        reference: EARLY_SETTLEMENT_REFERENCE,
        receivedOn: today,
        receivedBy: context.actorId,
        idempotencyKey: input.idempotencyKey,
        allocations: allocation.allocations,
        reversesPaymentId: null,
        reversalReason: null,
      };
      await repositories.loans.save(closed);
      await repositories.payments.save(payment);
      await repositories.ledger.append(
        context.organizationId,
        paymentEntryFromAllocations({ date: today, loanId: loan.id, method: input.method, allocations: allocation.allocations }),
      );
      const receipt: Receipt = {
        id: this.deps.ids.newId(),
        organizationId: context.organizationId,
        paymentId: payment.id,
        folio: await repositories.receiptSequence.next(context.organizationId),
        verificationCode: this.deps.verificationCodes.newCode(),
        issuedOn: today,
      };
      await repositories.receipts.save(receipt);
      await repositories.audit.record({
        organizationId: context.organizationId,
        actorId: context.actorId,
        action: "LOAN_SETTLED_EARLY",
        entity: "loan",
        entityId: loan.id,
        on: today,
        details: {
          loanCode: loan.code,
          paidCents: quote.total.toCents(),
          waivedInterestCents: quote.waivedInterest.toCents(),
          receiptFolio: receipt.folio,
          method: input.method,
        },
      });
      return { payment, receipt, loan: closed, replayed: false };
    });
  }

  private compute(loan: Loan, today: string) {
    // La mora se pone al día primero: la cotización debe incluir lo que ya se generó hasta hoy.
    const accrued = accrueLateFees(loan.balances, loan.lateFee, loan.graceDays, today).balances;
    return { accrued, quote: quoteEarlySettlement(accrued, loan.terms.startDate, today) };
  }
}
