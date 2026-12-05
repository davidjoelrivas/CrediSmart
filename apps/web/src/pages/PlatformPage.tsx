import { Pager } from "../components/Pager";
import {
  formatCents,
  LENDER_PLANS,
  planName,
  type AccountView,
  type LenderApplicationStatus,
  type LenderApplicationView,
  type LenderPlan,
  type MarketMetricsView,
  type PageInfo,
  type ModerationRequestView,
  type PasswordResetView,
  type PlatformOrganizationView,
  type VerifiedLenderView,
} from "@app/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Badge, Button, Card, EmptyState, ErrorNotice, Field, Loading, Modal, PageHead, Stat, useToast, type Tone } from "../components/ui";
import { api, messageOf } from "../lib/api";
import { formatBp, formatDate } from "../lib/format";

const STATUS_LABELS: Record<LenderApplicationStatus, string> = {
  REQUESTED: "Por revisar",
  IN_REVIEW: "En revisión",
  VERIFIED: "Verificado",
  REJECTED: "Rechazado",
};
const STATUS_TONES: Record<LenderApplicationStatus, Tone> = { REQUESTED: "warn", IN_REVIEW: "info", VERIFIED: "ok", REJECTED: "danger" };
const ORG_LABELS: Record<PlatformOrganizationView["verificationStatus"], string> = { PENDING: "Pendiente", VERIFIED: "Activo", SUSPENDED: "Suspendido" };

type Tab = "applications" | "lenders" | "market" | "accounts";

/** Panel del administrador de plataforma: revisa y verifica prestamistas. Nunca muestra datos de los clientes de un prestamista. */
export function PlatformPage() {
  const [tab, setTab] = useState<Tab>("applications");
  return (
    <>
      <PageHead title="Plataforma" subtitle="Revisa a los prestamistas que piden acceso y administra a los que ya están dentro." />
      <div className="row tabs" role="tablist" aria-label="Secciones" style={{ marginBottom: 12 }}>
        <button role="tab" aria-selected={tab === "applications"} className={`btn small ${tab === "applications" ? "" : "secondary"}`} onClick={() => setTab("applications")}>
          Solicitudes
        </button>
        <button role="tab" aria-selected={tab === "lenders"} className={`btn small ${tab === "lenders" ? "" : "secondary"}`} onClick={() => setTab("lenders")}>
          Prestamistas
        </button>
        <button role="tab" aria-selected={tab === "market"} className={`btn small ${tab === "market" ? "" : "secondary"}`} onClick={() => setTab("market")}>
          Mercado
        </button>
        <button role="tab" aria-selected={tab === "accounts"} className={`btn small ${tab === "accounts" ? "" : "secondary"}`} onClick={() => setTab("accounts")}>
          Cuentas
        </button>
      </div>
      {tab === "applications" ? <Applications /> : tab === "lenders" ? <Lenders /> : tab === "market" ? <MarketOps /> : <Accounts />}
    </>
  );
}

