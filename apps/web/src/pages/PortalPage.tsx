import { PAYMENT_METHODS, type LoanDetailView, type LoanSummaryView, type PaymentReportView } from "@app/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { MyLoanRequestsCard, RequestLoanModal } from "../components/loan-request-client";
import { PortalAccountsCard } from "../components/payment-accounts";
import { LoanStatusBadge, LoansTable } from "../components/loan-parts";
import { Badge, Button, Card, ErrorNotice, Field, Loading, Modal, MoneyInput, PageHead, Stat, useToast } from "../components/ui";
import { FileProblem, formatBytes, prepareFile } from "../lib/file-upload";
import { parseLempiras } from "../lib/money-input";
import { REPORT_STATUS } from "./PaymentReportsPage";
import { api } from "../lib/api";
import { INSTALLMENT_STATUS_LABELS, PAYMENT_METHOD_LABELS, formatCents, formatDate, labelOf } from "../lib/format";
import { keys } from "../lib/queries";
import { MyCertificatesCard } from "../components/certificates";
import { VoucherReader } from "../components/voucher-reader";

/** Lo que ve el cliente final: sus préstamos, cuánto debe y cuándo paga. Nada de otros clientes. */
export function PortalPage() {
  const [requesting, setRequesting] = useState(false);
  const loans = useQuery({
    queryKey: keys.portalLoans,
    queryFn: () => api<{ loans: LoanSummaryView[] }>("/portal/loans"),
    select: (data) => data.loans,
  });

  if (loans.isPending) {
    return <Loading />;
  }
  if (loans.isError) {
    return <ErrorNotice error={loans.error} />;
  }
  const active = loans.data.filter((loan) => loan.status === "ACTIVE");
  const owed = active.reduce((sum, loan) => sum + loan.outstandingCents, 0);
  const next = active.filter((loan) => loan.nextDueDate).sort((a, b) => a.nextDueDate!.localeCompare(b.nextDueDate!))[0];

  return (
    <div className="stack">
      <PageHead title="Mis préstamos" subtitle="Consulta cuánto debes y cuándo toca pagar.">
        <Button variant="accent" onClick={() => setRequesting(true)}>
          Pedir un préstamo
        </Button>
      </PageHead>
      <div className="grid cols-3">
        <Stat label="Debes en total" value={formatCents(owed)} />
        <Stat label="Próximo pago" value={next ? formatDate(next.nextDueDate) : "—"} hint={next ? formatCents(next.nextDueCents) : "Estás al día"} />
        <Stat label="Préstamos activos" value={active.length} />
      </div>
      <Card>
        <LoansTable loans={loans.data} hrefBase="/portal/prestamos" showBorrower={false} />
      </Card>
      <MyLoanRequestsCard />
      <MyCertificatesCard />
      {requesting ? <RequestLoanModal onClose={() => setRequesting(false)} /> : null}
    </div>
  );
}

