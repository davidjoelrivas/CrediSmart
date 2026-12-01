export const PAYMENT_ACCOUNT_TYPES = ["SAVINGS", "CHECKING", "WALLET"] as const;
export type PaymentAccountType = (typeof PAYMENT_ACCOUNT_TYPES)[number];

/** Una cuenta del prestamista donde los clientes pueden depositar o transferir sus pagos. */
export interface PaymentAccount {
  id: string;
  organizationId: string;
  bankName: string;
  holderName: string;
  accountNumber: string;
  accountType: PaymentAccountType;
  active: boolean;
}
