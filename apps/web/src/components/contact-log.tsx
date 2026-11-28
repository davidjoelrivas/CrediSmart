import { CONTACT_CHANNELS, CONTACT_OUTCOMES, type ContactView, type LogContactRequest } from "@app/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { api } from "../lib/api";
import { formatCents, formatDate } from "../lib/format";
import { centsToInput, parseLempiras } from "../lib/money-input";
import { Badge, Button, Card, EmptyState, ErrorNotice, Field, Loading, Modal, MoneyInput, useToast, type Tone } from "./ui";

export const CHANNEL_LABELS: Record<string, string> = {
  CALL: "Llamada",
  WHATSAPP: "WhatsApp",
  VISIT: "Visita",
  OTHER: "Otro medio",
};

export const OUTCOME_LABELS: Record<string, string> = {
  NO_ANSWER: "No contestó",
  SPOKE: "Hablamos",
  PROMISED: "Prometió pagar",
  REFUSED: "Se negó a pagar",
};

const PROMISE_LABELS: Record<string, { label: string; tone: Tone }> = {
  PENDING: { label: "Promesa pendiente", tone: "info" },
  KEPT: { label: "Promesa cumplida", tone: "ok" },
  BROKEN: { label: "Promesa incumplida", tone: "danger" },
};

/** Cuándo y cuánto prometió, con el estado de la promesa. */
export function PromiseNote({ contact }: { contact: ContactView }) {
  if (!contact.promisedOn || contact.promisedAmountCents === null || !contact.promiseStatus) {
    return null;
  }
  const status = PROMISE_LABELS[contact.promiseStatus]!;
  return (
    <span>
      {formatCents(contact.promisedAmountCents)} el {formatDate(contact.promisedOn)} <Badge tone={status.tone}>{status.label}</Badge>
    </span>
  );
}

const today = () => new Date().toLocaleDateString("en-CA");
const tomorrow = () => new Date(Date.now() + 24 * 60 * 60 * 1000).toLocaleDateString("en-CA");

/** Registra un intento de cobro: medio, qué respondió el cliente y, si prometió pagar, cuándo y cuánto. */
export function ContactModal({ loanId, loanCode, suggestedCents, onClose }: { loanId: string; loanCode: string; suggestedCents?: number; onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [channel, setChannel] = useState<(typeof CONTACT_CHANNELS)[number]>("CALL");
  const [outcome, setOutcome] = useState<(typeof CONTACT_OUTCOMES)[number]>("NO_ANSWER");
  const [note, setNote] = useState("");
  const [promisedOn, setPromisedOn] = useState(tomorrow());
  const [amount, setAmount] = useState(suggestedCents ? centsToInput(suggestedCents) : "");

  const promised = outcome === "PROMISED";
  const amountCents = parseLempiras(amount);
  const dateInPast = promisedOn < today();
  const invalidPromise = promised && (amountCents === null || amountCents <= 0 || !promisedOn || dateInPast);

  const save = useMutation({
    mutationFn: () => {
      const body: LogContactRequest = {
        channel,
        outcome,
        note: note.trim() || undefined,
        ...(promised ? { promisedOn, promisedAmountCents: amountCents ?? undefined } : {}),
      };
      return api(`/loans/${loanId}/contacts`, { method: "POST", body });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["contacts"] });
      toast("Contacto registrado.");
      onClose();
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    save.mutate();
  }

  return (
    <Modal title={`Registrar contacto · ${loanCode}`} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        {save.isError ? <ErrorNotice error={save.error} /> : null}
        <div className="form-grid">
          <Field label="¿Cómo lo contactaste?">
            {(props) => (
              <select {...props} value={channel} onChange={(event) => setChannel(event.target.value as typeof channel)}>
                {CONTACT_CHANNELS.map((value) => (
                  <option key={value} value={value}>
                    {CHANNEL_LABELS[value]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="¿Qué pasó?">
            {(props) => (
              <select {...props} value={outcome} onChange={(event) => setOutcome(event.target.value as typeof outcome)}>
                {CONTACT_OUTCOMES.map((value) => (
                  <option key={value} value={value}>
                    {OUTCOME_LABELS[value]}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
        {promised ? (
          <div className="form-grid">
            <Field label="¿Cuándo dijo que pagará?" error={dateInPast ? "La fecha no puede estar en el pasado" : null}>
              {(props) => <input {...props} type="date" value={promisedOn} min={today()} onChange={(event) => setPromisedOn(event.target.value)} />}
            </Field>
            <Field label="¿Cuánto dijo que pagará?" error={amount !== "" && (amountCents === null || amountCents <= 0) ? "Escribe un monto válido" : null}>
              {(props) => <MoneyInput {...props} value={amount} onChange={setAmount} />}
            </Field>
          </div>
        ) : null}
        <Field label="Nota (opcional)" hint="Lo que dijo el cliente, con tus palabras. Máximo 500 caracteres.">
          {(props) => <textarea {...props} rows={3} maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} />}
        </Field>
        <div className="modal-actions">
          <Button variant="secondary" type="button" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="accent" type="submit" loading={save.isPending} disabled={invalidPromise}>
            Guardar contacto
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** Historial de contactos de un préstamo, del más reciente al más antiguo. */
export function ContactHistoryCard({ loanId, loanCode, suggestedCents, canLog }: { loanId: string; loanCode: string; suggestedCents?: number; canLog: boolean }) {
  const [open, setOpen] = useState(false);
  const history = useQuery({
    queryKey: ["contacts", loanId],
    queryFn: () => api<{ contacts: ContactView[] }>(`/loans/${loanId}/contacts`),
    select: (data) => data.contacts,
  });

  return (
    <Card
      title="Contactos de cobranza"
      action={
        canLog ? (
          <Button variant="secondary" small onClick={() => setOpen(true)}>
            Registrar contacto
          </Button>
        ) : undefined
      }
    >
      {history.isPending ? (
        <Loading />
      ) : history.isError ? (
        <ErrorNotice error={history.error} />
      ) : history.data.length === 0 ? (
        <EmptyState title="Sin contactos todavía">Cuando llames, escribas o visites al cliente por este préstamo, anótalo aquí para no perder el hilo.</EmptyState>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Medio</th>
                <th>Resultado</th>
                <th>Nota</th>
              </tr>
            </thead>
            <tbody>
              {history.data.map((contact) => (
                <tr key={contact.id}>
                  <td>{formatDate(contact.createdOn)}</td>
                  <td>{CHANNEL_LABELS[contact.channel]}</td>
                  <td>
                    {OUTCOME_LABELS[contact.outcome]}
                    <div className="small">
                      <PromiseNote contact={contact} />
                    </div>
                  </td>
                  <td>{contact.note ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open ? <ContactModal loanId={loanId} loanCode={loanCode} suggestedCents={suggestedCents} onClose={() => setOpen(false)} /> : null}
    </Card>
  );
}
