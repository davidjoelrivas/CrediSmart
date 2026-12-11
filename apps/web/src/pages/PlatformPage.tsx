import { Pager } from "../components/Pager";
import { ResetTwoFactorModal } from "../components/two-factor";
import {
  formatCents,
  formatUsd,
  INVOICE_PAYMENT_METHODS,
  LENDER_PLANS,
  planName,
  type AccountSupportView,
  type AccountView,
  type BillingSummaryView,
  type GenerateInvoicesResult,
  type InvoiceFilter,
  type InvoicePaymentMethod,
  type PlanPricesView,
  type SubscriptionInvoiceView,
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
import { Badge, Button, Card, EmptyState, ErrorNotice, Field, Loading, Modal, MoneyInput, PageHead, Stat, useToast, type Tone } from "../components/ui";
import { centsToInput, parseLempiras } from "../lib/money-input";
import { api, messageOf } from "../lib/api";
import { formatBp, formatDate } from "../lib/format";
import { PaymentAccountsCard } from "../components/payment-accounts";
import { NoticesQueue } from "../components/subscription-payments";
import { PlatformTrustSection } from "../components/trust";
import { ModulePricesCard, OrganizationModulesModal } from "../components/my-system";
import { BUSINESS_TYPE_LABELS, MODULE_KEYS } from "@app/contracts";

const STATUS_LABELS: Record<LenderApplicationStatus, string> = {
  REQUESTED: "Por revisar",
  IN_REVIEW: "En revisión",
  VERIFIED: "Verificado",
  REJECTED: "Rechazado",
};
const STATUS_TONES: Record<LenderApplicationStatus, Tone> = { REQUESTED: "warn", IN_REVIEW: "info", VERIFIED: "ok", REJECTED: "danger" };
const ORG_LABELS: Record<PlatformOrganizationView["verificationStatus"], string> = { PENDING: "Pendiente", VERIFIED: "Activo", SUSPENDED: "Suspendido" };

type Tab = "applications" | "lenders" | "market" | "trust" | "billing" | "accounts";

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
        <button role="tab" aria-selected={tab === "trust"} className={`btn small ${tab === "trust" ? "" : "secondary"}`} onClick={() => setTab("trust")}>
          Confianza
        </button>
        <button role="tab" aria-selected={tab === "billing"} className={`btn small ${tab === "billing" ? "" : "secondary"}`} onClick={() => setTab("billing")}>
          Facturación
        </button>
        <button role="tab" aria-selected={tab === "accounts"} className={`btn small ${tab === "accounts" ? "" : "secondary"}`} onClick={() => setTab("accounts")}>
          Cuentas
        </button>
      </div>
      {tab === "applications" ? <Applications /> : tab === "lenders" ? <Lenders /> : tab === "market" ? <MarketOps /> : tab === "trust" ? <PlatformTrustSection /> : tab === "billing" ? <Billing /> : <Accounts />}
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
  const [editing, setEditing] = useState<PlatformOrganizationView | null>(null);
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
                    <div className="small muted">
                      {BUSINESS_TYPE_LABELS[organization.businessType]} · {MODULE_KEYS.filter((key) => organization.modules[key]).length} de {MODULE_KEYS.length} módulos
                    </div>
                    <Button small variant="ghost" aria-label={`Módulos de ${organization.name}`} onClick={() => setEditing(organization)}>
                      Módulos
                    </Button>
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
      {editing ? <OrganizationModulesModal organization={editing} onClose={() => setEditing(null)} /> : null}
    </Card>
  );
}

const ACCOUNT_ROLES: Record<AccountView["role"], string> = { APPLICANT: "Solicitante", OWNER: "Dueño de prestamista" };

