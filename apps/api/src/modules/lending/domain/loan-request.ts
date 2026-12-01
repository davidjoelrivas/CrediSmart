import type { Money } from "@app/domain";

export const REQUEST_FREQUENCIES = ["WEEKLY", "BIWEEKLY", "MONTHLY"] as const;
export type RequestFrequency = (typeof REQUEST_FREQUENCIES)[number];

export type LoanRequestStatus = "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";

/**
 * Lo que un cliente pide desde su portal: cuánto necesita y en cuántas cuotas le conviene pagar.
 * Es solo un pedido: el prestamista decide, y si aprueba, crea el préstamo con sus propias condiciones.
 */
export interface LoanRequest {
  id: string;
  organizationId: string;
  borrowerId: string;
  requestedBy: string;
  amount: Money;
  installments: number;
  paymentFrequency: RequestFrequency;
  purpose: string | null;
  status: LoanRequestStatus;
  decidedBy: string | null;
  decidedOn: string | null;
  decisionNote: string | null;
  /** Fecha en que se hizo (AAAA-MM-DD, hora de Honduras). */
  createdOn: string;
}

/** Un cliente puede tener pocos pedidos esperando respuesta a la vez, para que no llene la bandeja. */
export const MAX_PENDING_REQUESTS = 3;

/** Tope de sentido común para un pedido (L 5,000,000): evita errores de dedo, no es una regla de negocio. */
export const MAX_REQUEST_CENTS = 500_000_000;
export const MAX_REQUEST_INSTALLMENTS = 52;
