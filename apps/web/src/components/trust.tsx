import {
  DEFAULT_ALERT_STATUS_LABELS,
  IDENTITY_STATUS_LABELS,
  type AlertCheckView,
  type DefaultAlertView,
  type DisputedAlertView,
  type LoanAlertStateView,
  type MyIdentityView,
  type PendingIdentityView,
  type RankingEntryView,
} from "@app/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { prepareFile } from "../lib/file-upload";
import { formatCents, formatDate } from "../lib/format";
import { Badge, Button, Card, EmptyState, ErrorNotice, Field, Loading, Modal, useToast, type Tone } from "./ui";

const ALERT_TONES: Record<DefaultAlertView["status"], Tone> = { ACTIVE: "danger", DISPUTED: "warn", RESOLVED: "ok", REMOVED: "neutral", EXPIRED: "neutral" };

/** El Índice de Confianza como una etiqueta: verde desde 70, amarillo desde 45. */
export function TrustScoreBadge({ score }: { score: number | null | undefined }) {
  if (score === null || score === undefined) {
    return <Badge tone="neutral">Índice: aún sin medir</Badge>;
  }
  const tone: Tone = score >= 70 ? "ok" : score >= 45 ? "warn" : "neutral";
  return <Badge tone={tone}>Índice de Confianza {score}/100</Badge>;
}

// ---------------------------------------------------------------------------------------------------------------------------------
// El negocio: antes de registrar a una persona
// ---------------------------------------------------------------------------------------------------------------------------------

/**
 * Mientras se escribe el DNI de un cliente nuevo, se consulta la red. Si tiene alertas, se muestra el aviso y se pide el motivo para
 * seguir (la decisión es del negocio). No dice quién reportó ni el detalle.
 */
