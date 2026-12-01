import type { PaymentAccountView } from "@app/contracts";
import { ConflictError, NotFoundError, ValidationError } from "../../../shared/application/errors";
import type { Clock, IdGenerator, RequestContext, UnitOfWork } from "../../../shared/application/ports";
import type { Repositories } from "../../../shared/application/repositories";
import type { PaymentAccount, PaymentAccountType } from "../domain/payment-account";

const MAX_ACTIVE_ACCOUNTS = 10;

function viewOf(account: PaymentAccount): PaymentAccountView {
  return {
    id: account.id,
    bankName: account.bankName,
    holderName: account.holderName,
    accountNumber: account.accountNumber,
    accountType: account.accountType,
    active: account.active,
  };
}

export interface AddPaymentAccountInput {
  bankName: string;
  holderName: string;
  accountNumber: string;
  accountType: PaymentAccountType;
}

/** El dueño administra las cuentas donde recibe pagos; el cliente las consulta en su portal. */
export class PaymentAccounts {
  constructor(private readonly deps: { unitOfWork: UnitOfWork<Repositories>; clock: Clock; ids: IdGenerator }) {}

  async add(context: RequestContext, input: AddPaymentAccountInput): Promise<PaymentAccountView> {
    const bankName = input.bankName.trim();
    const holderName = input.holderName.trim();
    const accountNumber = input.accountNumber.trim();
    if (!bankName || !holderName || !accountNumber) {
      throw new ValidationError("Banco, titular y número de cuenta son obligatorios");
    }

    return this.deps.unitOfWork.run(async (repositories) => {
      const active = await repositories.paymentAccounts.list(context.organizationId, { activeOnly: true });
      if (active.length >= MAX_ACTIVE_ACCOUNTS) {
        throw new ConflictError(`Ya tienes ${MAX_ACTIVE_ACCOUNTS} cuentas activas; desactiva alguna antes de agregar otra`);
      }
      if (active.some((account) => account.bankName.toLowerCase() === bankName.toLowerCase() && account.accountNumber === accountNumber)) {
        throw new ConflictError("Esa cuenta ya está registrada");
      }
      const account: PaymentAccount = {
        id: this.deps.ids.newId(),
        organizationId: context.organizationId,
        bankName,
        holderName,
        accountNumber,
        accountType: input.accountType,
        active: true,
      };
      await repositories.paymentAccounts.save(account);
      await repositories.audit.record({
        organizationId: context.organizationId,
        actorId: context.actorId,
        action: "PAYMENT_ACCOUNT_ADDED",
        entity: "payment_account",
        entityId: account.id,
        on: this.deps.clock.today(),
        details: { bankName, accountType: input.accountType },
      });
      return viewOf(account);
    });
  }

  async deactivate(context: RequestContext, id: string): Promise<void> {
    await this.deps.unitOfWork.run(async (repositories) => {
      const account = await repositories.paymentAccounts.findById(context.organizationId, id);
      if (!account) {
        throw new NotFoundError("Cuenta de pago", id);
      }
      if (!account.active) {
        return;
      }
      await repositories.paymentAccounts.deactivate(context.organizationId, id);
      await repositories.audit.record({
        organizationId: context.organizationId,
        actorId: context.actorId,
        action: "PAYMENT_ACCOUNT_DEACTIVATED",
        entity: "payment_account",
        entityId: id,
        on: this.deps.clock.today(),
        details: { bankName: account.bankName },
      });
    });
  }
}

export class PaymentAccountQueries {
  constructor(private readonly deps: { repositories: Repositories }) {}

  /** Con `activeOnly`, lo que ve el cliente; sin él, todo lo que administra el dueño. */
  async list(context: RequestContext, options: { activeOnly: boolean }): Promise<PaymentAccountView[]> {
    const accounts = await this.deps.repositories.paymentAccounts.list(context.organizationId, options);
    return accounts.map(viewOf);
  }
}
