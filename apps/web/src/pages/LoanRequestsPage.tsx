import { Pager } from "../components/Pager";
import type { DecideLoanRequestRequest, LoanRequestView, PageInfo } from "@app/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Badge, Button, Card, EmptyState, ErrorNotice, Field, Loading, Modal, PageHead, useToast, type Tone } from "../components/ui";
import { RiskBadge } from "../components/risk-guide";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { FREQUENCY_LABELS, formatCents, formatDate, whatsappLink } from "../lib/format";

export const REQUEST_STATUS: Record<LoanRequestView["status"], { label: string; tone: Tone }> = {
  PENDING: { label: "Por revisar", tone: "info" },
  APPROVED: { label: "Aprobado", tone: "ok" },
  REJECTED: { label: "Rechazado", tone: "danger" },
  CANCELLED: { label: "Retirado", tone: "neutral" },
};

/** Valores para abrir «Nuevo préstamo» con lo que pidió el cliente ya escrito (el prestamista decide el resto). */
export function newLoanLink(request: LoanRequestView): string {
  const params = new URLSearchParams({
    cliente: request.borrowerId,
    monto: (request.amountCents / 100).toFixed(2),
    cuotas: String(request.installments),
    frecuencia: request.paymentFrequency,
  });
  return `/prestamos/nuevo?${params.toString()}`;
}

