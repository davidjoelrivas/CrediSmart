import { type CreateLoanRequestRequest, type LoanRequestView } from "@app/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { REQUEST_STATUS } from "../pages/LoanRequestsPage";
import { api } from "../lib/api";
import { FREQUENCY_LABELS, formatCents, formatDate } from "../lib/format";
import { parseLempiras } from "../lib/money-input";
import { Badge, Button, Card, ErrorNotice, Field, Modal, MoneyInput, useToast } from "./ui";
import { integerText } from "../lib/input-filters";

const KEY = ["portal-loan-requests"] as const;

export function RequestLoanModal({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [amount, setAmount] = useState("");
  const [installments, setInstallments] = useState("6");
  const [frequency, setFrequency] = useState<CreateLoanRequestRequest["paymentFrequency"]>("BIWEEKLY");
  const [purpose, setPurpose] = useState("");
  const cents = parseLempiras(amount);
  const count = Number(installments);
  const valid = cents !== null && cents > 0 && Number.isInteger(count) && count >= 1 && count <= 52;

  const send = useMutation({
    mutationFn: () => {
      const body: CreateLoanRequestRequest = { amountCents: cents!, installments: count, paymentFrequency: frequency, purpose: purpose.trim() || undefined };
      return api("/portal/loan-requests", { method: "POST", body });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: KEY });
      toast("Listo: tu prestamista recibió tu pedido y te responderá.");
      onClose();
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    send.mutate();
  }

  return (
    <Modal title="Pedir un préstamo" onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        {send.isError ? <ErrorNotice error={send.error} /> : null}
        <div className="notice">Esto es un pedido, no una aprobación. Tu prestamista lo revisa y te dice las condiciones (tasa y fechas) antes de entregarte nada.</div>
        <div className="form-grid">
          <Field label="¿Cuánto necesitas?" error={amount !== "" && cents === null ? "Escribe un monto válido" : null}>
            {(props) => <MoneyInput {...props} value={amount} onChange={setAmount} />}
          </Field>
          <Field label="¿Cada cuánto prefieres pagar?">
            {(props) => (
              <select {...props} value={frequency} onChange={(event) => setFrequency(event.target.value as typeof frequency)}>
                {(["WEEKLY", "BIWEEKLY", "MONTHLY"] as const).map((value) => (
                  <option key={value} value={value}>
                    {FREQUENCY_LABELS[value]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="¿En cuántas cuotas?" hint="Entre 1 y 52" error={installments !== "" && !(Number.isInteger(count) && count >= 1 && count <= 52) ? "Escribe un número entre 1 y 52" : null}>
            {(props) => <input {...props} inputMode="numeric" value={installments} onChange={(event) => setInstallments(integerText(event.target.value, 2))} />}
          </Field>
          <Field label="¿Para qué lo necesitas? (opcional)" wide>
            {(props) => <input {...props} value={purpose} maxLength={300} onChange={(event) => setPurpose(event.target.value)} />}
          </Field>
        </div>
        <div className="modal-actions">
          <Button variant="secondary" type="button" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" variant="accent" loading={send.isPending} disabled={!valid}>
            Enviar pedido
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** Los pedidos del cliente con su estado y la respuesta de su prestamista. */
export function MyLoanRequestsCard() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const requests = useQuery({
    queryKey: KEY,
    queryFn: () => api<{ requests: LoanRequestView[] }>("/portal/loan-requests"),
    select: (data) => data.requests,
  });
  const cancel = useMutation({
    mutationFn: (id: string) => api(`/portal/loan-requests/${id}/cancel`, { method: "POST" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: KEY });
      toast("Pedido retirado.");
    },
  });

  if (requests.isPending || requests.isError || requests.data.length === 0) {
    return null;
  }
  return (
    <Card title="Mis pedidos de préstamo">
      {cancel.isError ? <ErrorNotice error={cancel.error} /> : null}
      <div className="table-wrap compact">
        <table>
          <thead>
            <tr>
              <th>Fecha</th>
              <th className="num">Pediste</th>
              <th>Estado</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {requests.data.map((request) => {
              const status = REQUEST_STATUS[request.status];
              return (
                <tr key={request.id}>
                  <td>{formatDate(request.createdOn)}</td>
                  <td className="num">
                    {formatCents(request.amountCents)}
                    <div className="muted small">
                      {request.installments} cuotas · {FREQUENCY_LABELS[request.paymentFrequency]?.toLowerCase()}
                    </div>
                  </td>
                  <td>
                    <Badge tone={status.tone}>{status.label}</Badge>
                    {request.decisionNote ? <div className="muted small">{request.decisionNote}</div> : null}
                  </td>
                  <td>
                    {request.status === "PENDING" ? (
                      <Button variant="secondary" small loading={cancel.isPending && cancel.variables === request.id} onClick={() => cancel.mutate(request.id)}>
                        Retirar
                      </Button>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
