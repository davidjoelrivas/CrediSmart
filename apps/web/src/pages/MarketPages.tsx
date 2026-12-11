import { Pager } from "../components/Pager";
import {
  FREQUENCIES,
  INTEREST_METHODS,
  formatCents,
  type CreditOfferView,
  type HandoffView,
  type LenderRequestView,
  type MyCreditRequestView,
  type PageInfo,
} from "@app/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { DepartmentField, HoneypotField, TermsConsent } from "../components/form-parts";
import { PublicShell } from "../components/PublicShell";
import { Badge, Button, Card, EmptyState, ErrorNotice, Field, Loading, Modal, MoneyInput, PageHead, useToast } from "../components/ui";
import { api, messageOf } from "../lib/api";
import { useAuth } from "../lib/auth";
import { FREQUENCY_ADJECTIVES, FREQUENCY_LABELS, INTEREST_METHOD_LABELS, formatBp, formatDate } from "../lib/format";
import { dniText, integerText, phoneText } from "../lib/input-filters";
import { bpToPercentInput, parsePercentToBp, parseLempiras } from "../lib/money-input";
import { ApplicantCertificate, CertificateSummary } from "../components/certificates";
import { MyIdentityCard, RateLender, TrustScoreBadge } from "../components/trust";

const STATUS_LABELS: Record<string, string> = { OPEN: "Abierta", ACCEPTED: "Aceptada", EXPIRED: "Caducó", CANCELLED: "Cancelada" };
/** «6 cuotas quincenales»: el plural que corresponde a cada frecuencia. */
const PLURAL: Record<string, string> = { WEEKLY: "semanales", BIWEEKLY: "quincenales", MONTHLY: "mensuales" };
const OFFER_LABELS: Record<string, string> = { SENT: "Disponible", ACCEPTED: "Elegida", DECLINED: "No elegida", WITHDRAWN: "Retirada" };

// ---------------------------------------------------------------------------------------------------------------
// Crear la cuenta de quien pide crédito (público)
// ---------------------------------------------------------------------------------------------------------------

/** Una persona crea su cuenta de solicitante. Vive en la plataforma, no en el negocio de ningún prestamista. */
export function ApplicantRegisterPage() {
  const [form, setForm] = useState({ fullName: "", phone: "", password: "", acceptTerms: false, website: "" });
  const [done, setDone] = useState(false);
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((current) => ({ ...current, [key]: value }));
  const register = useMutation({
    mutationFn: () => api("/public/applicants", { method: "POST", body: form }),
    onSuccess: () => setDone(true),
  });

  if (done) {
    return (
      <PublicShell>
        <section className="card form-narrow stack" aria-live="polite">
          <h1>¡Tu cuenta está lista!</h1>
          <p>Ahora entra con tu teléfono y tu contraseña para publicar qué necesitas y recibir ofertas.</p>
          <div>
            <Link className="btn" to="/login?negocio=plataforma">
              Entrar
            </Link>
          </div>
        </section>
      </PublicShell>
    );
  }

  return (
    <PublicShell>
      <form
        className="card form-narrow stack"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          register.mutate();
        }}
        noValidate
      >
        <div>
          <h1>Crear mi cuenta</h1>
          <p className="muted">Gratis, siempre. Con ella publicas lo que necesitas y comparas las ofertas de prestamistas verificados.</p>
        </div>
        {register.isError ? (
          <div className="notice danger" role="alert">
            {messageOf(register.error)}
          </div>
        ) : null}
        <Field label="Tu nombre completo">{(props) => <input {...props} value={form.fullName} maxLength={160} autoComplete="name" onChange={(event) => set("fullName", event.target.value)} />}</Field>
        <Field label="Teléfono" hint="8 dígitos. Con él entrarás.">
          {(props) => <input {...props} inputMode="numeric" autoComplete="tel-national" value={form.phone} onChange={(event) => set("phone", phoneText(event.target.value))} />}
        </Field>
        <Field label="Contraseña" hint="Mínimo 10 caracteres.">
          {(props) => <input {...props} type="password" autoComplete="new-password" value={form.password} maxLength={200} onChange={(event) => set("password", event.target.value)} />}
        </Field>
        <HoneypotField value={form.website} onChange={(value) => set("website", value)} />
        <TermsConsent checked={form.acceptTerms} onChange={(checked) => set("acceptTerms", checked)} />
        <p className="muted">Los textos legales son un borrador pendiente de revisión por un abogado.</p>
        <div className="row">
          <Button type="submit" loading={register.isPending}>
            Crear cuenta
          </Button>
          <Link className="btn secondary" to="/login?negocio=plataforma">
            Ya tengo cuenta
          </Link>
        </div>
      </form>
    </PublicShell>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Quien pide crédito: publicar, comparar y elegir
