import type { Money } from "@app/domain";

export const CONTACT_CHANNELS = ["CALL", "WHATSAPP", "VISIT", "OTHER"] as const;
export type ContactChannel = (typeof CONTACT_CHANNELS)[number];

export const CONTACT_OUTCOMES = ["NO_ANSWER", "SPOKE", "PROMISED", "REFUSED"] as const;
export type ContactOutcome = (typeof CONTACT_OUTCOMES)[number];

/** Un intento de cobro a un cliente atrasado. Es un historial: no se edita ni se borra. */
export interface CollectionContact {
  id: string;
  organizationId: string;
  loanId: string;
  contactedBy: string;
  channel: ContactChannel;
  outcome: ContactOutcome;
  note: string | null;
  /** Solo cuando el resultado es una promesa de pago. */
  promisedOn: string | null;
  promisedAmount: Money | null;
  createdOn: string;
}
