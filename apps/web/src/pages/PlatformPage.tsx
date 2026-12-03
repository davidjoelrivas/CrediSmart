import type { AccountView, LenderApplicationStatus, LenderApplicationView, PasswordResetView, PlatformOrganizationView, VerifiedLenderView } from "@app/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Badge, Button, Card, EmptyState, ErrorNotice, Field, Loading, Modal, PageHead, useToast, type Tone } from "../components/ui";
import { api, messageOf } from "../lib/api";
import { formatDate } from "../lib/format";

const STATUS_LABELS: Record<LenderApplicationStatus, string> = {
  REQUESTED: "Por revisar",
  IN_REVIEW: "En revisión",
  VERIFIED: "Verificado",
  REJECTED: "Rechazado",
};
const STATUS_TONES: Record<LenderApplicationStatus, Tone> = { REQUESTED: "warn", IN_REVIEW: "info", VERIFIED: "ok", REJECTED: "danger" };
const ORG_LABELS: Record<PlatformOrganizationView["verificationStatus"], string> = { PENDING: "Pendiente", VERIFIED: "Activo", SUSPENDED: "Suspendido" };

type Tab = "applications" | "lenders" | "accounts";

/** Panel del administrador de plataforma: revisa y verifica prestamistas. Nunca muestra datos de los clientes de un prestamista. */
export function PlatformPage() {
  const [tab, setTab] = useState<Tab>("applications");
  return (
    <>
      <PageHead title="Plataforma" subtitle="Revisa a los prestamistas que piden acceso y administra a los que ya están dentro." />
      <div className="row" role="tablist" aria-label="Secciones" style={{ marginBottom: 12 }}>
        <button role="tab" aria-selected={tab === "applications"} className={`btn small ${tab === "applications" ? "" : "secondary"}`} onClick={() => setTab("applications")}>
          Solicitudes
        </button>
        <button role="tab" aria-selected={tab === "lenders"} className={`btn small ${tab === "lenders" ? "" : "secondary"}`} onClick={() => setTab("lenders")}>
          Prestamistas
        </button>
        <button role="tab" aria-selected={tab === "accounts"} className={`btn small ${tab === "accounts" ? "" : "secondary"}`} onClick={() => setTab("accounts")}>
          Cuentas
        </button>
      </div>
      {tab === "applications" ? <Applications /> : tab === "lenders" ? <Lenders /> : <Accounts />}
    </>
  );
}

function Applications() {
  const [filter, setFilter] = useState<"open" | "all">("open");
  const [selected, setSelected] = useState<LenderApplicationView | null>(null);
  const applications = useQuery({
    queryKey: ["platform", "applications"],
    queryFn: () => api<{ applications: LenderApplicationView[] }>("/platform/applications"),
    select: (data) => data.applications,
  });

  if (applications.isPending) return <Loading />;
  if (applications.isError) return <ErrorNotice error={applications.error} />;
  const rows = applications.data.filter((application) => filter === "all" || application.status === "REQUESTED" || application.status === "IN_REVIEW");

  return (
    <Card
      title={filter === "open" ? "Por decidir" : "Todas las solicitudes"}
      action={
        <Button small variant="secondary" onClick={() => setFilter(filter === "open" ? "all" : "open")}>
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
  const organizations = useQuery({
    queryKey: ["platform", "organizations"],
    queryFn: () => api<{ organizations: PlatformOrganizationView[] }>("/platform/organizations"),
    select: (data) => data.organizations,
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
      {change.isError ? (
        <div className="notice danger" role="alert">
          {messageOf(change.error)}
        </div>
      ) : null}
      {organizations.data.length === 0 ? (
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
                <th className="num">Préstamos activos</th>
                <th>Estado</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {organizations.data.map((organization) => (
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