// ---------------------------------------------------------------------------------------------------------------

export function MarketApplicantPage() {
  const requests = useQuery({
    queryKey: ["market", "mine"],
    queryFn: () => api<{ requests: MyCreditRequestView[] }>("/marketplace/requests/mine"),
    select: (data) => data.requests,
    refetchInterval: 30_000,
  });

  if (requests.isPending) return <Loading />;
  if (requests.isError) return <ErrorNotice error={requests.error} />;
  const open = requests.data.find((request) => request.status === "OPEN");
  const past = requests.data.filter((request) => request.status !== "OPEN");

  return (
    <div className="stack">
      <PageHead title="Mi solicitud de crédito" subtitle="Publica qué necesitas, compara las ofertas y elige. Nunca pagas nada a CrediSmart." />
      <MyIdentityCard />
      {open ? <RequestCard request={open} /> : <PublishForm />}
      {past.map((request) => (
        <RequestCard key={request.id} request={request} />
      ))}
      <MyAccountCard />
    </div>
  );
}

/** Mis datos: llevarse una copia o eliminar la cuenta. Es lo mínimo que se espera de quien guarda datos personales. */
function MyAccountCard() {
  const [deleting, setDeleting] = useState(false);
  const toast = useToast();
  const download = useMutation({
    mutationFn: () => api<object>("/marketplace/account/export"),
    onSuccess: (data) => {
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "mis-datos-credismart.json";
      link.click();
      URL.revokeObjectURL(url);
      toast("Copia descargada.");
    },
  });

  return (
    <Card title="Mi cuenta y mis datos">
      <p className="muted">Puedes llevarte una copia de todo lo que guardamos de ti, o eliminar tu cuenta cuando quieras.</p>
      {download.isError ? (
        <div className="notice danger" role="alert">
          {messageOf(download.error)}
        </div>
      ) : null}
      <div className="row">
        <Button variant="secondary" loading={download.isPending} onClick={() => download.mutate()}>
          Descargar mis datos
        </Button>
        <Button variant="secondary" onClick={() => setDeleting(true)}>
          Eliminar mi cuenta
        </Button>
      </div>
      {deleting ? <DeleteAccountModal onClose={() => setDeleting(false)} /> : null}
    </Card>
  );
}

