import type { NoticeStatus, PaymentAccountView, PaymentNoticeView, SubscriptionInvoiceView } from "@app/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { api, messageOf } from "../lib/api";
import { prepareFile } from "../lib/file-upload";
import { formatCents, formatDate } from "../lib/format";
import { Pager } from "./Pager";
import { VoucherReader } from "./voucher-reader";
import { Badge, Button, Card, EmptyState, ErrorNotice, Field, Loading, Modal, useToast } from "./ui";
import { ACCOUNT_TYPE_LABELS } from "./payment-accounts";

const METHOD_LABELS = { TRANSFER: "Transferencia", DEPOSIT: "Depósito en el banco" } as const;
const NOTICE_TONE: Record<NoticeStatus, "warn" | "ok" | "danger"> = { PENDING: "warn", CONFIRMED: "ok", REJECTED: "danger" };
const NOTICE_LABEL: Record<NoticeStatus, string> = { PENDING: "Por revisar", CONFIRMED: "Confirmado", REJECTED: "Rechazado" };

export const useMyNotices = () =>
  useQuery({ queryKey: ["billing", "notices"], queryFn: () => api<{ notices: PaymentNoticeView[] }>("/billing/notices"), select: (data) => data.notices });

/** A dónde pagar la suscripción: las cuentas de CrediSmart, con el número listo para copiar. */
export function PayHere() {
  const toast = useToast();
  const accounts = useQuery({ queryKey: ["billing", "payment-accounts"], queryFn: () => api<{ accounts: PaymentAccountView[] }>("/billing/payment-accounts"), select: (data) => data.accounts });
  if (accounts.isPending || accounts.isError) return null;
  if (accounts.data.length === 0) {
    return <p className="muted small">Para pagar, comunícate con CrediSmart: todavía no hay una cuenta registrada aquí.</p>;
  }
  return (
    <div className="stack">
      <p className="small" style={{ margin: 0 }}>
        <strong>Cómo pagar:</strong> transfiere o deposita a una de estas cuentas y luego toca <em>«Ya pagué»</em> en la factura con el número de la transferencia.
      </p>
      <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {accounts.data.map((account) => (
          <li key={account.id} className="row" style={{ justifyContent: "space-between", alignItems: "center", padding: "0.4rem 0", borderTop: "1px solid var(--line, #e3e8e8)" }}>
            <span>
              <strong>{account.bankName}</strong> · {ACCOUNT_TYPE_LABELS[account.accountType]}
              <br />
              <span className="small muted">
                {account.holderName} · {account.accountNumber}
              </span>
            </span>
            <Button variant="secondary" small onClick={() => navigator.clipboard.writeText(account.accountNumber).then(() => toast("Número copiado."), () => toast("No se pudo copiar.", "danger"))}>
              Copiar número
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** El prestamista avisa que ya pagó una factura: referencia, fecha y, si quiere, el comprobante. */
export function ReportPaymentModal({ invoice, onClose }: { invoice: SubscriptionInvoiceView; onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState({ paidOn: new Date().toLocaleDateString("en-CA"), method: "TRANSFER" as "TRANSFER" | "DEPOSIT", reference: "", note: "" });
  const [voucher, setVoucher] = useState<File | null>(null);
  const report = useMutation({
    mutationFn: async () => {
      // El comprobante se prepara ANTES de avisar: si no sirve, se dice ahora y no se envía nada a medias.
      const prepared = voucher ? await prepareFile(voucher) : null;
      return api(`/billing/invoices/${invoice.id}/notice`, { method: "POST", body: { ...form, note: form.note || undefined, voucher: prepared ?? undefined }, timeoutMs: 60_000 });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["billing"] });
      toast("Aviso enviado. CrediSmart lo revisa y te confirma.");
      onClose();
    },
  });
  return (
    <Modal title={`Avisar el pago de ${invoice.period}`} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          report.mutate();
        }}
      >
        {report.isError ? <ErrorNotice error={report.error} /> : null}
        <p style={{ margin: 0 }}>
          Factura de <strong>{formatCents(invoice.amountCents)}</strong>. Cuando CrediSmart vea el pago en su banco, la marca como pagada.
        </p>
        <div className="form-grid">
          <Field label="Cómo pagaste">
            {(props) => (
              <select {...props} value={form.method} onChange={(event) => setForm({ ...form, method: event.target.value as "TRANSFER" | "DEPOSIT" })}>
                {Object.entries(METHOD_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Fecha del pago">{(props) => <input {...props} type="date" value={form.paidOn} max={new Date().toLocaleDateString("en-CA")} onChange={(event) => setForm({ ...form, paidOn: event.target.value })} />}</Field>
          <Field label="Número de la transferencia o del depósito" wide>
            {(props) => <input {...props} value={form.reference} maxLength={80} onChange={(event) => setForm({ ...form, reference: event.target.value })} />}
          </Field>
          <Field label="Nota (opcional)" wide>
            {(props) => <input {...props} value={form.note} maxLength={300} onChange={(event) => setForm({ ...form, note: event.target.value })} />}
          </Field>
          <Field label="Foto o PDF del comprobante (opcional)" wide>
            {(props) => <input {...props} type="file" accept="image/jpeg,image/png,application/pdf" onChange={(event) => setVoucher(event.target.files?.[0] ?? null)} />}
          </Field>
          <div className="field wide">
            <VoucherReader
              file={voucher}
              today={new Date().toLocaleDateString("en-CA")}
              expectedCents={invoice.amountCents}
              onUse={(found) => setForm((previous) => ({ ...previous, paidOn: found.paidOn ?? previous.paidOn, reference: found.reference ?? previous.reference }))}
            />
          </div>
        </div>
        <div className="modal-actions">
          <Button variant="secondary" type="button" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" loading={report.isPending} disabled={form.reference.trim().length < 3 || !form.paidOn}>
            Avisar mi pago
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** La plataforma revisa los avisos de pago: los compara con su banco y los confirma o los rechaza con un motivo. */
export function NoticesQueue() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [offset, setOffset] = useState(0);
  const [rejecting, setRejecting] = useState<PaymentNoticeView | null>(null);
  const notices = useQuery({
    queryKey: ["platform", "billing", "notices", offset],
    queryFn: () => api<{ notices: PaymentNoticeView[]; page: { total: number; limit: number; offset: number } }>(`/platform/billing/notices?status=PENDING&offset=${offset}`),
    placeholderData: (previous) => previous,
  });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ["platform", "billing"] });
  const confirm = useMutation({
    mutationFn: (id: string) => api(`/platform/billing/notices/${id}/confirm`, { method: "POST" }),
    onSuccess: () => {
      refresh();
      toast("Pago confirmado: la factura quedó pagada.");
    },
  });
  return (
    <Card title="Avisos de pago por revisar">
      <p className="muted small">Un prestamista pagó a una de tus cuentas y avisó. Compáralo con tu banco y confirma, o recházalo con el motivo.</p>
      {confirm.isError ? (
        <div className="notice danger" role="alert">
          {messageOf(confirm.error)}
        </div>
      ) : null}
      {notices.isPending ? (
        <Loading />
      ) : notices.isError ? (
        <ErrorNotice error={notices.error} />
      ) : notices.data.notices.length === 0 ? (
        <EmptyState title="No hay avisos por revisar">Cuando un prestamista avise un pago, lo verás aquí.</EmptyState>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Prestamista</th>
                <th>Factura</th>
                <th className="num">Monto</th>
                <th>Pago</th>
                <th>Referencia</th>
                <th>
                  <span className="sr-only">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {notices.data.notices.map((notice) => (
                <tr key={notice.id}>
                  <td>{notice.organizationName}</td>
                  <td>{notice.period}</td>
                  <td className="num">{formatCents(notice.amountCents)}</td>
                  <td>
                    {METHOD_LABELS[notice.method]}
                    <div className="muted small">{formatDate(notice.paidOn)}</div>
                  </td>
                  <td>
                    {notice.reference}
                    {notice.note ? <div className="muted small">{notice.note}</div> : null}
                    {notice.hasVoucher ? (
                      <div className="small">
                        <a href={`/api/v1/platform/billing/notices/${notice.id}/voucher`} target="_blank" rel="noreferrer">
                          Ver comprobante
                        </a>
                      </div>
                    ) : null}
                  </td>
                  <td>
                    <div className="row">
                      <Button small loading={confirm.isPending && confirm.variables === notice.id} onClick={() => confirm.mutate(notice.id)}>
                        Confirmar pago
                      </Button>
                      <Button small variant="secondary" onClick={() => setRejecting(notice)}>
                        Rechazar
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pager page={notices.data?.page} onChange={setOffset} />
      {rejecting ? <RejectNoticeModal notice={rejecting} onClose={() => setRejecting(null)} onDone={refresh} /> : null}
    </Card>
  );
}

function RejectNoticeModal({ notice, onClose, onDone }: { notice: PaymentNoticeView; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [note, setNote] = useState("");
  const reject = useMutation({
    mutationFn: () => api(`/platform/billing/notices/${notice.id}/reject`, { method: "POST", body: { note } }),
    onSuccess: () => {
      onDone();
      toast("Aviso rechazado. El dueño recibe el motivo.");
      onClose();
    },
  });
  return (
    <Modal title={`Rechazar el aviso de ${notice.organizationName}`} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          reject.mutate();
        }}
      >
        {reject.isError ? <ErrorNotice error={reject.error} /> : null}
        <Field label="Motivo" hint="El dueño del prestamista lo lee en su campana.">
          {(props) => <input {...props} value={note} maxLength={300} onChange={(event) => setNote(event.target.value)} />}
        </Field>
        <div className="modal-actions">
          <Button variant="secondary" type="button" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" variant="accent" loading={reject.isPending} disabled={note.trim().length < 5}>
            Rechazar aviso
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** Cómo va el aviso de pago de una factura (para la tabla de «Mi suscripción»). */
export function NoticeState({ notice }: { notice: PaymentNoticeView }) {
  return (
    <span className="small">
      <Badge tone={NOTICE_TONE[notice.status]}>Aviso {NOTICE_LABEL[notice.status].toLowerCase()}</Badge>
      {notice.status === "REJECTED" && notice.decisionNote ? <div className="muted">{notice.decisionNote}</div> : null}
    </span>
  );
}
