import { PAYMENT_METHODS, type LoanDetailView, type PaymentLocationView, type PaymentResult, type PaymentView, type SettlementQuoteView } from "@app/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { ContactHistoryCard } from "../components/contact-log";
import { LoanStatusBadge } from "../components/loan-parts";
import { DocumentsCard } from "../components/documents";
import { GuarantorCard } from "../components/people-cards";
import { LoanAlertCard } from "../components/trust";
import { Badge, Button, Card, ErrorNotice, Field, Loading, Modal, MoneyInput, PageHead, Stat, useToast } from "../components/ui";
import { ApiError, api, newIdempotencyKey } from "../lib/api";
import { currentLocation, mapLink, type CapturedLocation } from "../lib/geolocation";
import { offlineQueue } from "../lib/offline-queue";
import { useAuth } from "../lib/auth";
import { useVocabulary } from "../lib/vocabulary";
import {
  FREQUENCY_ADJECTIVES,
  INSTALLMENT_STATUS_LABELS,
  INTEREST_METHOD_LABELS,
  PAYMENT_METHOD_LABELS,
  formatBp,
  formatCents,
  formatDate,
  labelOf,
  receiptWhatsappLink,
} from "../lib/format";
import { centsToInput, parseLempiras } from "../lib/money-input";
import { useLoan } from "../lib/queries";
import { integerText } from "../lib/input-filters";

const receiptPdfUrl = (paymentId: string) => `/api/v1/payments/${paymentId}/receipt.pdf`;

