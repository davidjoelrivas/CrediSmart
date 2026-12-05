import { Pager } from "../components/Pager";
import type { PaymentReportView, PageInfo } from "@app/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Badge, Button, Card, EmptyState, ErrorNotice, Field, Loading, Modal, PageHead, useToast } from "../components/ui";
import { fileUrl } from "../components/documents";
import { api } from "../lib/api";
import { PAYMENT_METHOD_LABELS, formatCents, formatDate, labelOf } from "../lib/format";

export const REPORT_STATUS: Record<PaymentReportView["status"], { label: string; tone: "info" | "ok" | "danger" }> = {
  PENDING: { label: "Por revisar", tone: "info" },
  APPROVED: { label: "Aprobado", tone: "ok" },
  REJECTED: { label: "Rechazado", tone: "danger" },
};

function DecisionModal({ report, onClose }: { report: PaymentReportView; onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [note, setNote] = useState("");

  const decide = useMutation({
    mutationFn: (decision: "APPROVE" | "REJECT") => api(`/payment-reports/${report.id}/decision`, { method: "POST", body: { decision, note: note || undefined } }),
    onSuccess: (_, decision) => {
      void queryClient.invalidateQueries();
      toast(decision === "APPROVE" ? "Pago aprobado y registrado con su recibo." : "Reporte rechazado.");
      onClose();
    },
  });

  return (
    <Modal title={`Pago reportado · ${report.loanCode}`} onClose={onClose}>
      <div className="stack">
        {decide.isError ? <ErrorNotice error={decide.error} /> : null}
        <dl className="kv">
          <dt>Cliente</dt>
          <dd>{report.borrowerName}</dd>
          <dt>Monto</dt>
          <dd>{formatCents(report.amountCents)}</dd>
          <dt>Forma</dt>
          <dd>{labelOf(PAYMENT_METHOD_LABELS, report.method)}</dd>
          <dt>Referencia</dt>
          <dd>{report.reference ?? "—"}</dd>
          <dt>Fecha que indica</dt>
          <dd>{formatDate(report.paidOn)}</dd>
          <dt>Comentario</dt>
          <dd>{report.note ?? "—"}</dd>
          <dt>Comprobante</dt>
          <dd>
            {report.voucherId ? (
              <a href={fileUrl(report.voucherId)} target="_blank" rel="noreferrer">
                Ver foto o PDF
              </a>
            ) : (
              "No lo adjuntó"
            )}
          </dd>
        </dl>
        <div className="notice">
          Antes de aprobar, <strong>confirma que el dinero de verdad llegó</strong> (revisa tu banco o tu caja). Al aprobar se registra el pago, se reparte entre las cuotas y se emite el recibo.
        </div>
        <Field label="Nota" hint="Obligatoria si rechazas: el cliente la va a leer.">
          {(props) => <textarea {...props} rows={2} value={note} onChange={(event) => setNote(event.target.value)} />}
        </Field>
        <div className="modal-actions">
          <Button variant="danger" loading={decide.isPending} onClick={() => decide.mutate("REJECT")}>
            Rechazar
          </Button>
          <Button variant="accent" loading={decide.isPending} onClick={() => decide.mutate("APPROVE")}>
            Aprobar y registrar el pago
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/** Bandeja de pagos que los clientes avisan desde su portal. Un aviso no es un pago hasta que una persona lo aprueba. */
export function PaymentReportsPage() {
  const [filter, setFilter] = useState<"PENDING" | "ALL">("PENDING");
  const [offset, setOffset] = useState(0);
  const [open, setOpen] = useState<PaymentReportView | null>(null);
  const reports = useQuery({
    queryKey: ["payment-reports", filter, offset],
    queryFn: () => api<{ reports: PaymentReportView[]; page: PageInfo }>(`/payment-reports?offset=${offset}${filter === "PENDING" ? "&status=PENDING" : ""}`),
    placeholderData: (previous) => previous,
  });

  return (
    <div className="stack">
      <PageHead title="Pagos reportados" subtitle="Clientes que avisan que ya pagaron. Revisa que el dinero llegó antes de aprobar." />
      <div className="row tabs" role="tablist" aria-label="Filtrar pagos reportados">
        {(["PENDING", "ALL"] as const).map((item) => (
          <button key={item} role="tab" aria-selected={filter === item} className={`btn small ${filter === item ? "" : "secondary"}`} onClick={() => {
            setFilter(item);
            setOffset(0);
          }}>
            {item === "PENDING" ? "Por revisar" : "Todos"}
          </button>
        ))}
      </div>
      <Card>
        {reports.isPending ? (
          <Loading />
        ) : reports.isError ? (
          <ErrorNotice error={reports.error} />
        ) : reports.data.reports.length === 0 ? (
          <EmptyState title="No hay pagos por revisar">Cuando un cliente avise que pagó desde su portal, aparecerá aquí.</EmptyState>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Cliente</th>
                  <th>Préstamo</th>
                  <th>Forma</th>
                  <th>Fecha</th>
                  <th className="num">Monto</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {reports.data.reports.map((report) => (
                  <tr key={report.id}>
                    <td>
                      {report.status === "PENDING" ? (
                        <button className="btn ghost small" style={{ padding: 0, textDecoration: "underline" }} onClick={() => setOpen(report)}>
                          {report.borrowerName}
                        </button>
                      ) : (
                        report.borrowerName
                      )}
                      {report.reference ? <div className="muted small">Ref. {report.reference}</div> : null}
                      {report.voucherId ? (
                        <div className="small">
                          <a href={fileUrl(report.voucherId)} target="_blank" rel="noreferrer">
                            Ver comprobante
                          </a>
                        </div>
                      ) : null}
                    </td>
                    <td>
                      <Link to={`/prestamos/${report.loanId}`}>{report.loanCode}</Link>
                    </td>
                    <td>{labelOf(PAYMENT_METHOD_LABELS, report.method)}</td>
                    <td>{formatDate(report.paidOn)}</td>
                    <td className="num">{formatCents(report.amountCents)}</td>
                    <td>
                      <Badge tone={REPORT_STATUS[report.status].tone}>{REPORT_STATUS[report.status].label}</Badge>
                      {report.decisionNote ? <div className="muted small">{report.decisionNote}</div> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pager page={reports.data?.page} onChange={setOffset} />
      </Card>
      {open ? <DecisionModal report={open} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}