/** Soporte: encontrar a quien olvidó su contraseña o abusa del mercado. Solo datos de contacto, nunca la cartera. */
function Accounts() {
  const [term, setTerm] = useState("");
  const [search, setSearch] = useState("");
  const [reset, setReset] = useState<PasswordResetView | null>(null);
  const [resettingTwoFactor, setResettingTwoFactor] = useState<AccountSupportView | null>(null);
  const client = useQueryClient();
  const toast = useToast();
  const accounts = useQuery({
    queryKey: ["platform", "accounts", search],
    queryFn: () => api<{ accounts: AccountSupportView[] }>(`/platform/accounts?q=${encodeURIComponent(search)}`),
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
                      {account.twoFactor ? (
                        <Button small variant="secondary" onClick={() => setResettingTwoFactor(account)}>
                          Quitar dos pasos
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
      {resettingTwoFactor ? (
        <ResetTwoFactorModal path={`/platform/accounts/${resettingTwoFactor.id}/two-factor/reset`} fullName={resettingTwoFactor.fullName} onClose={() => setResettingTwoFactor(null)} onDone={refresh} />
      ) : null}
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

const INVOICE_STATUS: Record<SubscriptionInvoiceView["status"], string> = { PENDING: "Pendiente", PAID: "Pagada", VOID: "Anulada" };
const PAYMENT_METHOD_LABELS: Record<InvoicePaymentMethod, string> = { TRANSFER: "Transferencia", CASH: "Efectivo", CARD: "Tarjeta", OTHER: "Otro" };
const INVOICE_TABS: Array<{ id: "" | InvoiceFilter; label: string }> = [
  { id: "PENDING", label: "Pendientes" },
  { id: "OVERDUE", label: "Vencidas" },
  { id: "PAID", label: "Pagadas" },
  { id: "VOID", label: "Anuladas" },
  { id: "", label: "Todas" },
];
/** Hoy en la hora del equipo, AAAA-MM-DD. */
const localToday = () => new Date().toLocaleDateString("en-CA");

/** Facturación de la suscripción: precios, emitir las facturas del mes, cobrar y anular. El cobro todavía no es automático. */
function Billing() {
  const summary = useQuery({ queryKey: ["platform", "billing", "summary"], queryFn: () => api<{ summary: BillingSummaryView }>("/platform/billing/summary"), select: (data) => data.summary });
  return (
    <div className="stack">
      <p className="notice info-box">
        El cobro todavía no es automático (no hay pasarela de pago): emite las facturas del mes. El prestamista paga a una de tus cuentas y te avisa; tú confirmas el aviso (o, si te pagó por otro medio, registras el pago en la factura). Nadie se suspende solo por una factura vencida: tú decides en «Prestamistas».
      </p>
      {summary.data ? (
        <div className="grid cols-3">
          <Stat label="Por cobrar" value={formatUsd(summary.data.pendingCents)} />
          <Stat label="Vencido" value={formatUsd(summary.data.overdueCents)} hint={`${summary.data.overdueCount} facturas vencidas`} tone={summary.data.overdueCount > 0 ? "danger" : undefined} />
          <Stat label="Cobrado este mes" value={formatUsd(summary.data.paidThisMonthCents)} />
        </div>
      ) : null}
      <NoticesQueue />
      <PaymentAccountsCard scope="platform" />
      <PlanPrices />
      <ModulePricesCard />
      <GenerateInvoices />
      <Invoices />
    </div>
  );
}

function PlanPrices() {
  const client = useQueryClient();
  const toast = useToast();
  const prices = useQuery({ queryKey: ["platform", "billing", "prices"], queryFn: () => api<{ prices: PlanPricesView }>("/platform/billing/prices"), select: (data) => data.prices });
  const [form, setForm] = useState<Record<LenderPlan, string> | null>(null);
  const values = form ?? (prices.data ? (Object.fromEntries(LENDER_PLANS.map((plan) => [plan, prices.data[plan] === null ? "" : centsToInput(prices.data[plan]!)])) as Record<LenderPlan, string>) : null);
  const save = useMutation({
    mutationFn: () => {
      const body = {} as Record<LenderPlan, number | null>;
      for (const plan of LENDER_PLANS) {
        const text = values![plan].trim();
        const cents = text === "" ? null : parseLempiras(text);
        // Vacío es «por confirmar»; un texto que no es un monto es un error, no se toma como vacío.
        if (text !== "" && cents === null) throw new Error(`Revisa el precio del plan ${planName(plan)}`);
        body[plan] = cents;
      }
      return api<{ prices: PlanPricesView }>("/platform/billing/prices", { method: "PUT", body });
    },
    onSuccess: () => {
      setForm(null);
      void client.invalidateQueries({ queryKey: ["platform", "billing"] });
      toast("Precios guardados.");
    },
  });
  if (prices.isPending || !values) return <Loading />;
  if (prices.isError) return <ErrorNotice error={prices.error} />;
  return (
    <Card title="Precio mensual de cada plan">
      <form
        className="stack"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <p className="muted">Vacío = «por confirmar» y 0 = «gratis»: en los dos casos ese plan no se factura. Los precios se ven en la página pública de planes.</p>
        {save.isError ? (
          <div className="notice danger" role="alert">
            {messageOf(save.error)}
          </div>
        ) : null}
        <div className="form-grid">
          {LENDER_PLANS.map((plan) => (
            <Field key={plan} label={`${planName(plan)} (US$ al mes)`}>
              {(props) => <MoneyInput {...props} symbol="US$" value={values[plan]} onChange={(value) => setForm({ ...values, [plan]: value })} />}
            </Field>
          ))}
        </div>
        <div>
          <Button type="submit" loading={save.isPending}>
            Guardar precios
          </Button>
        </div>
      </form>
    </Card>
  );
}

function GenerateInvoices() {
  const client = useQueryClient();
  const [period, setPeriod] = useState(localToday().slice(0, 7));
  const generate = useMutation({
    mutationFn: () => api<{ result: GenerateInvoicesResult }>("/platform/billing/generate", { method: "POST", body: { period } }),
    onSuccess: () => void client.invalidateQueries({ queryKey: ["platform", "billing"] }),
  });
  return (
    <Card title="Emitir las facturas de un mes">
      <form
        className="row"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          generate.mutate();
        }}
      >
        <Field label="Mes">{(props) => <input {...props} type="month" value={period} max={localToday().slice(0, 7)} onChange={(event) => setPeriod(event.target.value)} />}</Field>
        <Button type="submit" loading={generate.isPending} disabled={!/^\d{4}-\d{2}$/.test(period)}>
          Emitir facturas
        </Button>
      </form>
      <p className="muted">Se factura a cada prestamista verificado con un plan de precio mayor que cero. No se duplica: si ya tiene la factura de ese mes, se omite. Cada dueño recibe un aviso.</p>
      {generate.isError ? (
        <div className="notice danger" role="alert">
          {messageOf(generate.error)}
        </div>
      ) : null}
      {generate.data ? (
        <div className="notice ok" role="status">
          {generate.data.result.created} facturas nuevas · {generate.data.result.alreadyBilled} ya estaban emitidas · {generate.data.result.notBillable} sin facturar (piloto o plan sin precio)
          {generate.data.result.unpriced > 0 ? `, de ellas ${generate.data.result.unpriced} cobran por módulos y les falta precio al núcleo o a un módulo` : ""}.
        </div>
      ) : null}
    </Card>
  );
}

function Invoices() {
  const [tab, setTab] = useState<"" | InvoiceFilter>("PENDING");
  const [offset, setOffset] = useState(0);
  const [paying, setPaying] = useState<SubscriptionInvoiceView | null>(null);
  const [voiding, setVoiding] = useState<SubscriptionInvoiceView | null>(null);
  const invoices = useQuery({
    queryKey: ["platform", "billing", "invoices", tab, offset],
    queryFn: () => api<{ invoices: SubscriptionInvoiceView[]; page: PageInfo }>(`/platform/billing/invoices?offset=${offset}${tab ? `&status=${tab}` : ""}`),
    placeholderData: (previous) => previous,
  });
  return (
    <Card title="Facturas">
      <div className="row tabs" role="tablist" aria-label="Filtrar facturas">
        {INVOICE_TABS.map((item) => (
          <button
            key={item.label}
            role="tab"
            aria-selected={tab === item.id}
            className={`btn small ${tab === item.id ? "" : "secondary"}`}
            onClick={() => {
              setTab(item.id);
              setOffset(0);
            }}
          >
            {item.label}
          </button>
        ))}
      </div>
      {invoices.isPending ? (
        <Loading />
      ) : invoices.isError ? (
        <ErrorNotice error={invoices.error} />
      ) : invoices.data.invoices.length === 0 ? (
        <EmptyState title="No hay facturas aquí" />
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Prestamista</th>
                <th>Mes</th>
                <th className="num">Monto</th>
                <th>Vence</th>
                <th>Estado</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {invoices.data.invoices.map((invoice) => (
                <tr key={invoice.id}>
                  <td>
                    {invoice.organizationName}
                    <div className="muted">{invoice.billingModel === "MODULES" ? "Por módulos" : `Plan ${invoice.planName}`}</div>
                    {invoice.lines ? (
                      <ul className="muted small" aria-label={`Detalle de ${invoice.organizationName}`}>
                        {invoice.lines.map((line) => (
                          <li key={line.key}>
                            {line.label}: {formatUsd(line.cents)}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </td>
                  <td>{invoice.period}</td>
                  <td className="num">{formatUsd(invoice.amountCents)}</td>
                  <td>{formatDate(invoice.dueOn)}</td>
                  <td>
                    <Badge tone={invoice.status === "PAID" ? "ok" : invoice.overdue ? "danger" : invoice.status === "VOID" ? "neutral" : "warn"}>
                      {invoice.overdue ? "Vencida" : INVOICE_STATUS[invoice.status]}
                    </Badge>
                    {invoice.status === "PAID" && invoice.paymentMethod ? (
                      <div className="muted">
                        {PAYMENT_METHOD_LABELS[invoice.paymentMethod]} · {formatDate(invoice.paidOn!)}
                        {invoice.paymentReference ? ` · ${invoice.paymentReference}` : ""}
                      </div>
                    ) : null}
                    {invoice.status === "VOID" ? <div className="muted">{invoice.voidReason}</div> : null}
                  </td>
                  <td>
                    {invoice.status === "PENDING" ? (
                      <div className="row">
                        <Button small onClick={() => setPaying(invoice)}>
                          Registrar pago
                        </Button>
                        <Button small variant="secondary" onClick={() => setVoiding(invoice)}>
                          Anular
                        </Button>
                      </div>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pager page={invoices.data?.page} onChange={setOffset} />
      {paying ? <PayInvoiceModal invoice={paying} onClose={() => setPaying(null)} /> : null}
      {voiding ? <VoidInvoiceModal invoice={voiding} onClose={() => setVoiding(null)} /> : null}
    </Card>
  );
}

function PayInvoiceModal({ invoice, onClose }: { invoice: SubscriptionInvoiceView; onClose: () => void }) {
  const client = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState<{ paidOn: string; method: InvoicePaymentMethod; reference: string }>({ paidOn: localToday(), method: "TRANSFER", reference: "" });
  const pay = useMutation({
    mutationFn: () => api(`/platform/billing/invoices/${invoice.id}/pay`, { method: "POST", body: { ...form, reference: form.reference || undefined } }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["platform", "billing"] });
      toast("Pago registrado.");
      onClose();
    },
  });
  return (
    <Modal title={`Pago de ${invoice.organizationName} (${invoice.period})`} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          pay.mutate();
        }}
      >
        <p>
          Monto: <strong>{formatUsd(invoice.amountCents)}</strong>
        </p>
        {pay.isError ? (
          <div className="notice danger" role="alert">
            {messageOf(pay.error)}
          </div>
        ) : null}
        <div className="form-grid">
          <Field label="Fecha del pago">{(props) => <input {...props} type="date" value={form.paidOn} max={localToday()} onChange={(event) => setForm({ ...form, paidOn: event.target.value })} />}</Field>
          <Field label="Cómo pagó">
            {(props) => (
              <select {...props} value={form.method} onChange={(event) => setForm({ ...form, method: event.target.value as InvoicePaymentMethod })}>
                {INVOICE_PAYMENT_METHODS.map((method) => (
                  <option key={method} value={method}>
                    {PAYMENT_METHOD_LABELS[method]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Referencia (opcional)" wide>
            {(props) => <input {...props} value={form.reference} maxLength={100} placeholder="Número de transferencia o recibo" onChange={(event) => setForm({ ...form, reference: event.target.value })} />}
          </Field>
        </div>
        <div className="row">
          <Button type="submit" loading={pay.isPending}>
            Registrar pago
          </Button>
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function VoidInvoiceModal({ invoice, onClose }: { invoice: SubscriptionInvoiceView; onClose: () => void }) {
  const client = useQueryClient();
  const toast = useToast();
  const [reason, setReason] = useState("");
  const cancel = useMutation({
    mutationFn: () => api(`/platform/billing/invoices/${invoice.id}/void`, { method: "POST", body: { reason } }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["platform", "billing"] });
      toast("Factura anulada.");
      onClose();
    },
  });
  return (
    <Modal title={`Anular la factura de ${invoice.organizationName} (${invoice.period})`} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          cancel.mutate();
        }}
      >
        {cancel.isError ? (
          <div className="notice danger" role="alert">
            {messageOf(cancel.error)}
          </div>
        ) : null}
        <Field label="Motivo">{(props) => <textarea {...props} rows={3} maxLength={300} value={reason} onChange={(event) => setReason(event.target.value)} />}</Field>
        <div className="row">
          <Button type="submit" variant="danger" loading={cancel.isPending} disabled={reason.trim().length < 5}>
            Anular factura
          </Button>
          <Button type="button" variant="secondary" onClick={onClose}>
            Volver
          </Button>
        </div>
      </form>
    </Modal>
  );
}