function DecisionModal({ request, decision, onClose }: { request: LoanRequestView; decision: DecideLoanRequestRequest["decision"]; onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [note, setNote] = useState("");
  const rejecting = decision === "REJECT";

  const decide = useMutation({
    mutationFn: () => api(`/loan-requests/${request.id}/decision`, { method: "POST", body: { decision, note: note.trim() || undefined } }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["loan-requests"] });
      toast(rejecting ? "Pedido rechazado. El cliente verá tu motivo." : "Pedido aprobado. Ahora puedes crear el préstamo.");
      onClose();
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    decide.mutate();
  }

  return (
    <Modal title={`${rejecting ? "Rechazar" : "Aprobar"} pedido de ${request.borrowerName}`} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        {decide.isError ? <ErrorNotice error={decide.error} /> : null}
        <p>
          Pide <strong>{formatCents(request.amountCents)}</strong> en {request.installments} cuotas ({FREQUENCY_LABELS[request.paymentFrequency]?.toLowerCase()}).
        </p>
        {!rejecting ? <p className="muted small">Aprobar no crea el préstamo ni entrega dinero: es tu visto bueno para seguir. Después defines tú la tasa y las condiciones.</p> : null}
        <Field label={rejecting ? "Motivo (el cliente lo podrá leer)" : "Nota para el cliente (opcional)"}>
          {(props) => <textarea {...props} rows={3} maxLength={300} value={note} onChange={(event) => setNote(event.target.value)} />}
        </Field>
        <div className="modal-actions">
          <Button variant="secondary" type="button" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" variant={rejecting ? "secondary" : "accent"} loading={decide.isPending} disabled={rejecting && note.trim().length < 3}>
            {rejecting ? "Rechazar pedido" : "Aprobar pedido"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** Bandeja de pedidos que los clientes hacen desde su portal. El sistema solo informa; decide una persona. */
export function LoanRequestsPage() {
  const { can } = useAuth();
  const [pendingOnly, setPendingOnly] = useState(true);
  const [offset, setOffset] = useState(0);
  const [deciding, setDeciding] = useState<{ request: LoanRequestView; decision: DecideLoanRequestRequest["decision"] } | null>(null);
  const requests = useQuery({
    queryKey: ["loan-requests", pendingOnly, offset],
    queryFn: () => api<{ requests: LoanRequestView[]; page: PageInfo }>(`/loan-requests?offset=${offset}${pendingOnly ? "&status=PENDING" : ""}`),
    placeholderData: (previous) => previous,
  });
  const canDecide = can("loans:approve");

  return (
    <div className="stack">
      <PageHead title="Pedidos de clientes" subtitle="Préstamos que tus clientes piden desde su portal. Tú decides." />
      <div className="row" style={{ gap: 8 }}>
        <Button variant={pendingOnly ? "primary" : "secondary"} small onClick={() => {
            setPendingOnly(true);
            setOffset(0);
          }}>
          Por revisar
        </Button>
        <Button variant={pendingOnly ? "secondary" : "primary"} small onClick={() => {
            setPendingOnly(false);
            setOffset(0);
          }}>
          Todos
        </Button>
      </div>
      <Card>
        {requests.isPending ? (
          <Loading />
        ) : requests.isError ? (
          <ErrorNotice error={requests.error} />
        ) : requests.data.requests.length === 0 ? (
          <EmptyState title={pendingOnly ? "No hay pedidos por revisar" : "Todavía no hay pedidos"}>Cuando un cliente pida un préstamo desde su portal, aparecerá aquí.</EmptyState>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Cliente</th>
                  <th className="num">Pide</th>
                  <th>Motivo</th>
                  <th>Su situación hoy</th>
                  <th>Estado</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {requests.data.requests.map((request) => {
                  const status = REQUEST_STATUS[request.status];
                  const fromMarket = /mercado/i.test(request.purpose ?? "");
                  const whatsapp = whatsappLink(
                    request.borrowerPhone,
                    fromMarket
                      ? `Hola ${request.borrowerName.split(" ")[0]}, gracias por elegir nuestra oferta en CrediSmart. Te escribimos para revisar tu pedido y acordar cómo seguimos.`
                      : `Hola ${request.borrowerName.split(" ")[0]}, vimos tu pedido y queremos hablar contigo.`,
                  );
                  return (
                    <tr key={request.id}>
                      <td>
                        <Link to={`/clientes/${request.borrowerId}`}>{request.borrowerName}</Link>
                        <div className="muted small">{formatDate(request.createdOn)}</div>
                      </td>
                      <td className="num">
                        {formatCents(request.amountCents)}
                        <div className="muted small">
                          {request.installments} cuotas · {FREQUENCY_LABELS[request.paymentFrequency]?.toLowerCase()}
                        </div>
                      </td>
                      <td>{request.purpose ?? "—"}</td>
                      <td>
                        {request.activeLoans} {request.activeLoans === 1 ? "préstamo activo" : "préstamos activos"}
                        {request.maxDaysOverdue > 0 ? <div className="small" style={{ color: "var(--danger, #b42318)" }}>Atrasado {request.maxDaysOverdue} días</div> : null}
                        {request.risk ? (
                          <div style={{ marginTop: 6 }}>
                            <RiskBadge risk={request.risk} />
                            {request.risk.factors.filter((factor) => factor.effect === "BAD").slice(0, 2).map((factor) => (
                              <div key={factor.code} className="muted small">
                                {factor.label}
                              </div>
                            ))}
                          </div>
                        ) : null}
                      </td>
                      <td>
                        <Badge tone={status.tone}>{status.label}</Badge>
                        {request.decisionNote ? <div className="muted small">{request.decisionNote}</div> : null}
                      </td>
                      <td>
                        <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                          {whatsapp ? (
                            <a className="btn secondary small" href={whatsapp} target="_blank" rel="noreferrer">
                              WhatsApp
                            </a>
                          ) : null}
                          {request.status === "PENDING" && canDecide ? (
                            <>
                              <Button variant="accent" small onClick={() => setDeciding({ request, decision: "APPROVE" })}>
                                Aprobar
                              </Button>
                              <Button variant="secondary" small onClick={() => setDeciding({ request, decision: "REJECT" })}>
                                Rechazar
                              </Button>
                            </>
                          ) : null}
                          {request.status === "APPROVED" && can("loans:approve") ? (
                            <Link className="btn accent small" to={newLoanLink(request)}>
                              Crear préstamo
                            </Link>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <Pager page={requests.data?.page} onChange={setOffset} />
      </Card>
      {!canDecide ? <div className="notice">Solo el dueño aprueba o rechaza los pedidos. Tú puedes ver y contactar al cliente.</div> : null}
      {deciding ? <DecisionModal request={deciding.request} decision={deciding.decision} onClose={() => setDeciding(null)} /> : null}
    </div>
  );
}