function Applications() {
  const [filter, setFilter] = useState<"open" | "all">("open");
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<LenderApplicationView | null>(null);
  const applications = useQuery({
    queryKey: ["platform", "applications", filter, offset],
    queryFn: () => api<{ applications: LenderApplicationView[]; page: PageInfo }>(`/platform/applications?offset=${offset}${filter === "open" ? "&open=true" : ""}`),
    placeholderData: (previous) => previous,
  });

  if (applications.isPending) return <Loading />;
  if (applications.isError) return <ErrorNotice error={applications.error} />;
  const rows = applications.data.applications;

  return (
    <Card
      title={filter === "open" ? "Por decidir" : "Todas las solicitudes"}
      action={
        <Button small variant="secondary" onClick={() => {
            setFilter(filter === "open" ? "all" : "open");
            setOffset(0);
          }}>
          {filter === "open" ? "Ver todas" : "Ver solo las pendientes"}
        </Button>
      }
    >
      {rows.length === 0 ? (
        <EmptyState title="No hay solicitudes por revisar" />
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Negocio</th>
                <th>Dueño</th>
                <th>Zona</th>
                <th>Llegó</th>
                <th>Estado</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((application) => (
                <tr key={application.id}>
                  <td>{application.businessName}</td>
                  <td>{application.ownerName}</td>
                  <td>
                    {application.department}
                    {application.municipality ? `, ${application.municipality}` : ""}
                  </td>
                  <td>{formatDate(application.createdOn)}</td>
                  <td>
                    <Badge tone={STATUS_TONES[application.status]}>{STATUS_LABELS[application.status]}</Badge>
                  </td>
                  <td>
                    <Button small variant="secondary" onClick={() => setSelected(application)}>
                      Revisar
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {selected ? <ReviewModal application={selected} onClose={() => setSelected(null)} /> : null}
      <Pager page={applications.data.page} onChange={setOffset} />
    </Card>
  );
}

function ReviewModal({ application, onClose }: { application: LenderApplicationView; onClose: () => void }) {
  const client = useQueryClient();
  const toast = useToast();
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState("");
  const [result, setResult] = useState<VerifiedLenderView | null>(null);
  const open = application.status === "REQUESTED" || application.status === "IN_REVIEW";

  const refresh = () => {
    void client.invalidateQueries({ queryKey: ["platform"] });
  };
  const verify = useMutation({
    mutationFn: () => api<{ lender: VerifiedLenderView }>(`/platform/applications/${application.id}/verify`, { method: "POST" }),
    onSuccess: (data) => {
      setResult(data.lender);
      refresh();
    },
  });
  const reject = useMutation({
    mutationFn: () => api(`/platform/applications/${application.id}/reject`, { method: "POST", body: { note } }),
    onSuccess: () => {
      refresh();
      toast("Solicitud rechazada.");
      onClose();
    },
  });

  if (result) {
    const text = `Entra a CrediSmart con ${result.ownerEmail} y esta contraseña provisional: ${result.temporaryPassword}\nTu dirección para clientes: /l/${result.slug}`;
    return (
      <Modal title="Prestamista verificado" onClose={onClose}>
        <div className="stack">
          <p>
            <strong>{application.businessName}</strong> ya tiene su espacio. Esta contraseña se muestra <strong>una sola vez</strong>: cópiala y envíasela por un medio seguro.
          </p>
          <dl>
            <dt>Correo de acceso</dt>
            <dd>{result.ownerEmail}</dd>
            <dt>Contraseña provisional</dt>
            <dd>
              <code>{result.temporaryPassword}</code>
            </dd>
            <dt>Dirección para sus clientes</dt>
            <dd>
              <code>/l/{result.slug}</code>
            </dd>
          </dl>
          <div className="row">
            <Button variant="secondary" onClick={() => navigator.clipboard.writeText(text).then(() => toast("Copiado."), () => toast("No se pudo copiar.", "danger"))}>
              Copiar
            </Button>
            <Button onClick={onClose}>Listo</Button>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title={application.businessName} onClose={onClose}>
      <div className="stack">
        <dl>
          <dt>Dueño</dt>
          <dd>{application.ownerName}</dd>
          <dt>Correo</dt>
          <dd>{application.email}</dd>
          <dt>Teléfono</dt>
          <dd>{application.phone}</dd>
          <dt>RTN</dt>
          <dd>{application.rtn ?? "No indicó"}</dd>
          <dt>Permiso municipal</dt>
          <dd>{application.permitNumber ?? "No indicó"}</dd>
          <dt>Zona</dt>
          <dd>
            {application.department}
            {application.municipality ? `, ${application.municipality}` : ""}
          </dd>
          <dt>Cartera actual</dt>
          <dd>{application.portfolioSize ?? "No indicó"}</dd>
          {application.notes ? (
            <>
              <dt>Notas</dt>
              <dd>{application.notes}</dd>
            </>
          ) : null}
          <dt>Estado</dt>
          <dd>
            <Badge tone={STATUS_TONES[application.status]}>{STATUS_LABELS[application.status]}</Badge>
            {application.reviewNote ? ` — ${application.reviewNote}` : ""}
          </dd>
        </dl>
        {verify.isError ? (
          <div className="notice danger" role="alert">
            {messageOf(verify.error)}
          </div>
        ) : null}
        {open && !rejecting ? (
          <>
            <p className="muted">Antes de verificar, revisa los documentos del negocio (RTN y permiso municipal) con el prestamista. La verificación es una revisión previa, no una garantía.</p>
            <div className="row">
              <Button loading={verify.isPending} onClick={() => verify.mutate()}>
                Verificar y crear su espacio
              </Button>
              <Button variant="danger" onClick={() => setRejecting(true)}>
                Rechazar
              </Button>
            </div>
          </>
        ) : null}
        {open && rejecting ? (
          <>
            <Field label="Motivo del rechazo" hint="El prestamista lo recibirá por correo.">
              {(props) => <textarea {...props} rows={3} maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} />}
            </Field>
            {reject.isError ? (
              <div className="notice danger" role="alert">
                {messageOf(reject.error)}
              </div>
            ) : null}
            <div className="row">
              <Button variant="danger" loading={reject.isPending} onClick={() => reject.mutate()}>
                Confirmar rechazo
              </Button>
              <Button variant="secondary" onClick={() => setRejecting(false)}>
                Volver
              </Button>
            </div>
          </>
        ) : null}
      </div>
    </Modal>
  );
}

function Lenders() {
  const client = useQueryClient();
  const toast = useToast();
  const [offset, setOffset] = useState(0);
  const organizations = useQuery({
    queryKey: ["platform", "organizations", offset],
    queryFn: () => api<{ organizations: PlatformOrganizationView[]; page: PageInfo }>(`/platform/organizations?offset=${offset}`),
    placeholderData: (previous) => previous,
  });
  const setPlan = useMutation({
    mutationFn: ({ id, plan }: { id: string; plan: LenderPlan | null }) => api(`/platform/organizations/${id}/plan`, { method: "POST", body: { plan } }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["platform"] });
      toast("Plan actualizado.");
    },
  });
  const change = useMutation({
    mutationFn: ({ id, action }: { id: string; action: "suspend" | "reactivate" }) => api(`/platform/organizations/${id}/${action}`, { method: "POST" }),
    onSuccess: (_data, variables) => {
      void client.invalidateQueries({ queryKey: ["platform"] });
      toast(variables.action === "suspend" ? "Prestamista suspendido." : "Prestamista reactivado.");
    },
  });

  if (organizations.isPending) return <Loading />;
  if (organizations.isError) return <ErrorNotice error={organizations.error} />;
  return (
    <Card title="Prestamistas dentro de CrediSmart">
      <p className="muted">Solo ves datos del negocio y cuántos clientes y préstamos tiene. Nunca los datos de sus clientes.</p>
      {change.isError || setPlan.isError ? (
        <div className="notice danger" role="alert">
          {messageOf(change.error ?? setPlan.error)}
        </div>
      ) : null}
      {organizations.data.organizations.length === 0 ? (
        <EmptyState title="Todavía no hay prestamistas verificados" />
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Negocio</th>
                <th>Zona</th>
                <th className="num">Equipo</th>
                <th className="num">Clientes</th>
                <th className="num">Préstamos abiertos</th>
                <th>Plan</th>
                <th>Estado</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {organizations.data.organizations.map((organization) => (
                <tr key={organization.id}>
                  <td>
                    {organization.name}
                    {organization.slug ? <div className="muted">/l/{organization.slug}</div> : null}
                  </td>
                  <td>{organization.department ?? "—"}</td>
                  <td className="num">{organization.staffUsers}</td>
                  <td className="num">{organization.borrowers}</td>
                  <td className="num">{organization.activeLoans}</td>
                  <td>
                    <select
                      aria-label={`Plan de ${organization.name}`}
                      value={organization.plan ?? ""}
                      onChange={(event) => setPlan.mutate({ id: organization.id, plan: (event.target.value || null) as LenderPlan | null })}
                    >
                      <option value="">{planName(null)}</option>
                      {LENDER_PLANS.map((plan) => (
                        <option key={plan} value={plan}>
                          {planName(plan)}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <Badge tone={organization.verificationStatus === "VERIFIED" ? "ok" : organization.verificationStatus === "SUSPENDED" ? "danger" : "warn"}>
                      {ORG_LABELS[organization.verificationStatus]}
                    </Badge>
                  </td>
                  <td>
                    {organization.verificationStatus === "SUSPENDED" ? (
                      <Button small variant="secondary" onClick={() => change.mutate({ id: organization.id, action: "reactivate" })}>
                        Reactivar
                      </Button>
                    ) : (
                      <Button small variant="danger" onClick={() => change.mutate({ id: organization.id, action: "suspend" })}>
                        Suspender
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pager page={organizations.data.page} onChange={setOffset} />
    </Card>
  );
}

const ACCOUNT_ROLES: Record<AccountView["role"], string> = { APPLICANT: "Solicitante", OWNER: "Dueño de prestamista" };

/** Soporte: encontrar a quien olvidó su contraseña o abusa del mercado. Solo datos de contacto, nunca la cartera. */
function Accounts() {
  const [term, setTerm] = useState("");
  const [search, setSearch] = useState("");
  const [reset, setReset] = useState<PasswordResetView | null>(null);
  const client = useQueryClient();
  const toast = useToast();
  const accounts = useQuery({
    queryKey: ["platform", "accounts", search],
    queryFn: () => api<{ accounts: AccountView[] }>(`/platform/accounts?q=${encodeURIComponent(search)}`),
    select: (data) => data.accounts,
    enabled: search.length >= 2,
  });
  const refresh = () => void client.invalidateQueries({ queryKey: ["platform", "accounts"] });
  const resetPassword = useMutation({
    mutationFn: (id: string) => api<{ reset: PasswordResetView }>(`/platform/accounts/${id}/reset-password`, { method: "POST" }),
    onSuccess: (data) => setReset(data.reset),
  });
  const setStatus = useMutation({
    mutationFn: ({ id, suspend }: { id: string; suspend: boolean }) => api(`/platform/accounts/${id}/${suspend ? "suspend" : "reactivate"}`, { method: "POST" }),
    onSuccess: (_data, variables) => {
      refresh();
      toast(variables.suspend ? "Solicitante suspendido." : "Solicitante reactivado.");
    },
  });

  return (
    <Card title="Buscar una cuenta">
      <form
        className="row"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          setSearch(term.trim());
        }}
      >
        <Field label="Nombre, teléfono, correo o negocio">{(props) => <input {...props} value={term} maxLength={80} onChange={(event) => setTerm(event.target.value)} />}</Field>
        <Button type="submit" disabled={term.trim().length < 2}>
          Buscar
        </Button>
      </form>
      <p className="muted">Aquí se restablece la contraseña de un solicitante o de un dueño que la olvidó, y se suspende a un solicitante que abusa del mercado. No se ve ninguna cartera.</p>
      {resetPassword.isError || setStatus.isError ? (
        <div className="notice danger" role="alert">
          {messageOf(resetPassword.error ?? setStatus.error)}
        </div>
      ) : null}
      {search.length < 2 ? null : accounts.isPending ? (
        <Loading />
      ) : accounts.isError ? (
        <ErrorNotice error={accounts.error} />
      ) : accounts.data.length === 0 ? (
        <EmptyState title="No encontré ninguna cuenta con eso" />
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Nombre</th>
                <th>Tipo</th>
                <th>Contacto</th>
                <th>Negocio</th>
                <th>Estado</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {accounts.data.map((account) => (
                <tr key={account.id}>
                  <td>{account.fullName}</td>
                  <td>{ACCOUNT_ROLES[account.role]}</td>
                  <td>{account.email ?? account.phone ?? "—"}</td>
                  <td>{account.organizationName}</td>
                  <td>
                    <Badge tone={account.status === "ACTIVE" ? "ok" : "danger"}>{account.status === "ACTIVE" ? "Activa" : "Suspendida"}</Badge>
                  </td>
                  <td>
                    <div className="row">
                      {account.status === "ACTIVE" ? (
                        <Button small variant="secondary" loading={resetPassword.isPending && resetPassword.variables === account.id} onClick={() => resetPassword.mutate(account.id)}>
                          Restablecer contraseña
                        </Button>
                      ) : null}
                      {account.role === "APPLICANT" ? (
                        <Button small variant="secondary" onClick={() => setStatus.mutate({ id: account.id, suspend: account.status === "ACTIVE" })}>
                          {account.status === "ACTIVE" ? "Suspender" : "Reactivar"}
                        </Button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {reset ? <ResetResult reset={reset} onClose={() => setReset(null)} /> : null}
    </Card>
  );
}

function ResetResult({ reset, onClose }: { reset: PasswordResetView; onClose: () => void }) {
  const toast = useToast();
  const text = `Tu contraseña provisional de CrediSmart es: ${reset.temporaryPassword}\nEntra y cámbiala enseguida desde «Contraseña».`;
  return (
    <Modal title="Contraseña restablecida" onClose={onClose}>
      <div className="stack">
        <p>
          La cuenta de <strong>{reset.fullName}</strong> tiene una contraseña provisional. Se muestra <strong>una sola vez</strong>: cópiala y entrégasela por un medio seguro, después de confirmar que es la persona. Sus sesiones abiertas se cerraron.
        </p>
        <p>
          <code>{reset.temporaryPassword}</code>
        </p>
        <div className="row">
          <Button variant="secondary" onClick={() => navigator.clipboard.writeText(text).then(() => toast("Copiado."), () => toast("No se pudo copiar.", "danger"))}>
            Copiar
          </Button>
          <Button onClick={onClose}>Listo</Button>
        </div>
      </div>
    </Modal>
  );
}

const REQUEST_STATUS_LABELS: Record<ModerationRequestView["status"], string> = { OPEN: "Abierta", ACCEPTED: "Aceptada", EXPIRED: "Caducó", CANCELLED: "Cerrada" };
const percent = (part: number, whole: number) => (whole === 0 ? "—" : `${Math.round((part / whole) * 100)} %`);

/** El mercado visto por la plataforma: números reales (sin datos de personas) y moderación de solicitudes. */
function MarketOps() {
  const metrics = useQuery({
    queryKey: ["platform", "market", "metrics"],
    queryFn: () => api<{ metrics: MarketMetricsView }>("/platform/market/metrics"),
    select: (data) => data.metrics,
  });
  if (metrics.isPending) return <Loading />;
  if (metrics.isError) return <ErrorNotice error={metrics.error} />;
  const m = metrics.data;
  const closed = m.requests.accepted + m.requests.expired + m.requests.cancelled;
  return (
    <div className="stack">
      <div className="grid cols-4">
        <Stat label="Prestamistas verificados" value={m.lenders.verified} hint={`${m.lenders.pendingApplications} por revisar · ${m.lenders.suspended} suspendidos`} />
        <Stat label="Personas que buscan crédito" value={m.applicants.active} hint={`${m.requests.last30Days} solicitudes en los últimos 30 días`} />
        <Stat label="Solicitudes con al menos una oferta" value={percent(m.requests.withOffers, m.requests.total)} hint={`${m.requests.withOffers} de ${m.requests.total} · ${m.requests.open} abiertas hoy`} />
        <Stat label="Terminaron en una elección" value={percent(m.requests.accepted, closed)} hint={`${m.requests.accepted} elegidas · ${m.requests.expired} caducaron · ${m.requests.cancelled} cerradas`} />
      </div>
      <div className="grid cols-4">
        <Stat label="Ofertas enviadas" value={m.offers.total} />
        <Stat label="TEA promedio ofrecida" value={m.offers.averageAprBp === null ? "—" : formatBp(m.offers.averageAprBp)} />
        <Stat label="TEA promedio elegida" value={m.offers.acceptedAverageAprBp === null ? "—" : formatBp(m.offers.acceptedAverageAprBp)} hint="Si es menor que la ofrecida, la gente elige la más barata." />
        <Stat label="Primera oferta llega en" value={m.offers.averageHoursToFirstOffer === null ? "—" : m.offers.averageHoursToFirstOffer < 1 ? "menos de 1 h" : `${m.offers.averageHoursToFirstOffer} h`} hint="Promedio desde que se publica." />
      </div>
      <Card title="Pedidos que siguieron con el prestamista elegido">
        <p>
          {m.handoffs.pending} en revisión · {m.handoffs.approved} aprobados · {m.handoffs.rejected} rechazados
        </p>
        <p className="muted">
          Planes: {m.lenders.byPlan.map((entry) => `${planName(entry.plan)} ${entry.count}`).join(" · ") || "—"}
        </p>
      </Card>
      <Card title="Oferta y demanda por departamento">
        {m.departments.length === 0 ? (
          <EmptyState title="Todavía no hay datos por departamento" />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Departamento</th>
                  <th className="num">Solicitudes abiertas</th>
                  <th className="num">Prestamistas verificados</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {m.departments.map((department) => (
                  <tr key={department.department}>
                    <td>{department.department}</td>
                    <td className="num">{department.openRequests}</td>
                    <td className="num">{department.verifiedLenders}</td>
                    <td>{department.openRequests > 0 && department.verifiedLenders === 0 ? <Badge tone="warn">Sin prestamistas: nadie responde</Badge> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <Moderation />
    </div>
  );
}

function Moderation() {
  const [status, setStatus] = useState<"OPEN" | "">("OPEN");
  const [offset, setOffset] = useState(0);
  const [closing, setClosing] = useState<ModerationRequestView | null>(null);
  const requests = useQuery({
    queryKey: ["platform", "market", "requests", status, offset],
    queryFn: () => api<{ requests: ModerationRequestView[]; page: PageInfo }>(`/platform/market/requests?offset=${offset}${status ? `&status=${status}` : ""}`),
    placeholderData: (previous) => previous,
  });
  return (
    <Card
      title={status === "OPEN" ? "Solicitudes abiertas" : "Todas las solicitudes"}
      action={
        <Button small variant="secondary" onClick={() => {
            setStatus(status === "OPEN" ? "" : "OPEN");
            setOffset(0);
          }}>
          {status === "OPEN" ? "Ver todas" : "Ver solo las abiertas"}
        </Button>
      }
    >
      <p className="muted">Revisa que el texto no tenga datos personales ni abusos. Al cerrar una, la persona recibe el motivo y puede publicar otra.</p>
      {requests.isPending ? (
        <Loading />
      ) : requests.isError ? (
        <ErrorNotice error={requests.error} />
      ) : requests.data.requests.length === 0 ? (
        <EmptyState title="No hay solicitudes" />
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Quién</th>
                <th>Pide</th>
                <th>Para qué</th>
                <th>Zona</th>
                <th className="num">Ofertas</th>
                <th>Estado</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {requests.data.requests.map((request) => (
                <tr key={request.id}>
                  <td>
                    {request.applicantName}
                    <div className="muted">{formatDate(request.createdOn)}</div>
                  </td>
                  <td>
                    {formatCents(request.amountCents)}
                    <div className="muted">{request.installments} cuotas</div>
                  </td>
                  <td>{request.purpose ?? "—"}</td>
                  <td>{request.department}</td>
                  <td className="num">{request.offersCount}</td>
                  <td>
                    <Badge tone={request.status === "OPEN" ? "info" : "neutral"}>{REQUEST_STATUS_LABELS[request.status]}</Badge>
                  </td>
                  <td>
                    {request.status === "OPEN" ? (
                      <Button small variant="danger" onClick={() => setClosing(request)}>
                        Cerrar
                      </Button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {closing ? <CloseRequestModal request={closing} onClose={() => setClosing(null)} /> : null}
      <Pager page={requests.data?.page} onChange={setOffset} />
    </Card>
  );
}

function CloseRequestModal({ request, onClose }: { request: ModerationRequestView; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const client = useQueryClient();
  const toast = useToast();
  const close = useMutation({
    mutationFn: () => api(`/platform/market/requests/${request.id}/close`, { method: "POST", body: { reason } }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["platform", "market"] });
      toast("Solicitud cerrada. La persona recibió el motivo.");
      onClose();
    },
  });
  return (
    <Modal title={`Cerrar la solicitud de ${request.applicantName}`} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          close.mutate();
        }}
      >
        <p className="muted">Los prestamistas dejan de verla y sus ofertas quedan sin efecto.</p>
        {close.isError ? (
          <div className="notice danger" role="alert">
            {messageOf(close.error)}
          </div>
        ) : null}
        <Field label="Motivo (la persona lo leerá)">{(props) => <textarea {...props} rows={3} maxLength={300} value={reason} onChange={(event) => setReason(event.target.value)} />}</Field>
        <div className="row">
          <Button type="submit" variant="danger" loading={close.isPending} disabled={reason.trim().length < 5}>
            Cerrar solicitud
          </Button>
          <Button type="button" variant="secondary" onClick={onClose}>
            Volver
          </Button>
        </div>
      </form>
    </Modal>
  );
}