export function AlertCheckNotice({ nationalId, acknowledgement, onAcknowledgementChange }: { nationalId: string; acknowledgement: string; onAcknowledgementChange: (value: string) => void }) {
  const digits = nationalId.replace(/\D/g, "");
  const ready = digits.length === 13;
  const check = useQuery({
    queryKey: ["alert-check", digits],
    queryFn: () => api<{ check: AlertCheckView }>("/alerts/check", { method: "POST", body: { nationalId: digits } }),
    select: (data) => data.check,
    enabled: ready,
    staleTime: 60_000,
  });
  if (!ready || !check.data || check.data.openAlerts === 0) {
    return null;
  }
  const active = check.data.openAlerts - check.data.disputed;
  return (
    <div className="notice danger" role="alert" style={{ gridColumn: "1 / -1" }}>
      <strong>Alerta de la red CrediSmart.</strong>{" "}
      {active > 0
        ? `Este DNI tiene ${active === 1 ? "una alerta" : `${active} alertas`} de incumplimiento reportada${active === 1 ? "" : "s"} por otro negocio verificado`
        : "Este DNI tiene una alerta en disputa (la persona dice que no corresponde y la plataforma la está revisando)"}
      {check.data.lastReportedOn ? ` (la más reciente, del ${formatDate(check.data.lastReportedOn)})` : ""}. La decisión es tuya.
      {active > 0 ? (
        <Field label="Si decides registrarlo, ¿por qué sigues adelante?" hint="Queda en tu bitácora y en la red. Por ejemplo: «trae fiador con casa propia».">
          {(props) => <textarea {...props} rows={2} maxLength={300} value={acknowledgement} onChange={(event) => onAcknowledgementChange(event.target.value)} />}
        </Field>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------------------
// El negocio: reportar un préstamo
// ---------------------------------------------------------------------------------------------------------------------------------

export function LoanAlertCard({ loanId }: { loanId: string }) {
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const [note, setNote] = useState("");
  const key = ["loan-alert", loanId];
  const state = useQuery({ queryKey: key, queryFn: () => api<{ state: LoanAlertStateView }>(`/loans/${loanId}/alert`), select: (data) => data.state });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: key });
  const report = useMutation({
    mutationFn: () => api(`/loans/${loanId}/alert`, { method: "POST", body: { confirm: true } }),
    onSuccess: () => {
      setConfirming(false);
      refresh();
      toast("Reportado a la red. Se quita solo cuando el cliente pague.");
    },
  });
  const withdraw = useMutation({
    mutationFn: (alertId: string) => api(`/alerts/${alertId}/withdraw`, { method: "POST", body: { note } }),
    onSuccess: () => {
      setWithdrawing(false);
      refresh();
      toast("Quitaste la alerta.");
    },
  });
  if (state.isPending) return <Loading />;
  if (state.isError) return <ErrorNotice error={state.error} />;
  const { alert, eligible, reason } = state.data;
  const canReport = can("alerts:report");
  return (
    <Card
      title="Red de confianza"
      action={
        canReport && eligible ? (
          <Button variant="danger" small onClick={() => setConfirming(true)}>
            Reportar incumplimiento
          </Button>
        ) : canReport && alert && (alert.status === "ACTIVE" || alert.status === "DISPUTED") ? (
          <Button variant="secondary" small onClick={() => setWithdrawing(true)}>
            Quitar alerta
          </Button>
        ) : undefined
      }
    >
      {alert ? (
        <p>
          <Badge tone={ALERT_TONES[alert.status]}>{DEFAULT_ALERT_STATUS_LABELS[alert.status]}</Badge> Reportado el {formatDate(alert.reportedOn)} por {formatCents(alert.amountDueCents)} ({alert.daysOverdue} días de atraso). Vence el {formatDate(alert.expiresOn)}.
          {alert.disputeReason ? <span className="small muted"> El cliente lo disputa: «{alert.disputeReason}».</span> : null}
        </p>
      ) : (
        <p className="muted small">
          Si este préstamo se castiga o pasa de 90 días de atraso, puedes reportarlo. Los demás negocios de CrediSmart lo verán <strong>antes de prestarle</strong> a esta persona (sin saber quién reportó). La alerta se quita sola cuando paga y la persona puede disputarla.
          {!eligible && reason ? ` Hoy: ${reason}.` : ""}
        </p>
      )}
      {confirming ? (
        <Modal title="Reportar incumplimiento a la red" onClose={() => setConfirming(false)}>
          <p>Los demás negocios verán que este DNI tiene una alerta de incumplimiento, la fecha y nada más. A la persona se le avisa (si tiene cuenta) y puede disputarla; la revisa la plataforma.</p>
          <p className="small muted">Reporta solo deudas reales: un reporte falso puede tener consecuencias legales para tu negocio.</p>
          {report.isError ? <ErrorNotice error={report.error} /> : null}
          <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>
            <Button variant="ghost" onClick={() => setConfirming(false)}>
              Cancelar
            </Button>
            <Button variant="danger" loading={report.isPending} onClick={() => report.mutate()}>
              Sí, reportar
            </Button>
          </div>
        </Modal>
      ) : null}
      {withdrawing && alert ? (
        <Modal title="Quitar la alerta" onClose={() => setWithdrawing(false)}>
          <Field label="¿Por qué la quitas?" hint="Por ejemplo: «llegamos a un arreglo de pago».">
            {(props) => <textarea {...props} rows={2} maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} />}
          </Field>
          {withdraw.isError ? <ErrorNotice error={withdraw.error} /> : null}
          <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>
            <Button variant="ghost" onClick={() => setWithdrawing(false)}>
              Cancelar
            </Button>
            <Button loading={withdraw.isPending} disabled={note.trim().length < 5} onClick={() => withdraw.mutate(alert.id)}>
              Quitar alerta
            </Button>
          </div>
        </Modal>
      ) : null}
    </Card>
  );
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Quien pide crédito: su identidad y sus alertas
// ---------------------------------------------------------------------------------------------------------------------------------

export function MyIdentityCard() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const key = ["my-identity"];
  const identity = useQuery({ queryKey: key, queryFn: () => api<{ identity: MyIdentityView }>("/marketplace/identity"), select: (data) => data.identity });
  const [nationalId, setNationalId] = useState("");
  const [documentFile, setDocumentFile] = useState<File | null>(null);
  const [selfieFile, setSelfieFile] = useState<File | null>(null);
  const [consent, setConsent] = useState(false);
  const [disputing, setDisputing] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const submit = useMutation({
    mutationFn: async () => {
      if (!documentFile || !selfieFile) throw new Error("Falta una de las fotos");
      const [documentPhoto, selfie] = await Promise.all([prepareFile(documentFile), prepareFile(selfieFile)]);
      return api("/marketplace/identity", { method: "POST", body: { nationalId, documentPhotoBase64: documentPhoto.dataBase64, selfiePhotoBase64: selfie.dataBase64, consent }, timeoutMs: 60_000 });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: key });
      toast("Enviamos tu identidad. La revisamos pronto.");
    },
  });
  const dispute = useMutation({
    mutationFn: (alertId: string) => api(`/marketplace/alerts/${alertId}/dispute`, { method: "POST", body: { reason } }),
    onSuccess: () => {
      setDisputing(null);
      void queryClient.invalidateQueries({ queryKey: key });
      toast("Enviamos tu disputa. Una persona de CrediSmart la revisará.");
    },
  });
  if (identity.isPending) return <Loading />;
  if (identity.isError) return <ErrorNotice error={identity.error} />;
  const data = identity.data;
  const needsForm = data.status === null || data.status === "REJECTED";
  return (
    <Card title="Mi identidad" action={data.status ? <Badge tone={data.status === "VERIFIED" ? "ok" : data.status === "PENDING" ? "warn" : "danger"}>{IDENTITY_STATUS_LABELS[data.status]}</Badge> : undefined}>
      {data.status ? (
        <p className="small">
          DNI {data.nationalIdMasked}, enviado el {formatDate(data.submittedOn)}.{data.reviewNote ? ` Nota de la revisión: «${data.reviewNote}».` : ""}
        </p>
      ) : (
        <p className="muted small">
          Para publicar una solicitud necesitamos saber que eres tú: tu DNI, una foto del DNI y una selfie sosteniéndolo. Un DNI es una sola cuenta en CrediSmart, y si alguien registra un crédito con tu DNI, te avisamos.
        </p>
      )}
      {needsForm ? (
        <form
          className="form-grid"
          onSubmit={(event) => {
            event.preventDefault();
            submit.mutate();
          }}
        >
          <Field label="DNI" hint="13 dígitos, por ejemplo 0401-1990-12345">
            {(props) => <input {...props} inputMode="numeric" maxLength={15} value={nationalId} onChange={(event) => setNationalId(event.target.value)} required />}
          </Field>
          <Field label="Foto del DNI (frente)">
            {(props) => <input {...props} type="file" accept="image/jpeg,image/png" capture="environment" onChange={(event) => setDocumentFile(event.target.files?.[0] ?? null)} required />}
          </Field>
          <Field label="Selfie sosteniendo tu DNI">
            {(props) => <input {...props} type="file" accept="image/jpeg,image/png" capture="user" onChange={(event) => setSelfieFile(event.target.files?.[0] ?? null)} required />}
          </Field>
          <label className="check" style={{ gridColumn: "1 / -1" }}>
            <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} /> Acepto que CrediSmart revise mis fotos para verificar mi identidad y que mi DNI se use en la alerta de incumplimiento de la red si dejo de pagar un crédito.
          </label>
          {submit.isError ? <ErrorNotice error={submit.error} /> : null}
          <div style={{ gridColumn: "1 / -1" }}>
            <Button type="submit" loading={submit.isPending} disabled={!consent || !documentFile || !selfieFile || nationalId.replace(/\D/g, "").length !== 13}>
              Enviar mi identidad
            </Button>
          </div>
        </form>
      ) : null}
      {data.alerts.length > 0 ? (
        <div className="stack" style={{ marginTop: 12 }}>
          <h3 style={{ margin: 0 }}>Alertas sobre tu DNI</h3>
          {data.blocked ? <p className="notice danger small">Tienes una alerta activa: no puedes publicar solicitudes hasta que te pongas al día con ese negocio o ganes la disputa.</p> : null}
          {data.alerts.map((alert) => (
            <div key={alert.id} className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
              <span>
                <Badge tone={ALERT_TONES[alert.status]}>{DEFAULT_ALERT_STATUS_LABELS[alert.status]}</Badge> {alert.organizationName}: {formatCents(alert.amountDueCents)}, reportada el {formatDate(alert.reportedOn)}.
                {alert.reviewNote ? <span className="small muted"> Revisión: «{alert.reviewNote}».</span> : null}
              </span>
              {alert.status === "ACTIVE" ? (
                <Button variant="secondary" small onClick={() => setDisputing(alert.id)}>
                  No corresponde
                </Button>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
      {disputing ? (
        <Modal title="Disputar la alerta" onClose={() => setDisputing(null)}>
          <Field label="¿Por qué no corresponde?" hint="Una persona de CrediSmart lo revisa. Si tienes recibos, menciónalos.">
            {(props) => <textarea {...props} rows={3} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} />}
          </Field>
          {dispute.isError ? <ErrorNotice error={dispute.error} /> : null}
          <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>
            <Button variant="ghost" onClick={() => setDisputing(null)}>
              Cancelar
            </Button>
            <Button loading={dispute.isPending} disabled={reason.trim().length < 10} onClick={() => dispute.mutate(disputing)}>
              Enviar disputa
            </Button>
          </div>
        </Modal>
      ) : null}
    </Card>
  );
}

/** Calificar con estrellas al negocio que aprobó el crédito (una sola vez). */
export function RateLender({ requestId, lenderName }: { requestId: string; lenderName: string }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const key = ["rating", requestId];
  const current = useQuery({ queryKey: key, queryFn: () => api<{ stars: number | null }>(`/marketplace/requests/${requestId}/rating`), select: (data) => data.stars });
  const rate = useMutation({
    mutationFn: (stars: number) => api(`/marketplace/requests/${requestId}/rating`, { method: "POST", body: { stars } }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: key });
      toast("Gracias: tu calificación ayuda a otras personas a elegir.");
    },
  });
  if (current.isPending || current.isError) return null;
  if (current.data !== null) {
    return <p className="small muted">Calificaste a {lenderName} con {"★".repeat(current.data)}{"☆".repeat(5 - current.data)}.</p>;
  }
  return (
    <div className="stack" style={{ gap: 4 }}>
      <span className="small">¿Cómo te atendió {lenderName}?</span>
      <div className="row" role="group" aria-label="Calificación de 1 a 5 estrellas" style={{ gap: 4 }}>
        {[1, 2, 3, 4, 5].map((stars) => (
          <Button key={stars} variant="ghost" small aria-label={`${stars} estrella${stars === 1 ? "" : "s"}`} loading={rate.isPending && rate.variables === stars} onClick={() => rate.mutate(stars)}>
            {"★".repeat(stars)}
          </Button>
        ))}
      </div>
      {rate.isError ? <ErrorNotice error={rate.error} /> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------------------
// La plataforma: identidades por revisar y alertas en disputa
// ---------------------------------------------------------------------------------------------------------------------------------

function IdentityPhoto({ userId, which, label }: { userId: string; which: "document" | "selfie"; label: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let revoked = false;
    let objectUrl: string | null = null;
    void fetch(`/api/v1/platform/identities/${userId}/photo/${which}`)
      .then((response) => (response.ok ? response.blob() : null))
      .then((blob) => {
        if (blob && !revoked) {
          objectUrl = URL.createObjectURL(blob);
          setUrl(objectUrl);
        }
      });
    return () => {
      revoked = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [userId, which]);
  return url ? <img src={url} alt={label} style={{ maxWidth: 220, maxHeight: 220, borderRadius: 8, objectFit: "cover" }} /> : <span className="small muted">Cargando {label.toLowerCase()}…</span>;
}

export function PlatformTrustSection() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const identities = useQuery({ queryKey: ["platform-identities"], queryFn: () => api<{ identities: PendingIdentityView[] }>("/platform/identities"), select: (data) => data.identities });
  const disputes = useQuery({ queryKey: ["platform-disputes"], queryFn: () => api<{ alerts: DisputedAlertView[] }>("/platform/alerts/disputed"), select: (data) => data.alerts });
  const [notes, setNotes] = useState<Record<string, string>>({});
  const reviewIdentity = useMutation({
    mutationFn: (input: { userId: string; decision: "VERIFIED" | "REJECTED" }) =>
      api(`/platform/identities/${input.userId}/review`, { method: "POST", body: { decision: input.decision, note: notes[input.userId]?.trim() || undefined } }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["platform-identities"] });
      toast("Identidad revisada. Le avisamos a la persona.");
    },
  });
  const reviewDispute = useMutation({
    mutationFn: (input: { id: string; decision: "KEEP" | "REMOVE" }) => api(`/platform/alerts/${input.id}/review`, { method: "POST", body: { decision: input.decision, note: notes[input.id] ?? "" } }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["platform-disputes"] });
      toast("Disputa decidida. Le avisamos a la persona.");
    },
  });
  const noteField = (id: string, label: string) => (
    <Field label={label}>{(props) => <input {...props} maxLength={300} value={notes[id] ?? ""} onChange={(event) => setNotes((current) => ({ ...current, [id]: event.target.value }))} />}</Field>
  );
  return (
    <>
      <Card title="Identidades por revisar">
        <p className="muted small">Compara la foto del DNI con la selfie: misma persona, DNI legible y el número que escribió. Si algo no cuadra, recházala con una nota que diga qué corregir.</p>
        {reviewIdentity.isError ? <ErrorNotice error={reviewIdentity.error} /> : null}
        {identities.isPending ? (
          <Loading />
        ) : identities.isError ? (
          <ErrorNotice error={identities.error} />
        ) : identities.data.length === 0 ? (
          <EmptyState title="No hay identidades por revisar" />
        ) : (
          identities.data.map((identity) => (
            <div key={identity.userId} className="stack" style={{ borderTop: "1px solid var(--line, #e4e7ec)", paddingTop: 12 }}>
              <strong>
                {identity.fullName} · DNI {identity.nationalIdMasked} · {identity.phone ?? "sin teléfono"}
              </strong>
              <span className="small muted">
                Enviada el {formatDate(identity.submittedOn)}.{identity.openAlerts > 0 ? ` Ese DNI tiene ${identity.openAlerts} alerta(s) abierta(s).` : ""}
              </span>
              <div className="row" style={{ gap: 12, flexWrap: "wrap" }}>
                <IdentityPhoto userId={identity.userId} which="document" label="Foto del DNI" />
                <IdentityPhoto userId={identity.userId} which="selfie" label="Selfie con el DNI" />
              </div>
              {noteField(identity.userId, "Nota (obligatoria si la rechazas)")}
              <div className="row" style={{ gap: 8 }}>
                <Button small loading={reviewIdentity.isPending && reviewIdentity.variables?.userId === identity.userId} onClick={() => reviewIdentity.mutate({ userId: identity.userId, decision: "VERIFIED" })}>
                  Verificar
                </Button>
                <Button small variant="danger" disabled={(notes[identity.userId] ?? "").trim().length < 5} onClick={() => reviewIdentity.mutate({ userId: identity.userId, decision: "REJECTED" })}>
                  Rechazar
                </Button>
              </div>
            </div>
          ))
        )}
      </Card>
      <Card title="Alertas en disputa">
        <p className="muted small">La persona dice que la alerta no corresponde. Revisa lo que explica y decide: se mantiene o se quita. Le avisamos con tu nota.</p>
        {reviewDispute.isError ? <ErrorNotice error={reviewDispute.error} /> : null}
        {disputes.isPending ? (
          <Loading />
        ) : disputes.isError ? (
          <ErrorNotice error={disputes.error} />
        ) : disputes.data.length === 0 ? (
          <EmptyState title="No hay disputas pendientes" />
        ) : (
          disputes.data.map((alert) => (
            <div key={alert.id} className="stack" style={{ borderTop: "1px solid var(--line, #e4e7ec)", paddingTop: 12 }}>
              <strong>
                {alert.borrowerName} · reportada por {alert.organizationName} · {formatCents(alert.amountDueCents)}
              </strong>
              <span className="small">«{alert.disputeReason}»</span>
              {noteField(alert.id, "Motivo de tu decisión")}
              <div className="row" style={{ gap: 8 }}>
                <Button small variant="secondary" disabled={(notes[alert.id] ?? "").trim().length < 5} onClick={() => reviewDispute.mutate({ id: alert.id, decision: "KEEP" })}>
                  Mantener
                </Button>
                <Button small variant="danger" disabled={(notes[alert.id] ?? "").trim().length < 5} onClick={() => reviewDispute.mutate({ id: alert.id, decision: "REMOVE" })}>
                  Quitar alerta
                </Button>
              </div>
            </div>
          ))
        )}
      </Card>
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Ranking público
// ---------------------------------------------------------------------------------------------------------------------------------

const KIND_LABELS: Record<RankingEntryView["kind"], string> = { LENDER: "Prestamista", COMMERCE: "Casa comercial", EMPLOYER: "Empresa" };

export function RankingList({ entries, compact }: { entries: RankingEntryView[]; compact?: boolean }) {
  if (entries.length === 0) {
    return <EmptyState title="Todavía no hay negocios en el ranking">Un negocio aparece cuando tiene al menos 5 créditos pagados completos dentro de CrediSmart.</EmptyState>;
  }
  return (
    <ol className="stack" style={{ listStyle: "none", margin: 0, padding: 0, gap: 12 }}>
      {entries.map((entry) => (
        <li key={entry.organizationId} className="card" style={{ padding: 16 }}>
          <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
            <strong style={{ fontSize: "1.1rem" }}>
              {entry.position}. {entry.name}
            </strong>
            <TrustScoreBadge score={entry.score} />
          </div>
          <p className="small muted" style={{ margin: "4px 0" }}>
            {KIND_LABELS[entry.kind]}
            {entry.department ? ` · ${entry.department}` : ""} · {entry.completedLoans} créditos pagados · {entry.clientsRange}
            {entry.averageOfferAprBp !== null ? ` · costo real promedio ${(entry.averageOfferAprBp / 100).toFixed(1)} % al año` : ""}
            {entry.averageRating !== null ? ` · ${entry.averageRating} ★ (${entry.ratingsCount})` : ""}
          </p>
          {entry.badges.length > 0 ? (
            <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
              {entry.badges.map((badge) => (
                <Badge key={badge} tone="ok">
                  {badge}
                </Badge>
              ))}
            </div>
          ) : null}
          {!compact ? (
            <details style={{ marginTop: 8 }}>
              <summary className="small">¿De dónde sale su índice?</summary>
              <ul className="small">
                <li>Historial: {entry.parts.history} de 30</li>
                <li>Costo justo: {entry.parts.fairCost} de 25</li>
                <li>Rapidez: {entry.parts.speed} de 20</li>
                <li>Cumplimiento: {entry.parts.fulfillment} de 15</li>
                <li>Opinión de clientes: {entry.parts.rating} de 10</li>
              </ul>
            </details>
          ) : null}
        </li>
      ))}
    </ol>
  );
}
