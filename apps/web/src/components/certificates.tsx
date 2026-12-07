import type { CertificateStatsView, CertificateSummaryView, CertificateView, MyCreditRequestView } from "@app/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { formatDate } from "../lib/format";
import { Badge, Button, Card, EmptyState, ErrorNotice, Field, Loading, useToast } from "./ui";

const STATUS: Record<CertificateView["status"], { label: string; tone: "ok" | "warn" | "neutral" }> = {
  VALID: { label: "Vigente", tone: "ok" },
  EXPIRED: { label: "Vencida", tone: "warn" },
  REVOKED: { label: "Anulada", tone: "neutral" },
};

/** Los hechos de cómo ha pagado la persona, en palabras sencillas. */
export function CertificateFacts({ stats }: { stats: CertificateStatsView }) {
  const rows: Array<[string, string]> = [
    ["Cuotas que ya vencieron", String(stats.dueInstallments)],
    ["Pagadas a tiempo", String(stats.paidOnTime)],
    ["Pagadas con atraso", String(stats.paidLate)],
    ["Vencidas sin pagar", String(stats.unpaidOverdue)],
    ["Mayor atraso al pagar", stats.worstDaysLate > 0 ? `${stats.worstDaysLate} día${stats.worstDaysLate === 1 ? "" : "s"}` : "ninguno"],
    ["Préstamos pagados por completo", String(stats.paidOffLoans)],
    ...(stats.writtenOffLoans > 0 ? ([["Préstamos castigados", String(stats.writtenOffLoans)]] as Array<[string, string]>) : []),
  ];
  return (
    <dl className="kv">
      {rows.map(([label, value]) => (
        <div key={label} style={{ display: "contents" }}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function CopyCode({ code }: { code: string }) {
  const toast = useToast();
  return (
    <Button variant="secondary" small onClick={() => navigator.clipboard.writeText(code).then(() => toast("Código copiado."), () => toast("No se pudo copiar.", "danger"))}>
      Copiar código
    </Button>
  );
}

function CertificateRow({ certificate, onRevoke, revoking }: { certificate: CertificateView; onRevoke?: () => void; revoking?: boolean }) {
  const status = STATUS[certificate.status];
  return (
    <li style={{ padding: "0.75rem 0", borderTop: "1px solid var(--line, #e3e8e8)" }}>
      <div className="row" style={{ justifyContent: "space-between", alignItems: "center", flexWrap: "wrap" }}>
        <div>
          <strong style={{ fontFamily: "ui-monospace, Consolas, monospace", letterSpacing: "0.05em" }}>{certificate.code}</strong> <Badge tone={status.tone}>{status.label}</Badge>
          <div className="muted small">
            Emitida el {formatDate(certificate.issuedOn)} · {certificate.status === "EXPIRED" ? "venció" : "vence"} el {formatDate(certificate.expiresOn)}
          </div>
        </div>
        <div className="row">
          {certificate.status === "VALID" ? <CopyCode code={certificate.code} /> : null}
          <Link className="btn secondary small" to={`/constancia/${certificate.code}`}>
            Ver e imprimir
          </Link>
          {certificate.status === "VALID" && onRevoke ? (
            <Button variant="secondary" small loading={revoking} onClick={onRevoke}>
              Anular
            </Button>
          ) : null}
        </div>
      </div>
    </li>
  );
}

/** El prestamista emite la constancia de pagos de un cliente y ve las que ya emitió. */
export function CertificatesCard({ borrowerId, canIssue }: { borrowerId: string; canIssue: boolean }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const key = ["certificates", borrowerId];
  const list = useQuery({ queryKey: key, queryFn: () => api<{ certificates: CertificateView[] }>(`/borrowers/${borrowerId}/certificates`), select: (data) => data.certificates });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: key });
  const issue = useMutation({
    mutationFn: () => api<{ certificate: CertificateView }>(`/borrowers/${borrowerId}/certificates`, { method: "POST" }),
    onSuccess: () => {
      refresh();
      toast("Constancia emitida. Entrégale el código a tu cliente.");
    },
  });
  const revoke = useMutation({
    mutationFn: (id: string) => api(`/certificates/${id}/revoke`, { method: "POST" }),
    onSuccess: () => {
      refresh();
      toast("Constancia anulada.");
    },
  });
  return (
    <Card
      title="Constancia de pagos"
      action={
        canIssue ? (
          <Button variant="secondary" small loading={issue.isPending} onClick={() => issue.mutate()}>
            Emitir constancia
          </Button>
        ) : undefined
      }
    >
      <p className="muted small">
        Un papel con un código que dice cómo te ha pagado este cliente. Es suyo: él decide a quién se lo muestra, puede anularlo y, si quiere, adjuntarlo a su solicitud en el mercado. Vale 90 días; al emitir otra, la anterior se anula.
      </p>
      {issue.isError ? <ErrorNotice error={issue.error} /> : null}
      {revoke.isError ? <ErrorNotice error={revoke.error} /> : null}
      {list.isPending ? (
        <Loading />
      ) : list.isError ? (
        <ErrorNotice error={list.error} />
      ) : list.data.length === 0 ? (
        <EmptyState title="Todavía no has emitido ninguna">Cuando el cliente ya tenga cuotas vencidas o un préstamo pagado, puedes emitirle su constancia.</EmptyState>
      ) : (
        <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {list.data.map((certificate) => (
            <CertificateRow key={certificate.id} certificate={certificate} onRevoke={canIssue ? () => revoke.mutate(certificate.id) : undefined} revoking={revoke.isPending && revoke.variables === certificate.id} />
          ))}
        </ul>
      )}
    </Card>
  );
}

/** En su portal, la persona ve sus constancias con el código para compartirlas y puede anularlas. */
export function MyCertificatesCard() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const list = useQuery({ queryKey: ["portal-certificates"], queryFn: () => api<{ certificates: CertificateView[] }>("/portal/certificates"), select: (data) => data.certificates });
  const revoke = useMutation({
    mutationFn: (id: string) => api(`/portal/certificates/${id}/revoke`, { method: "POST" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["portal-certificates"] });
      toast("Constancia anulada: su código ya no sirve.");
    },
  });
  if (list.isPending || list.isError || list.data.length === 0) {
    return null;
  }
  return (
    <Card title="Mis constancias de pagos">
      <p className="muted small">
        Tu prestamista te entregó una constancia de cómo has pagado. Es tuya: compártela solo con quien tú quieras (por ejemplo, otro prestamista) y anúlala cuando ya no la necesites.
      </p>
      {revoke.isError ? <ErrorNotice error={revoke.error} /> : null}
      <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {list.data.map((certificate) => (
          <CertificateRow key={certificate.id} certificate={certificate} onRevoke={() => revoke.mutate(certificate.id)} revoking={revoke.isPending && revoke.variables === certificate.id} />
        ))}
      </ul>
    </Card>
  );
}

/** Lo que ve un prestamista del mercado de la constancia de quien pide (sin su nombre). */
export function CertificateSummary({ certificate }: { certificate: CertificateSummaryView }) {
  const { stats } = certificate;
  return (
    <div className="small" style={{ marginTop: 4 }}>
      <Badge tone="ok">Constancia de pagos de {certificate.lenderName}</Badge>
      <div className="muted">
        {stats.paidOnTime} a tiempo, {stats.paidLate} con atraso y {stats.unpaidOverdue} sin pagar, de {stats.dueInstallments} cuotas vencidas · {stats.paidOffLoans} préstamo{stats.paidOffLoans === 1 ? "" : "s"} pagado{stats.paidOffLoans === 1 ? "" : "s"} · emitida el {formatDate(certificate.issuedOn)}
      </div>
    </div>
  );
}

/** Quien pide crédito adjunta (o quita) su constancia de pagos con el código que le dio un prestamista. */
export function ApplicantCertificate({ request }: { request: MyCreditRequestView }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [code, setCode] = useState("");
  const done = () => void queryClient.invalidateQueries({ queryKey: ["market"] });
  const attach = useMutation({
    mutationFn: () => api(`/marketplace/requests/${request.id}/certificate`, { method: "PUT", body: { code } }),
    onSuccess: () => {
      setCode("");
      done();
      toast("Constancia adjunta: los prestamistas verán los hechos, no tu nombre.");
    },
  });
  const detach = useMutation({
    mutationFn: () => api(`/marketplace/requests/${request.id}/certificate`, { method: "DELETE" }),
    onSuccess: () => {
      done();
      toast("Constancia quitada.");
    },
  });
  if (request.status !== "OPEN") {
    return request.certificate ? <CertificateSummary certificate={request.certificate} /> : null;
  }
  return (
    <div className="stack" style={{ marginTop: 8 }}>
      {request.certificate ? (
        <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
          <CertificateSummary certificate={request.certificate} />
          <Button variant="secondary" small loading={detach.isPending} onClick={() => detach.mutate()}>
            Quitar mi constancia
          </Button>
        </div>
      ) : (
        <form
          className="row"
          style={{ alignItems: "end" }}
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            attach.mutate();
          }}
        >
          <Field label="¿Tienes una constancia de pagos?" hint="Si un prestamista te dio su código, adjúntala para que los demás vean cómo has pagado (sin tu nombre).">
            {(props) => <input {...props} value={code} maxLength={24} autoCapitalize="characters" onChange={(event) => setCode(event.target.value)} />}
          </Field>
          <Button type="submit" variant="secondary" loading={attach.isPending} disabled={code.replace(/[\s-]/g, "").length < 8}>
            Adjuntar
          </Button>
        </form>
      )}
      {attach.isError ? <ErrorNotice error={attach.error} /> : null}
      {detach.isError ? <ErrorNotice error={detach.error} /> : null}
    </div>
  );
}