function ReportModal({ loan, onClose }: { loan: LoanDetailView; onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [amount, setAmount] = useState((Math.min(loan.nextDueCents, loan.outstandingCents) / 100).toFixed(2));
  const [method, setMethod] = useState<(typeof PAYMENT_METHODS)[number]>("TRANSFER");
  const [reference, setReference] = useState("");
  const [paidOn, setPaidOn] = useState(new Date().toLocaleDateString("en-CA"));
  const [note, setNote] = useState("");
  const [voucher, setVoucher] = useState<File | null>(null);
  const [voucherProblem, setVoucherProblem] = useState<string | null>(null);
  const cents = parseLempiras(amount);

  const report = useMutation({
    mutationFn: async () => {
      // El comprobante se prepara ANTES de avisar: si no sirve, se dice ahora y no se envía nada a medias.
      const prepared = voucher ? await prepareFile(voucher) : null;
      const created = await api<{ report: { id: string } }>("/portal/payment-reports", {
        method: "POST",
        body: { loanId: loan.id, amountCents: cents, method, reference: reference || undefined, paidOn, note: note || undefined },
      });
      let voucherSaved = true;
      if (prepared) {
        try {
          await api(`/portal/payment-reports/${created.report.id}/voucher`, { method: "POST", body: prepared, timeoutMs: 60_000 });
        } catch {
          voucherSaved = false;
        }
      }
      return { voucherSaved };
    },
    onSuccess: ({ voucherSaved }) => {
      void queryClient.invalidateQueries();
      toast(
        voucherSaved
          ? "Listo: avisamos a tu prestamista. Te confirmará cuando revise tu pago."
          : "Avisamos a tu prestamista, pero no se pudo subir la foto. Muéstrasela cuando te la pida.",
        voucherSaved ? undefined : "danger",
      );
      onClose();
    },
    onError: (error) => setVoucherProblem(error instanceof FileProblem ? error.message : null),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    report.mutate();
  }

  return (
    <Modal title={`Reportar un pago · ${loan.code}`} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        {voucherProblem ? <div className="notice danger">{voucherProblem}</div> : null}
        {report.isError && !voucherProblem ? <ErrorNotice error={report.error} /> : null}
        <div className="notice">Esto es un aviso: tu prestamista confirmará que recibió el dinero y entonces se registra tu pago y se emite tu recibo.</div>
        <div className="form-grid">
          <Field label="¿Cuánto pagaste?" error={amount !== "" && cents === null ? "Escribe un monto válido" : null}>
            {(props) => <MoneyInput {...props} value={amount} onChange={setAmount} />}
          </Field>
          <Field label="¿Cómo pagaste?">
            {(props) => (
              <select {...props} value={method} onChange={(event) => setMethod(event.target.value as typeof method)}>
                {PAYMENT_METHODS.map((item) => (
                  <option key={item} value={item}>
                    {labelOf(PAYMENT_METHOD_LABELS, item)}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Fecha en que pagaste">
            {(props) => <input {...props} type="date" value={paidOn} max={new Date().toLocaleDateString("en-CA")} onChange={(event) => setPaidOn(event.target.value)} />}
          </Field>
          {method !== "CASH" ? (
            <Field label="Número de referencia" hint="El que sale en tu comprobante">
              {(props) => <input {...props} value={reference} onChange={(event) => setReference(event.target.value)} />}
            </Field>
          ) : null}
          <Field label="Comentario (opcional)" wide>
            {(props) => <input {...props} value={note} maxLength={300} onChange={(event) => setNote(event.target.value)} />}
          </Field>
          <Field label="Foto o PDF del comprobante (opcional)" hint="Ayuda a que tu prestamista lo confirme más rápido. Hasta 2 MB." wide>
            {(props) => (
              <input
                {...props}
                type="file"
                accept="image/jpeg,image/png,application/pdf"
                onChange={(event) => {
                  setVoucherProblem(null);
                  setVoucher(event.target.files?.[0] ?? null);
                }}
              />
            )}
          </Field>
          {voucher ? <p className="muted small">Se enviará: {voucher.name} ({formatBytes(voucher.size)})</p> : null}
          <div className="field wide">
            <VoucherReader
              file={voucher}
              today={new Date().toLocaleDateString("en-CA")}
              onUse={(found) => {
                if (found.amountCents !== null) setAmount((found.amountCents / 100).toFixed(2));
                if (found.paidOn) setPaidOn(found.paidOn);
                if (found.reference) setReference(found.reference);
              }}
            />
          </div>
        </div>
        <div className="modal-actions">
          <Button variant="secondary" type="button" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" variant="accent" loading={report.isPending} disabled={!cents || cents <= 0}>
            Avisar mi pago
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function PortalLoanPage() {
  const { id = "" } = useParams();
  const [reporting, setReporting] = useState(false);
  const reports = useQuery({
    queryKey: ["portal-reports"],
    queryFn: () => api<{ reports: PaymentReportView[] }>("/portal/payment-reports"),
    select: (data) => data.reports,
  });
  const loan = useQuery({
    queryKey: ["portal-loan", id],
    queryFn: () => api<{ loan: LoanDetailView }>(`/portal/loans/${id}`),
    select: (data) => data.loan,
  });

  if (loan.isPending) {
    return <Loading />;
  }
  if (loan.isError) {
    return <ErrorNotice error={loan.error} />;
  }
  const data = loan.data;
  const myReports = (reports.data ?? []).filter((item) => item.loanId === data.id);

  return (
    <div className="stack">
      <PageHead title={`Préstamo ${data.code}`} subtitle={<Link to="/portal">← Mis préstamos</Link>}>
        <LoanStatusBadge status={data.status} daysOverdue={data.daysOverdue} />
        <a className="btn secondary" href={`/api/v1/portal/loans/${data.id}/contract.pdf`} target="_blank" rel="noreferrer">
          Descargar contrato
        </a>
        {data.status === "PAID_OFF" ? (
          <a className="btn accent" href={`/api/v1/portal/loans/${data.id}/cancellation.pdf`} target="_blank" rel="noreferrer">
            Constancia de cancelación
          </a>
        ) : null}
        {data.status === "ACTIVE" ? (
          <Button variant="accent" onClick={() => setReporting(true)}>
            Reportar un pago
          </Button>
        ) : null}
      </PageHead>
      <div className="grid cols-3">
        <Stat label="Monto prestado" value={formatCents(data.principalCents)} />
        <Stat label="Debes" value={formatCents(data.outstandingCents)} />
        <Stat label="Próxima cuota" value={data.nextDueDate ? formatDate(data.nextDueDate) : "—"} hint={data.nextDueDate ? formatCents(data.nextDueCents) : undefined} tone={data.daysOverdue > 0 ? "danger" : undefined} />
      </div>
      {data.status === "ACTIVE" ? <PortalAccountsCard /> : null}
      <Card title="Tus cuotas">
        <div className="table-wrap compact">
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Vence</th>
                <th>Estado</th>
                <th className="num">Cuota</th>
                <th className="num">Falta</th>
              </tr>
            </thead>
            <tbody>
              {data.installmentsDetail.map((row) => (
                <tr key={row.number} className={row.isOverdue ? "is-overdue" : undefined}>
                  <td>{row.number}</td>
                  <td>{formatDate(row.dueDate)}</td>
                  <td>
                    <Badge tone={row.status === "PAID" ? "ok" : row.isOverdue ? "danger" : "neutral"}>
                      {row.isOverdue && row.status !== "PAID" ? "Vencida" : labelOf(INSTALLMENT_STATUS_LABELS, row.status)}
                    </Badge>
                  </td>
                  <td className="num">{formatCents(row.principalDueCents + row.interestDueCents + row.lateFeeDueCents)}</td>
                  <td className="num">{formatCents(row.outstandingCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      {myReports.length > 0 ? (
        <Card title="Pagos que avisaste">
          <div className="table-wrap compact">
            <table>
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Estado</th>
                  <th className="num">Monto</th>
                </tr>
              </thead>
              <tbody>
                {myReports.map((item) => (
                  <tr key={item.id}>
                    <td>{formatDate(item.paidOn)}</td>
                    <td>
                      <Badge tone={REPORT_STATUS[item.status].tone}>{REPORT_STATUS[item.status].label}</Badge>
                      {item.decisionNote ? <div className="muted small">{item.decisionNote}</div> : null}
                    </td>
                    <td className="num">
                      {formatCents(item.amountCents)}
                      {item.voucherId ? (
                        <div className="small">
                          <a href={`/api/v1/portal/payment-reports/${item.id}/voucher`} target="_blank" rel="noreferrer">
                            Ver mi comprobante
                          </a>
                        </div>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}
      <Card title="Tus pagos">
        {data.payments.length === 0 ? (
          <p className="muted">Aún no has hecho pagos.</p>
        ) : (
          <div className="table-wrap compact">
            <table>
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Forma</th>
                  <th>Recibo</th>
                  <th className="num">Monto</th>
                </tr>
              </thead>
              <tbody>
                {data.payments
                  .filter((payment) => !payment.isReversal)
                  .map((payment) => (
                    <tr key={payment.id}>
                      <td>{formatDate(payment.receivedOn)}</td>
                      <td>{labelOf(PAYMENT_METHOD_LABELS, payment.method)}</td>
                      <td>
                        {payment.receiptFolio ? (
                          <a href={`/api/v1/portal/payments/${payment.id}/receipt.pdf`} target="_blank" rel="noreferrer">
                            {payment.receiptFolio}
                          </a>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="num">{formatCents(payment.amountCents)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {reporting ? <ReportModal loan={data} onClose={() => setReporting(false)} /> : null}
    </div>
  );
}