function DeleteAccountModal({ onClose }: { onClose: () => void }) {
  const [password, setPassword] = useState("");
  const toast = useToast();
  const { logout } = useAuth();
  const remove = useMutation({
    mutationFn: () => api("/marketplace/account/delete", { method: "POST", body: { password } }),
    onSuccess: async () => {
      // La sesión ya se cerró en el servidor: al cerrarla aquí también, la aplicación lleva sola al inicio de sesión.
      toast("Tu cuenta fue eliminada.");
      await logout().catch(() => undefined);
    },
  });

  return (
    <Modal title="Eliminar mi cuenta" onClose={onClose}>
      <form
        className="stack"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          remove.mutate();
        }}
        noValidate
      >
        <p>
          Se cancela tu solicitud abierta y se borran tu nombre, tu teléfono y tus avisos. <strong>No se puede deshacer.</strong> Lo que ya le entregaste a un prestamista al elegir su oferta lo conserva ese prestamista.
        </p>
        {remove.isError ? (
          <div className="notice danger" role="alert">
            {messageOf(remove.error)}
          </div>
        ) : null}
        <Field label="Escribe tu contraseña para confirmar">
          {(props) => <input {...props} type="password" autoComplete="current-password" value={password} maxLength={200} onChange={(event) => setPassword(event.target.value)} />}
        </Field>
        <div className="row">
          <Button type="submit" loading={remove.isPending} disabled={password.length === 0}>
            Eliminar mi cuenta
          </Button>
          <Button type="button" variant="secondary" onClick={onClose}>
            Volver
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function PublishForm() {
  const client = useQueryClient();
  const [form, setForm] = useState({ amount: "", installments: "6", paymentFrequency: "BIWEEKLY", purpose: "", department: "", municipality: "", consent: false });
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((current) => ({ ...current, [key]: value }));
  const publish = useMutation({
    mutationFn: () => {
      const lempiras = parseLempiras(form.amount);
      return api("/marketplace/requests", {
        method: "POST",
        body: {
          amountCents: lempiras === null ? 0 : lempiras,
          installments: Number(form.installments || 0),
          paymentFrequency: form.paymentFrequency,
          purpose: form.purpose || undefined,
          department: form.department,
          municipality: form.municipality || undefined,
          consent: form.consent,
        },
      });
    },
    onSuccess: () => void client.invalidateQueries({ queryKey: ["market"] }),
  });

  return (
    <Card title="¿Qué necesitas?">
      <form
        className="stack"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          publish.mutate();
        }}
        noValidate
      >
        {publish.isError ? (
          <div className="notice danger" role="alert">
            {messageOf(publish.error)}
          </div>
        ) : null}
        <div className="form-grid">
          <Field label="¿Cuánto necesitas?">{(props) => <MoneyInput {...props} value={form.amount} onChange={(value) => set("amount", value)} />}</Field>
          <Field label="¿En cuántas cuotas?">
            {(props) => <input {...props} inputMode="numeric" value={form.installments} onChange={(event) => set("installments", integerText(event.target.value, 2))} />}
          </Field>
          <Field label="¿Cada cuánto pagarías?">
            {(props) => (
              <select {...props} value={form.paymentFrequency} onChange={(event) => set("paymentFrequency", event.target.value)}>
                {FREQUENCIES.map((frequency) => (
                  <option key={frequency} value={frequency}>
                    {FREQUENCY_LABELS[frequency]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <DepartmentField label="Departamento donde vives" value={form.department} onChange={(value) => set("department", value)} />
          <Field label="Municipio (opcional)">{(props) => <input {...props} value={form.municipality} maxLength={80} onChange={(event) => set("municipality", event.target.value)} />}</Field>
          <Field label="¿Para qué lo usarás? (opcional)" wide>
            {(props) => <textarea {...props} rows={2} maxLength={300} value={form.purpose} onChange={(event) => set("purpose", event.target.value)} />}
          </Field>
        </div>
        <label className="check">
          <input type="checkbox" checked={form.consent} onChange={(event) => set("consent", event.target.checked)} /> Acepto que un resumen de mi solicitud (monto, plazo, para qué y mi zona) lo vean prestamistas verificados de mi departamento. No verán mi nombre, mi
          teléfono ni mi DNI hasta que yo elija una oferta.
        </label>
        <div>
          <Button type="submit" loading={publish.isPending}>
            Publicar mi solicitud
          </Button>
        </div>
        <p className="muted">Tu solicitud queda abierta 7 días. Hoy hay pocos prestamistas en el piloto: si no ves ofertas enseguida, vuelve más tarde.</p>
      </form>
    </Card>
  );
}

const HANDOFF_TEXT: Record<HandoffView["status"], string> = {
  PENDING: "está revisando tu pedido",
  APPROVED: "aprobó tu pedido: te contactará para firmar el contrato y entregarte el dinero",
  REJECTED: "no aprobó tu pedido",
  CANCELLED: "tu pedido se canceló",
};

/** En qué va el pedido que quedó en el negocio del prestamista elegido. */
function HandoffLine({ handoff, lenderName }: { handoff: HandoffView; lenderName: string }) {
  return (
    <p style={{ margin: "8px 0 0" }}>
      <strong>Estado de tu pedido:</strong> {handoff.status === "CANCELLED" ? "Tu pedido se canceló" : `${lenderName} ${HANDOFF_TEXT[handoff.status]}`}
      {handoff.decidedOn ? ` (${formatDate(handoff.decidedOn)})` : ""}.
      {handoff.status === "REJECTED" && handoff.note ? <> Motivo: «{handoff.note}». Puedes publicar una solicitud nueva.</> : null}
    </p>
  );
}

function RequestCard({ request }: { request: MyCreditRequestView }) {
  const client = useQueryClient();
  const toast = useToast();
  const [choosing, setChoosing] = useState<CreditOfferView | null>(null);
  const cancel = useMutation({
    mutationFn: () => api(`/marketplace/requests/${request.id}/cancel`, { method: "POST" }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["market"] });
      toast("Solicitud cancelada.");
    },
  });
  const best = request.offers.filter((offer) => offer.status === "SENT")[0]?.aprBp;

  return (
    <Card
      title={`${formatCents(request.amountCents)} en ${request.installments} cuotas ${PLURAL[request.paymentFrequency] ?? ""}`}
      action={<Badge tone={request.status === "OPEN" ? "info" : request.status === "ACCEPTED" ? "ok" : "neutral"}>{STATUS_LABELS[request.status]}</Badge>}
    >
      <p className="muted">
        {request.department}
        {request.municipality ? `, ${request.municipality}` : ""} · publicada el {formatDate(request.createdOn)}
        {request.status === "OPEN" ? ` · caduca el ${formatDate(request.expiresOn)}` : ""}
        {request.purpose ? ` · ${request.purpose}` : ""}
      </p>
      {request.status === "ACCEPTED" && request.acceptedLenderName ? (
        <div className="notice ok" role="status">
          Elegiste a <strong>{request.acceptedLenderName}</strong>. Le entregaste tus datos solo a ese prestamista, que ya recibió tu pedido y te contactará. El contrato se hace entre ustedes dos.
          {request.handoff ? <HandoffLine handoff={request.handoff} lenderName={request.acceptedLenderName} /> : null}
        </div>
      ) : null}
      {request.status === "ACCEPTED" && request.acceptedLenderName && request.handoff?.status === "APPROVED" ? (
        <RateLender requestId={request.id} lenderName={request.acceptedLenderName} />
      ) : null}
      {cancel.isError ? (
        <div className="notice danger" role="alert">
          {messageOf(cancel.error)}
        </div>
      ) : null}
      <ApplicantCertificate request={request} />
      {request.offers.length === 0 ? (
        request.status === "OPEN" ? (
          <EmptyState title="Todavía no hay ofertas">Los prestamistas verificados de tu zona ya fueron avisados. Cuando respondan, las verás aquí ordenadas de la más barata a la más cara.</EmptyState>
        ) : null
      ) : (
        <ul className="offers">
          {request.offers.map((offer) => (
            <li key={offer.id} className={`offer${offer.status === "SENT" && offer.aprBp === best ? " best" : ""}`}>
              <div className="offer-head">
                <div>
                  <strong>{offer.lenderName}</strong> <TrustScoreBadge score={offer.lenderTrustScore} />
                  <div className="muted">
                    {[offer.lenderMunicipality, offer.lenderDepartment].filter(Boolean).join(", ")}
                    {offer.lenderVerifiedSince ? ` · en CrediSmart desde ${formatDate(offer.lenderVerifiedSince)}` : ""}
                  </div>
                  {offer.revisedOn ? (
                    <Badge tone="info">Corregida el {formatDate(offer.revisedOn)}</Badge>
                  ) : null}
                </div>
                <div className="offer-apr">
                  <span className="muted">Costo real al año (TEA)</span>
                  <strong>{formatBp(offer.aprBp)}</strong>
                  {offer.status === "SENT" && offer.aprBp === best ? <Badge tone="ok">La más baja</Badge> : null}
                </div>
              </div>
              <dl className="offer-facts">
                <div>
                  <dt>Tasa</dt>
                  <dd>
                    {formatBp(offer.rateBp)} {FREQUENCY_ADJECTIVES[offer.ratePeriod]}
                    <span className="muted"> · {INTEREST_METHOD_LABELS[offer.interestMethod]}</span>
                  </dd>
                </div>
                <div>
                  <dt>Primera cuota</dt>
                  <dd>{formatCents(offer.firstInstallmentCents)}</dd>
                </div>
                <div>
                  <dt>Total a pagar</dt>
                  <dd>{formatCents(offer.totalToPayCents)}</dd>
                </div>
                <div>
                  <dt>Requisitos</dt>
                  <dd>{offer.requirements ?? "—"}</dd>
                </div>
              </dl>
              <div>
                {request.status === "OPEN" && offer.status === "SENT" ? (
                  <Button onClick={() => setChoosing(offer)}>Elegir esta oferta</Button>
                ) : (
                  <Badge tone={offer.status === "ACCEPTED" ? "ok" : "neutral"}>{OFFER_LABELS[offer.status]}</Badge>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {request.status === "OPEN" ? (
        <div style={{ marginTop: 12 }}>
          <Button variant="secondary" small loading={cancel.isPending} onClick={() => cancel.mutate()}>
            Cancelar mi solicitud
          </Button>
        </div>
      ) : null}
      {choosing ? <ChooseModal offer={choosing} onClose={() => setChoosing(null)} /> : null}
    </Card>
  );
}

function ChooseModal({ offer, onClose }: { offer: CreditOfferView; onClose: () => void }) {
  const client = useQueryClient();
  const [form, setForm] = useState({ nationalId: "", address: "", consentShare: false });
  const accept = useMutation({
    mutationFn: () => api(`/marketplace/offers/${offer.id}/accept`, { method: "POST", body: form }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["market"] });
      onClose();
    },
  });

  return (
    <Modal title={`Elegir a ${offer.lenderName}`} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          accept.mutate();
        }}
        noValidate
      >
        <p>
          Pagarás <strong>{formatCents(offer.totalToPayCents)}</strong> en {offer.installments} cuotas, y el costo real al año es <strong>{formatBp(offer.aprBp)}</strong>.
        </p>
        <p className="muted">Para seguir, {offer.lenderName} necesita tu DNI y tu dirección. Solo se los entregamos a este prestamista; a los demás no.</p>
        {accept.isError ? (
          <div className="notice danger" role="alert">
            {messageOf(accept.error)}
          </div>
        ) : null}
        <Field label="Tu DNI" hint="13 dígitos.">
          {(props) => <input {...props} inputMode="numeric" value={form.nationalId} onChange={(event) => setForm({ ...form, nationalId: dniText(event.target.value) })} />}
        </Field>
        <Field label="Tu dirección">{(props) => <input {...props} value={form.address} maxLength={300} autoComplete="street-address" onChange={(event) => setForm({ ...form, address: event.target.value })} />}</Field>
        <label className="check">
          <input type="checkbox" checked={form.consentShare} onChange={(event) => setForm({ ...form, consentShare: event.target.checked })} /> Acepto entregarle mis datos a {offer.lenderName}.
        </label>
        <div className="row">
          <Button type="submit" loading={accept.isPending}>
            Entregar mis datos y elegir
          </Button>
          <Button type="button" variant="secondary" onClick={onClose}>
            Volver
          </Button>
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// El prestamista: solicitudes de su zona y sus ofertas
// ---------------------------------------------------------------------------------------------------------------

export function MarketplacePage() {
  const [offering, setOffering] = useState<LenderRequestView | null>(null);
  const client = useQueryClient();
  const toast = useToast();
  const [offset, setOffset] = useState(0);
  const requests = useQuery({
    queryKey: ["market", "lender", offset],
    queryFn: () => api<{ requests: LenderRequestView[]; page: PageInfo }>(`/marketplace/lender/requests?offset=${offset}`),
    refetchInterval: 30_000,
    placeholderData: (previous) => previous,
  });
  const withdraw = useMutation({
    mutationFn: (offerId: string) => api(`/marketplace/lender/offers/${offerId}/withdraw`, { method: "POST" }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["market"] });
      toast("Oferta retirada.");
    },
  });

  if (requests.isPending) return <Loading />;
  if (requests.isError) return <ErrorNotice error={requests.error} />;

  return (
    <div className="stack">
      <PageHead title="Mercado de ofertas" subtitle="Personas de tu departamento que piden un crédito. Tú decides a quién le ofreces y en qué condiciones." />
      <p className="notice info-box">
        Verás solo un resumen (monto, plazo, para qué y la zona). El nombre, el teléfono y el DNI se los entrega la persona únicamente a quien elija. La tasa efectiva anual la calcula el sistema.
      </p>
      {withdraw.isError ? (
        <div className="notice danger" role="alert">
          {messageOf(withdraw.error)}
        </div>
      ) : null}
      <Card title="Solicitudes abiertas en tu zona">
        {requests.data.requests.length === 0 ? (
          <EmptyState title="No hay solicitudes abiertas en tu zona">Cuando alguien de tu departamento publique una, recibirás un aviso en la campana.</EmptyState>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Pide</th>
                  <th>Cuotas</th>
                  <th>Para qué</th>
                  <th>Zona</th>
                  <th className="num">Ofertas</th>
                  <th>Tu oferta</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {requests.data.requests.map((request) => (
                  <tr key={request.id}>
                    <td>
                      <strong>{formatCents(request.amountCents)}</strong>
                      <div className="muted">caduca {formatDate(request.expiresOn)}</div>
                      {request.certificate ? <CertificateSummary certificate={request.certificate} /> : null}
                      {request.applicantIdentity === "VERIFIED" ? <Badge tone="ok">Identidad verificada</Badge> : request.applicantIdentity === "PENDING" ? <Badge tone="neutral">Identidad en revisión</Badge> : null}
                    </td>
                    <td>
                      {request.installments} cuotas {PLURAL[request.paymentFrequency]}
                    </td>
                    <td>{request.purpose ?? "—"}</td>
                    <td>
                      {request.department}
                      {request.municipality ? `, ${request.municipality}` : ""}
                    </td>
                    <td className="num">{request.offersCount}</td>
                    <td>
                      {request.myOffer ? (
                        <>
                          TEA {formatBp(request.myOffer.aprBp)}
                          <div className="muted">Total {formatCents(request.myOffer.totalToPayCents)}</div>
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td>
                      {request.myOffer ? (
                        <div className="row">
                          <Button small onClick={() => setOffering(request)}>
                            Corregir oferta
                          </Button>
                          <Button small variant="secondary" onClick={() => withdraw.mutate(request.myOffer!.id)}>
                            Retirar oferta
                          </Button>
                        </div>
                      ) : (
                        <Button small onClick={() => setOffering(request)}>
                          Hacer una oferta
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pager page={requests.data.page} onChange={setOffset} />
      </Card>
      {offering ? <OfferModal request={offering} onClose={() => setOffering(null)} /> : null}
    </div>
  );
}

function OfferModal({ request, onClose }: { request: LenderRequestView; onClose: () => void }) {
  const client = useQueryClient();
  const toast = useToast();
  // Si ya ofertó, la ventana sirve para corregir: empieza con sus condiciones actuales.
  const existing = request.myOffer;
  const [form, setForm] = useState({
    rate: existing ? bpToPercentInput(existing.rateBp) : "5",
    ratePeriod: String(existing?.ratePeriod ?? "MONTHLY"),
    interestMethod: String(existing?.interestMethod ?? "FLAT"),
    installments: String(existing?.installments ?? request.installments),
    paymentFrequency: existing?.paymentFrequency ?? request.paymentFrequency,
    requirements: existing?.requirements ?? "",
  });
  const rateBp = parsePercentToBp(form.rate);
  const body = {
    rateBp: rateBp ?? 0,
    ratePeriod: form.ratePeriod,
    interestMethod: form.interestMethod,
    installments: Number(form.installments || 0),
    paymentFrequency: form.paymentFrequency,
    requirements: form.requirements || undefined,
  };
  const send = useMutation({
    mutationFn: () =>
      existing
        ? api(`/marketplace/lender/offers/${existing.id}/revise`, { method: "POST", body })
        : api(`/marketplace/lender/requests/${request.id}/offers`, { method: "POST", body }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["market"] });
      toast(existing ? "Oferta corregida. La persona recibió un aviso." : "Oferta enviada. La persona la verá con su tasa efectiva anual.");
      onClose();
    },
  });

  return (
    <Modal title={`${existing ? "Corregir la oferta" : "Oferta"} para ${formatCents(request.amountCents)}`} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          send.mutate();
        }}
        noValidate
      >
        <p className="muted">
          La persona pide {formatCents(request.amountCents)} en {request.installments} cuotas {PLURAL[request.paymentFrequency]}. El sistema calcula la tasa efectiva anual, el total y la cuota con tus condiciones, igual
          que para todos.
        </p>
        {send.isError ? (
          <div className="notice danger" role="alert">
            {messageOf(send.error)}
          </div>
        ) : null}
        <div className="form-grid">
          <Field label="Tasa de interés (%)">
            {(props) => <input {...props} inputMode="decimal" value={form.rate} onChange={(event) => setForm({ ...form, rate: event.target.value.replace(/[^\d.]/g, "").slice(0, 6) })} />}
          </Field>
          <Field label="La tasa es…">
            {(props) => (
              <select {...props} value={form.ratePeriod} onChange={(event) => setForm({ ...form, ratePeriod: event.target.value })}>
                {FREQUENCIES.map((frequency) => (
                  <option key={frequency} value={frequency}>
                    {FREQUENCY_LABELS[frequency]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Forma de calcular el interés" wide>
            {(props) => (
              <select {...props} value={form.interestMethod} onChange={(event) => setForm({ ...form, interestMethod: event.target.value })}>
                {INTEREST_METHODS.map((method) => (
                  <option key={method} value={method}>
                    {INTEREST_METHOD_LABELS[method]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Cuotas">{(props) => <input {...props} inputMode="numeric" value={form.installments} onChange={(event) => setForm({ ...form, installments: integerText(event.target.value, 2) })} />}</Field>
          <Field label="Pagos">
            {(props) => (
              <select {...props} value={form.paymentFrequency} onChange={(event) => setForm({ ...form, paymentFrequency: event.target.value as typeof request.paymentFrequency })}>
                {FREQUENCIES.map((frequency) => (
                  <option key={frequency} value={frequency}>
                    {FREQUENCY_LABELS[frequency]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Requisitos (opcional)" wide>
            {(props) => <input {...props} value={form.requirements} maxLength={300} placeholder="Por ejemplo: DNI y recibo de agua" onChange={(event) => setForm({ ...form, requirements: event.target.value })} />}
          </Field>
        </div>
        <div className="row">
          <Button type="submit" loading={send.isPending}>
            {existing ? "Guardar corrección" : "Enviar oferta"}
          </Button>
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
        </div>
      </form>
    </Modal>
  );
}
