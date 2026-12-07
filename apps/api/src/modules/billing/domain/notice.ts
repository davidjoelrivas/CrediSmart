import type { NoticeMethod, NoticeStatus } from "@app/contracts";

/** Aviso de un prestamista: «ya pagué esta factura». No mueve nada hasta que el administrador lo confirma. */
export interface PaymentNotice {
  id: string;
  organizationId: string;
  invoiceId: string;
  reportedBy: string;
  amountCents: number;
  method: NoticeMethod;
  reference: string;
  paidOn: string;
  note: string | null;
  status: NoticeStatus;
  decidedBy: string | null;
  decidedOn: string | null;
  decisionNote: string | null;
  createdOn: string;
}

/** El aviso con lo que hace falta para mostrarlo: de quién es y a qué factura corresponde. */
export interface PaymentNoticeDetail extends PaymentNotice {
  organizationName: string;
  period: string;
  hasVoucher: boolean;
}

export interface NoticeVoucher {
  filename: string;
  contentType: string;
  content: Buffer;
}