function DisburseModal({ loan, onClose }: { loan: LoanDetailView; onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [method, setMethod] = useState<"CASH" | "TRANSFER">("CASH");
  const disburse = useMutation({
    mutationFn: () => api(`/loans/${loan.id}/disburse`, { method: "POST", body: { method } }),
    onSuccess: () => {
      void queryClient.invalidateQueries();
      toast(`Se entregaron ${formatCents(loan.principalCents)} a ${loan.borrowerName}.`);
      onClose();
    },
  });

  return (
    <Modal title={`Desembolsar ${loan.code}`} onClose={onClose}>
      <div className="stack">
        {disburse.isError ? <ErrorNotice error={disburse.error} /> : null}
        <p>
          Vas a entregar <strong>{formatCents(loan.principalCents)}</strong> a <strong>{loan.borrowerName}</strong>. Confirma solo cuando el contrato ya esté firmado: esto mueve el dinero en tu contabilidad.
        </p>
        <Field label="¿De dónde sale el dinero?">
          {(props) => (
            <select {...props} value={method} onChange={(event) => setMethod(event.target.value as "CASH" | "TRANSFER")}>
              <option value="CASH">Efectivo (caja)</option>
              <option value="TRANSFER">Transferencia (bancos)</option>
            </select>
          )}
        </Field>
        <div className="modal-actions">
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="accent" loading={disburse.isPending} onClick={() => disburse.mutate()}>
            Confirmar desembolso
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/** Entregar el artículo de una venta a plazos: no sale dinero; si hubo prima, se dice cómo se cobró. */
function DeliverModal({ loan, onClose }: { loan: LoanDetailView; onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const sale = loan.sale!;
  const [method, setMethod] = useState<"CASH" | "TRANSFER" | "DEPOSIT">("CASH");
  const deliver = useMutation({
    mutationFn: () => api(`/loans/${loan.id}/deliver`, { method: "POST", body: { downPaymentMethod: method } }),
    onSuccess: () => {
      void queryClient.invalidateQueries();
      toast(`${sale.itemName} entregado a ${loan.borrowerName}. Ya corren sus cuotas.`);
      onClose();
    },
  });

  return (
    <Modal title={`Entregar el artículo de ${loan.code}`} onClose={onClose}>
      <div className="stack">
        {deliver.isError ? <ErrorNotice error={deliver.error} /> : null}
        <p>
          Vas a entregar <strong>{sale.itemName}</strong> a <strong>{loan.borrowerName}</strong>. No sale dinero de caja: tu contabilidad registra la venta por {formatCents(sale.priceCents)}
          {sale.downPaymentCents > 0 ? <> y la prima que cobras hoy</> : null}, y el saldo de {formatCents(sale.financedCents)} pasa a tu cartera. Confirma solo cuando el contrato ya esté
          firmado.
        </p>
        {sale.downPaymentCents > 0 ? (
          <Field label={`¿Cómo se cobró la prima de ${formatCents(sale.downPaymentCents)}?`}>
            {(props) => (
              <select {...props} value={method} onChange={(event) => setMethod(event.target.value as "CASH" | "TRANSFER" | "DEPOSIT")}>
                <option value="CASH">Efectivo (caja)</option>
                <option value="TRANSFER">Transferencia (bancos)</option>
                <option value="DEPOSIT">Depósito (bancos)</option>
              </select>
            )}
          </Field>
        ) : (
          <p className="muted small">Esta venta no lleva prima.</p>
        )}
        <div className="modal-actions">
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="accent" loading={deliver.isPending} onClick={() => deliver.mutate()}>
            Confirmar entrega
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function PaymentModal({ loan, onClose }: { loan: LoanDetailView; onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  // Una clave por cada intento de cobro: si la red falla y se repite, el cobro no se duplica.
  const [idempotencyKey] = useState(newIdempotencyKey);
  const [amount, setAmount] = useState(centsToInput(Math.min(loan.nextDueCents, loan.outstandingCents)));
  const [method, setMethod] = useState<(typeof PAYMENT_METHODS)[number]>("CASH");
  const [reference, setReference] = useState("");
  const [receivedOn, setReceivedOn] = useState(new Date().toLocaleDateString("en-CA"));
  const [done, setDone] = useState<PaymentResult | null>(null);
  const [savedOffline, setSavedOffline] = useState(false);
  // La ubicación es opcional y se decide en cada cobro: nunca viene marcada de antemano.
  const [shareLocation, setShareLocation] = useState(false);
  const captured = useRef<CapturedLocation | null>(null);
  const { user } = useAuth();

  const cents = parseLempiras(amount);
  const pay = useMutation({
    mutationFn: async () => {
      captured.current = shareLocation ? await currentLocation() : null;
      if (shareLocation && !captured.current) {
        toast("No se pudo leer tu ubicación. El cobro se registra sin ella.");
      }
      return api<PaymentResult>("/payments", {
        method: "POST",
        body: { loanId: loan.id, amountCents: cents, method, reference: reference || undefined, receivedOn, idempotencyKey, location: captured.current ?? undefined },
        timeoutMs: 12_000,
      });
    },
    onSuccess: (result) => {
      void queryClient.invalidateQueries();
      setDone(result);
    },
    onError: (error) => {
      // Sin internet: el cobro no se pierde. Se guarda en este equipo con la MISMA clave de idempotencia y se envía solo.
      if (error instanceof ApiError && error.status === 0 && user && cents) {
        offlineQueue.enqueue({
          id: idempotencyKey,
          userId: user.id,
          loanId: loan.id,
          loanCode: loan.code,
          borrowerName: loan.borrowerName,
          amountCents: cents,
          method,
          reference: reference || undefined,
          receivedOn,
          location: captured.current ?? undefined,
        });
        setSavedOffline(true);
      }
    },
  });

  if (savedOffline) {
    return (
      <Modal title="Cobro guardado sin conexión" onClose={onClose}>
        <div className="stack">
          <div className="notice warn">
            No hay conexión con el servidor, pero <strong>el cobro de {formatCents(cents ?? 0)} quedó guardado en este equipo</strong>. Se enviará solo cuando vuelva el internet y entonces se emite el recibo.
          </div>
          <p className="muted small">No lo registres de nuevo: se enviaría dos veces. Puedes ver los cobros pendientes en el aviso de arriba.</p>
          <div className="modal-actions">
            <Button variant="accent" onClick={onClose}>
              Entendido
            </Button>
          </div>
        </div>
      </Modal>
    );
  }

  if (done) {
    return (
      <Modal title="Pago registrado" onClose={onClose}>
        <div className="stack">
          <div className="notice ok">
            Se recibieron {formatCents(cents ?? 0)}. Recibo REC-{String(done.receipt.folio).padStart(6, "0")} emitido.
          </div>
          {done.loanStatus === "PAID_OFF" ? <div className="notice ok">¡Este préstamo quedó totalmente pagado!</div> : null}
          <div className="modal-actions">
            <Button variant="secondary" onClick={onClose}>
              Cerrar
            </Button>
            <a
              className="btn secondary"
              href={receiptWhatsappLink({ folio: `REC-${String(done.receipt.folio).padStart(6, "0")}`, amountCents: cents ?? 0, date: receivedOn, code: done.receipt.verificationCode, loanCode: loan.code })}
              target="_blank"
              rel="noreferrer"
            >
              Enviar por WhatsApp
            </a>
            <a className="btn accent" href={receiptPdfUrl(done.paymentId)} target="_blank" rel="noreferrer">
              Ver recibo (PDF)
            </a>
          </div>
        </div>
      </Modal>
    );
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    pay.mutate();
  }

  return (
    <Modal title={`Registrar pago · ${loan.code}`} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        {pay.isError ? <ErrorNotice error={pay.error} /> : null}
        <p className="muted">
          {loan.borrowerName} debe {formatCents(loan.outstandingCents)} en total. El pago se aplica primero a la cuota más antigua: mora, luego interés y luego capital.
        </p>
        <div className="form-grid">
          <Field label="Monto recibido" error={amount !== "" && cents === null ? "Escribe un monto válido, por ejemplo 2,750.00" : null}>
            {(props) => <MoneyInput {...props} value={amount} onChange={setAmount} />}
          </Field>
          <Field label="Forma de pago">
            {(props) => (
              <select {...props} value={method} onChange={(event) => setMethod(event.target.value as typeof method)}>
                {PAYMENT_METHODS.map((item) => (
                  <option key={item} value={item}>
                    {PAYMENT_METHOD_LABELS[item]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Fecha en que se recibió" hint="No puede ser futura">
            {(props) => <input {...props} type="date" value={receivedOn} max={new Date().toLocaleDateString("en-CA")} onChange={(event) => setReceivedOn(event.target.value)} />}
          </Field>
          {method !== "CASH" ? (
            <Field label="Referencia" hint="Número de transferencia o depósito">
              {(props) => <input {...props} value={reference} onChange={(event) => setReference(event.target.value)} />}
            </Field>
          ) : null}
        </div>
        <label style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
          <input type="checkbox" checked={shareLocation} onChange={(event) => setShareLocation(event.target.checked)} style={{ marginTop: 3 }} />
          <span>
            Guardar mi ubicación en este cobro <span className="muted small">(opcional)</span>
            <span className="muted small" style={{ display: "block" }}>
              Solo la ve el dueño y solo se toma ahora, en este cobro. Si prefieres no compartirla, déjalo sin marcar.
            </span>
          </span>
        </label>
        <div className="modal-actions">
          <Button variant="secondary" type="button" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" variant="accent" loading={pay.isPending} disabled={!cents || cents <= 0 || receivedOn === ""}>
            Registrar pago
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function SettlementModal({ loan, onClose }: { loan: LoanDetailView; onClose: () => void }) {
  const queryClient = useQueryClient();
  const { can } = useAuth();
  const [idempotencyKey] = useState(() => `liquidacion-${crypto.randomUUID()}`);
  const [method, setMethod] = useState<(typeof PAYMENT_METHODS)[number]>("CASH");
  const [done, setDone] = useState<PaymentResult | null>(null);
  const quote = useQuery({
    queryKey: ["settlement", loan.id],
    queryFn: () => api<SettlementQuoteView>(`/loans/${loan.id}/settlement`),
    // Siempre fresca: el monto cambia con los días y con cada pago.
    staleTime: 0,
    gcTime: 0,
  });

  const settle = useMutation({
    mutationFn: () =>
      api<PaymentResult>(`/loans/${loan.id}/settle`, {
        method: "POST",
        body: { method, expectedTotalCents: quote.data?.totalCents, idempotencyKey },
      }),
    onSuccess: (result) => {
      void queryClient.invalidateQueries();
      setDone(result);
    },
    // Si el monto cambió mientras se miraba la pantalla, se vuelve a pedir para mostrar el nuevo.
    onError: () => void quote.refetch(),
  });

  if (done) {
    return (
      <Modal title="Préstamo liquidado" onClose={onClose}>
        <div className="stack">
          <div className="notice ok">
            Se recibieron {formatCents(quote.data?.totalCents ?? 0)} y el préstamo {loan.code} quedó <strong>pagado</strong>. Recibo REC-{String(done.receipt.folio).padStart(6, "0")} emitido.
          </div>
          <div className="modal-actions">
            <Button variant="secondary" onClick={onClose}>
              Cerrar
            </Button>
            <a className="btn accent" href={receiptPdfUrl(done.paymentId)} target="_blank" rel="noreferrer">
              Ver recibo (PDF)
            </a>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title={`Liquidar ${loan.code}`} onClose={onClose}>
      <div className="stack">
        {quote.isPending ? <Loading label="Calculando…" /> : null}
        {quote.isError ? <ErrorNotice error={quote.error} /> : null}
        {settle.isError ? <ErrorNotice error={settle.error} /> : null}
        {quote.data ? (
          <>
            <p>
              Para cancelar <strong>{loan.code}</strong> hoy ({formatDate(quote.data.asOf)}), {loan.borrowerName} debe pagar:
            </p>
            <div className="table-wrap compact">
              <table>
                <thead className="sr-only">
                  <tr>
                    <th>Concepto</th>
                    <th className="num">Monto</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>Capital pendiente</td>
                    <td className="num">{formatCents(quote.data.principalCents)}</td>
                  </tr>
                  <tr>
                    <td>Interés de cuotas vencidas</td>
                    <td className="num">{formatCents(quote.data.overdueInterestCents)}</td>
                  </tr>
                  <tr>
                    <td>Interés de la cuota en curso (días transcurridos)</td>
                    <td className="num">{formatCents(quote.data.accruedInterestCents)}</td>
                  </tr>
                  <tr>
                    <td>Mora</td>
                    <td className="num">{formatCents(quote.data.lateFeeCents)}</td>
                  </tr>
                  <tr>
                    <td>
                      <strong>Total para cancelar</strong>
                    </td>
                    <td className="num">
                      <strong>{formatCents(quote.data.totalCents)}</strong>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            {quote.data.waivedInterestCents > 0 ? (
              <div className="notice warn">
                Al cancelar antes, <strong>no se cobra {formatCents(quote.data.waivedInterestCents)}</strong> de interés de las cuotas futuras. Esta es una regla provisional que conviene confirmar con el prestamista.
              </div>
            ) : null}
            {can("loans:settle") ? (
              <Field label="Forma de pago">
                {(props) => (
                  <select {...props} value={method} onChange={(event) => setMethod(event.target.value as typeof method)}>
                    {PAYMENT_METHODS.map((item) => (
                      <option key={item} value={item}>
                        {PAYMENT_METHOD_LABELS[item]}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
            ) : (
              <p className="muted small">Solo el dueño puede ejecutar la liquidación; tú puedes informarle el monto al cliente.</p>
            )}
          </>
        ) : null}
        <div className="modal-actions">
          <Button variant="secondary" onClick={onClose}>
            Cerrar
          </Button>
          {can("loans:settle") && quote.data ? (
            <Button variant="accent" loading={settle.isPending} onClick={() => settle.mutate()}>
              Cobrar {formatCents(quote.data.totalCents)} y cerrar préstamo
            </Button>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}

/** Castigo: dar por perdido un préstamo que ya no se espera cobrar. Pide motivo y deja constancia en la bitácora. */
function WriteOffModal({ loan, onClose }: { loan: LoanDetailView; onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [sure, setSure] = useState(false);

  const writeOff = useMutation({
    mutationFn: () => api(`/loans/${loan.id}/write-off`, { method: "POST", body: { reason } }),
    onSuccess: () => {
      void queryClient.invalidateQueries();
      toast("Préstamo castigado. El capital pendiente quedó registrado como pérdida.");
      onClose();
    },
  });

  return (
    <Modal title={`Castigar préstamo · ${loan.code}`} onClose={onClose}>
      <div className="stack">
        {writeOff.isError ? <ErrorNotice error={writeOff.error} /> : null}
        <div className="notice danger">
          <strong>Esto da el préstamo por perdido.</strong> {loan.borrowerName} debe {formatCents(loan.outstandingCents)} en total. El <b>capital que no se ha cobrado</b> sale de tu cartera y se registra como pérdida en la contabilidad.
          El préstamo y sus pagos siguen en el historial, pero ya no recibe más pagos.
        </div>
        <Field label="Motivo del castigo" hint="Mínimo 5 caracteres. Queda en la bitácora.">
          {(props) => <textarea {...props} rows={3} maxLength={300} value={reason} onChange={(event) => setReason(event.target.value)} />}
        </Field>
        <label className="check">
          <input type="checkbox" checked={sure} onChange={(event) => setSure(event.target.checked)} />
          <span>Entiendo que no se puede deshacer</span>
        </label>
        <div className="modal-actions">
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="accent" loading={writeOff.isPending} disabled={!sure || reason.trim().length < 5} onClick={() => writeOff.mutate()}>
            Castigar préstamo
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function ExtendModal({ loan, onClose }: { loan: LoanDetailView; onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const unpaid = loan.installmentsDetail.filter((row) => row.status !== "PAID");
  const [from, setFrom] = useState(String(unpaid[0]?.number ?? 1));
  const [days, setDays] = useState("14");
  const [waive, setWaive] = useState(false);
  const [reason, setReason] = useState("");
  const hasLateFees = unpaid.some((row) => row.lateFeeDueCents > 0);
  const dayCount = Number(days);

  const extend = useMutation({
    mutationFn: () => api(`/loans/${loan.id}/extend`, { method: "POST", body: { fromInstallment: Number(from), days: dayCount, waiveLateFees: waive, reason } }),
    onSuccess: () => {
      void queryClient.invalidateQueries();
      toast("Prórroga registrada: las fechas se corrieron.");
      onClose();
    },
  });

  return (
    <Modal title={`Prórroga · ${loan.code}`} onClose={onClose}>
      <div className="stack">
        {extend.isError ? <ErrorNotice error={extend.error} /> : null}
        <p className="muted">Se corren las fechas de la cuota elegida y de todas las siguientes. <strong>No cambia lo que se debe</strong>, solo cuándo se paga.</p>
        <div className="form-grid">
          <Field label="Desde la cuota">
            {(props) => (
              <select {...props} value={from} onChange={(event) => setFrom(event.target.value)}>
                {unpaid.map((row) => (
                  <option key={row.number} value={row.number}>
                    Cuota {row.number} · vence {formatDate(row.dueDate)}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="¿Cuántos días?" hint="De 1 a 90" error={!Number.isInteger(dayCount) || dayCount < 1 || dayCount > 90 ? "Escribe un número de 1 a 90" : null}>
            {(props) => <input {...props} value={days} inputMode="numeric" onChange={(event) => setDays(integerText(event.target.value, 2))} />}
          </Field>
        </div>
        {hasLateFees ? (
          <label className="check">
            <input type="checkbox" checked={waive} onChange={(event) => setWaive(event.target.checked)} />
            <span>Perdonar la mora que todavía no se ha pagado de esas cuotas</span>
          </label>
        ) : null}
        <Field label="Motivo de la prórroga" hint="Mínimo 5 caracteres. Queda en la bitácora.">
          {(props) => <textarea {...props} rows={2} value={reason} onChange={(event) => setReason(event.target.value)} />}
        </Field>
        <div className="modal-actions">
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="accent" loading={extend.isPending} disabled={reason.trim().length < 5 || !Number.isInteger(dayCount) || dayCount < 1 || dayCount > 90} onClick={() => extend.mutate()}>
            Dar prórroga
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function ReverseModal({ payment, onClose }: { payment: PaymentView; onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [reason, setReason] = useState("");
  const reverse = useMutation({
    mutationFn: () => api(`/payments/${payment.id}/reverse`, { method: "POST", body: { reason } }),
    onSuccess: () => {
      void queryClient.invalidateQueries();
      toast("Pago revertido. El recibo quedó anulado.");
      onClose();
    },
  });

  return (
    <Modal title="Revertir pago" onClose={onClose}>
      <div className="stack">
        {reverse.isError ? <ErrorNotice error={reverse.error} /> : null}
        <p>
          Se anulará el pago de <strong>{formatCents(payment.amountCents)}</strong> del {formatDate(payment.receivedOn)} y su recibo. El pago original no se borra: queda el registro del error y de la corrección.
        </p>
        <Field label="¿Por qué se revierte?" hint="Mínimo 5 caracteres. Queda en la bitácora.">
          {(props) => <textarea {...props} rows={2} value={reason} onChange={(event) => setReason(event.target.value)} />}
        </Field>
        <div className="modal-actions">
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="danger" loading={reverse.isPending} disabled={reason.trim().length < 5} onClick={() => reverse.mutate()}>
            Revertir pago
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function LoanDetailPage() {
  const { id = "" } = useParams();
  const { can } = useAuth();
  const words = useVocabulary();
  const loan = useLoan(id);
  const [modal, setModal] = useState<"disburse" | "deliver" | "pay" | "settle" | "extend" | "writeoff" | { reverse: PaymentView } | null>(null);
  // Solo el dueño ve dónde se cobró cada pago.
  const locations = useQuery({
    queryKey: ["payment-locations", id],
    enabled: can("payments:locate") && id !== "",
    queryFn: () => api<{ locations: PaymentLocationView[] }>(`/loans/${id}/locations`),
    select: (result) => new Map(result.locations.map((item) => [item.paymentId, item])),
  });

  if (loan.isPending) {
    return <Loading />;
  }
  if (loan.isError) {
    return <ErrorNotice error={loan.error} />;
  }
  const data = loan.data;
  const close = () => setModal(null);

  return (
    <div className="stack">
      <PageHead
        title={`${data.code} · ${data.borrowerName}`}
        subtitle={
          <>
            <Link to="/prestamos">← {words.loans}</Link> · <Link to={`/clientes/${data.borrowerId}`}>Ver cliente</Link>
          </>
        }
      >
        <LoanStatusBadge status={data.status} daysOverdue={data.daysOverdue} />
        {can("loans:approve") ? (
          <a className="btn secondary" href={`/api/v1/loans/${data.id}/contract.pdf`} target="_blank" rel="noreferrer">
            Contrato y pagaré
          </a>
        ) : null}
        {data.status === "PENDING_SIGNATURE" && can("loans:disburse") ? (
          data.sale ? (
            <Button variant="accent" onClick={() => setModal("deliver")}>
              Entregar el artículo
            </Button>
          ) : (
            <Button variant="accent" onClick={() => setModal("disburse")}>
              Desembolsar
            </Button>
          )
        ) : null}
        {data.status === "ACTIVE" && can("loans:extend") ? (
          <Button variant="secondary" onClick={() => setModal("extend")}>
            Prórroga
          </Button>
        ) : null}
        {data.status === "PAID_OFF" ? (
          <a className="btn secondary" href={`/api/v1/loans/${data.id}/cancellation.pdf`} target="_blank" rel="noreferrer">
            Constancia de cancelación
          </a>
        ) : null}
        {data.status === "ACTIVE" && can("loans:writeoff") ? (
          <Button variant="secondary" onClick={() => setModal("writeoff")}>
            Castigar
          </Button>
        ) : null}
        {data.status === "ACTIVE" && can("payments:register") ? (
          <Button variant="secondary" onClick={() => setModal("settle")}>
            ¿Cuánto para cancelar?
          </Button>
        ) : null}
        {data.status === "ACTIVE" && can("payments:register") ? (
          <Button variant="accent" onClick={() => setModal("pay")}>
            Registrar pago
          </Button>
        ) : null}
      </PageHead>

      <div className="grid cols-4">
        <Stat label={data.sale ? "Saldo financiado" : "Monto prestado"} value={formatCents(data.principalCents)} hint={`${data.installments} cuotas`} />
        <Stat label="Debe en total" value={formatCents(data.outstandingCents)} hint="Capital, interés y mora" />
        <Stat label="Próxima cuota" value={data.nextDueDate ? formatDate(data.nextDueDate) : "—"} hint={data.nextDueDate ? formatCents(data.nextDueCents) : undefined} tone={data.daysOverdue > 0 ? "danger" : undefined} />
        <Stat label="Tasa efectiva anual" value={formatBp(data.aprBp)} hint="Costo real en un año" />
      </div>

      {data.sale ? (
        <Card title="Venta a plazos">
          <dl className="kv">
            <dt>Artículo</dt>
            <dd>{data.sale.itemName}</dd>
            <dt>Precio</dt>
            <dd>{formatCents(data.sale.priceCents)}</dd>
            <dt>Prima</dt>
            <dd>
              {data.sale.downPaymentCents > 0 ? formatCents(data.sale.downPaymentCents) : "Sin prima"}
              {data.sale.downPaymentMethod && data.sale.downPaymentCents > 0 ? ` · ${labelOf(PAYMENT_METHOD_LABELS, data.sale.downPaymentMethod).toLowerCase()}` : ""}
            </dd>
            <dt>Se financia</dt>
            <dd>{formatCents(data.sale.financedCents)}</dd>
            <dt>Entrega</dt>
            <dd>{data.sale.deliveredOn ? formatDate(data.sale.deliveredOn) : <Badge tone="warn">Pendiente: el cliente aún no se lleva el artículo</Badge>}</dd>
          </dl>
        </Card>
      ) : null}

      <div className="grid cols-2">
        <Card title="Condiciones pactadas">
          <dl className="kv">
            <dt>Tasa</dt>
            <dd>
              {formatBp(data.terms.rateBp)} {FREQUENCY_ADJECTIVES[data.terms.ratePeriod]}
            </dd>
            <dt>Pagos</dt>
            <dd>{labelOf({ WEEKLY: "Semanales", BIWEEKLY: "Quincenales", MONTHLY: "Mensuales" }, data.terms.paymentFrequency)}</dd>
            <dt>Cálculo</dt>
            <dd>{labelOf(INTEREST_METHOD_LABELS, data.terms.interestMethod)}</dd>
            <dt>Inicio</dt>
            <dd>{formatDate(data.terms.startDate)}</dd>
            <dt>{data.sale ? "Entrega" : "Desembolso"}</dt>
            <dd>{data.disbursedOn ? formatDate(data.disbursedOn) : "Pendiente"}</dd>
          </dl>
        </Card>
        <Card title="Mora">
          <dl className="kv">
            <dt>Política</dt>
            <dd>{data.lateFee.description}</dd>
            <dt>Días de gracia</dt>
            <dd>{data.lateFee.graceDays}</dd>
            {data.aprCapOverrideReason ? (
              <>
                <dt>Sobre el tope legal</dt>
                <dd>{data.aprCapOverrideReason}</dd>
              </>
            ) : null}
          </dl>
        </Card>
      </div>

      <Card title="Plan de cuotas">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Vence</th>
                <th>Estado</th>
                <th className="num">Capital</th>
                <th className="num">Interés</th>
                <th className="num">Mora</th>
                <th className="num">Pagado</th>
                <th className="num">Falta</th>
              </tr>
            </thead>
            <tbody>
              {data.installmentsDetail.map((row) => (
                <tr key={row.number} className={row.isOverdue ? "is-overdue" : undefined}>
                  <td>{row.number}</td>
                  <td>{formatDate(row.dueDate)}</td>
                  <td>
                    <Badge tone={row.status === "PAID" ? "ok" : row.isOverdue ? "danger" : row.status === "PARTIAL" ? "warn" : "neutral"}>
                      {row.isOverdue && row.status !== "PAID" ? "Vencida" : labelOf(INSTALLMENT_STATUS_LABELS, row.status)}
                    </Badge>
                  </td>
                  <td className="num">{formatCents(row.principalDueCents)}</td>
                  <td className="num">{formatCents(row.interestDueCents)}</td>
                  <td className="num">{row.lateFeeDueCents > 0 ? formatCents(row.lateFeeDueCents) : "—"}</td>
                  <td className="num">{formatCents(row.paidCents)}</td>
                  <td className="num">
                    <strong>{formatCents(row.outstandingCents)}</strong>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="Pagos y recibos">
        {data.payments.length === 0 ? (
          <p className="muted">Todavía no hay pagos registrados.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Forma</th>
                  <th>Recibo</th>
                  <th className="num">Monto</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.payments.map((payment) => (
                  <tr key={payment.id}>
                    <td>{formatDate(payment.receivedOn)}</td>
                    <td>
                      {labelOf(PAYMENT_METHOD_LABELS, payment.method)}
                      {payment.reference ? <div className="muted small">Ref. {payment.reference}</div> : null}
                      {payment.reversalReason ? <div className="muted small">Motivo: {payment.reversalReason}</div> : null}
                      {locations.data?.get(payment.id) ? (
                        <div className="small">
                          <a href={mapLink(locations.data.get(payment.id)!.latitude, locations.data.get(payment.id)!.longitude)} target="_blank" rel="noreferrer">
                            Ver dónde se cobró
                          </a>
                        </div>
                      ) : null}
                    </td>
                    <td>
                      {payment.isReversal ? (
                        <Badge tone="danger">Reverso</Badge>
                      ) : payment.receiptFolio ? (
                        <>
                          <a href={receiptPdfUrl(payment.id)} target="_blank" rel="noreferrer">
                            {payment.receiptFolio}
                          </a>{" "}
                          {payment.reversed ? <Badge tone="danger">Anulado</Badge> : payment.verificationCode ? (
                            <a
                              className="small"
                              href={receiptWhatsappLink({ folio: payment.receiptFolio, amountCents: payment.amountCents, date: payment.receivedOn, code: payment.verificationCode, loanCode: data.code })}
                              target="_blank"
                              rel="noreferrer"
                            >
                              Enviar por WhatsApp
                            </a>
                          ) : null}
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="num">{formatCents(payment.amountCents)}</td>
                    <td className="num">
                      {!payment.isReversal && !payment.reversed && can("payments:reverse") ? (
                        <Button variant="ghost" small onClick={() => setModal({ reverse: payment })}>
                          Revertir
                        </Button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {(data.status === "ACTIVE" && data.daysOverdue > 0) || data.status === "WRITTEN_OFF" || data.status === "PAID_OFF" ? <LoanAlertCard loanId={data.id} /> : null}
      {data.status === "ACTIVE" || data.status === "PENDING_SIGNATURE" ? <GuarantorCard loanId={data.id} canEdit={can("loans:approve")} /> : null}

      {data.status === "PENDING_SIGNATURE" || data.status === "ACTIVE" || data.status === "PAID_OFF" ? (
        <DocumentsCard
          title="Contrato firmado"
          queryKey={["signed-contracts", data.id]}
          listPath={`/loans/${data.id}/signed-contracts`}
          uploadPath={`/loans/${data.id}/signed-contracts`}
          canUpload={can("loans:approve")}
          canRemove={can("loans:approve")}
          emptyTitle="Sin escaneo todavía"
          emptyHint="Cuando el cliente firme, sube aquí una foto o el PDF del contrato y el pagaré firmados."
        />
      ) : null}

      {data.status === "ACTIVE" && (data.daysOverdue > 0 || can("collections:contact")) ? (
        <ContactHistoryCard loanId={data.id} loanCode={data.code} suggestedCents={data.nextDueCents} canLog={can("collections:contact")} />
      ) : null}

      {modal === "disburse" ? <DisburseModal loan={data} onClose={close} /> : null}
      {modal === "deliver" && data.sale ? <DeliverModal loan={data} onClose={close} /> : null}
      {modal === "pay" ? <PaymentModal loan={data} onClose={close} /> : null}
      {modal === "settle" ? <SettlementModal loan={data} onClose={close} /> : null}
      {modal === "extend" ? <ExtendModal loan={data} onClose={close} /> : null}
      {modal === "writeoff" ? <WriteOffModal loan={data} onClose={close} /> : null}
      {typeof modal === "object" && modal !== null ? <ReverseModal payment={modal.reverse} onClose={close} /> : null}
    </div>
  );
}
