import type { ReconciliationKind, ReconciliationLineView, ReconciliationTargetView, ReconciliationView } from "@app/contracts";
import { useMutation } from "@tanstack/react-query";
import { useRef, useState, type ChangeEvent } from "react";
import { Link } from "react-router-dom";
import { Badge, Button, Card, EmptyState, ErrorNotice, PageHead, Stat, useToast, type Tone } from "../components/ui";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { formatCents, formatDate } from "../lib/format";

const KINDS: Record<ReconciliationKind, { label: string; tone: Tone }> = {
  REGISTERED: { label: "Ya registrado", tone: "ok" },
  REPORTED: { label: "Aviso por aprobar", tone: "info" },
  UNEXPLAINED: { label: "Sin explicar", tone: "danger" },
  AMBIGUOUS: { label: "Dudoso", tone: "warn" },
};

const MAX_FILE_BYTES = 400_000;

/** Muchos bancos exportan en Windows-1252 y no en UTF-8: si el texto sale con caracteres rotos, se vuelve a leer así. */
export function decodeBankCsv(bytes: Uint8Array): string {
  const text = new TextDecoder("utf-8").decode(bytes);
  return text.includes("�") ? new TextDecoder("windows-1252").decode(bytes) : text;
}

function Target({ target }: { target: ReconciliationTargetView }) {
  return (
    <span>
      <Link to={`/prestamos/${target.loanId}`}>{target.loanCode}</Link> · {target.borrowerName}
      <span className="muted small"> · {formatDate(target.date)}</span>
    </span>
  );
}

/**
 * Compara el estado de cuenta del banco (CSV) con los pagos y avisos del sistema. No registra nada por sí sola:
 * lo que parece una coincidencia se muestra con sus motivos y una persona la aprueba con el flujo de siempre.
 */
export function ReconciliationPage() {
  const { can } = useAuth();
  const toast = useToast();
  const fileInput = useRef<HTMLInputElement>(null);
  const [csv, setCsv] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [readError, setReadError] = useState<string | null>(null);

  const analyze = useMutation({
    mutationFn: (text: string) => api<{ reconciliation: ReconciliationView }>("/reconciliation", { method: "POST", body: { csv: text } }),
  });
  const approve = useMutation({
    mutationFn: (reportId: string) => api(`/payment-reports/${reportId}/decision`, { method: "POST", body: { decision: "APPROVE" } }),
    onSuccess: () => {
      toast("Pago aprobado y registrado con su recibo.");
      if (csv) {
        analyze.mutate(csv);
      }
    },
  });

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) {
      return;
    }
    setReadError(null);
    if (file.size > MAX_FILE_BYTES) {
      setReadError("El archivo es demasiado grande. Descarga del banco un periodo más corto (por ejemplo, un mes).");
      return;
    }
    try {
      const text = decodeBankCsv(new Uint8Array(await file.arrayBuffer()));
      setCsv(text);
      setFileName(file.name);
      analyze.mutate(text);
    } catch {
      setReadError("No se pudo leer ese archivo. Vuelve a descargarlo del banco en formato CSV.");
    }
  }

  const result = analyze.data?.reconciliation;
  const canApprove = can("payments:register");

  return (
    <div className="stack">
      <PageHead title="Conciliación bancaria" subtitle="Compara tu estado de cuenta con los pagos del sistema para ver qué dinero ya está explicado y cuál no." />

      <Card title="1. Sube el estado de cuenta del banco">
        <div className="stack">
          <p className="muted small">
            Descarga de tu banco el estado de cuenta en <strong>CSV</strong> (de un mes, por ejemplo). Se lee solo en este momento: <strong>no se guarda</strong> y no cambia nada. Solo se miran las entradas de dinero.
          </p>
          <div className="row" style={{ gap: 12, alignItems: "center", flexWrap: "wrap" }}>
            <Button variant="accent" loading={analyze.isPending} onClick={() => fileInput.current?.click()}>
              {csv ? "Subir otro archivo" : "Elegir archivo CSV"}
            </Button>
            <input ref={fileInput} type="file" accept=".csv,.txt,text/csv,text/plain" aria-label="Estado de cuenta del banco (CSV)" onChange={onFile} style={{ display: "none" }} />
            {fileName ? <span className="muted small">{fileName}</span> : null}
          </div>
          {readError ? (
            <div role="alert" className="notice error">
              {readError}
            </div>
          ) : null}
          {analyze.isError ? <ErrorNotice error={analyze.error} /> : null}
          {approve.isError ? <ErrorNotice error={approve.error} /> : null}
        </div>
      </Card>

      {result ? (
        <>
          <div className="grid stats">
            <Stat label="Entradas en el banco" value={result.summary.creditLines} hint={`${formatCents(result.summary.creditCents)} · ${formatDate(result.periodFrom!)} al ${formatDate(result.periodTo!)}`} />
            <Stat label="Ya registradas" value={result.summary.registered} tone="ok" hint="Tienen su pago en el sistema" />
            <Stat label="Avisos por aprobar" value={result.summary.reported} hint="El cliente avisó; falta tu visto bueno" />
            <Stat label="Sin explicar" value={result.summary.unexplained} tone={result.summary.unexplained > 0 ? "danger" : undefined} hint={result.summary.unexplained > 0 ? formatCents(result.summary.unexplainedCents) : "Todo tiene explicación"} />
          </div>

          <Card title="Entradas de dinero del banco">
            {result.lines.length === 0 ? (
              <EmptyState title="No hay entradas de dinero">El archivo solo tiene salidas (retiros, comisiones…).</EmptyState>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Fecha</th>
                      <th>Descripción del banco</th>
                      <th className="num">Monto</th>
                      <th>Resultado</th>
                      <th>Detalle</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.lines.map((line: ReconciliationLineView) => {
                      const kind = KINDS[line.kind];
                      return (
                        <tr key={line.row}>
                          <td>{formatDate(line.date)}</td>
                          <td>{line.description || "—"}</td>
                          <td className="num">{formatCents(line.amountCents)}</td>
                          <td>
                            <Badge tone={kind.tone}>{kind.label}</Badge>
                          </td>
                          <td>
                            {line.target ? (
                              <div className="stack" style={{ gap: 4 }}>
                                <Target target={line.target} />
                                <span className="muted small">{line.reasons.join(" · ")}</span>
                                {line.kind === "REPORTED" && canApprove ? (
                                  <div>
                                    <Button small variant="accent" loading={approve.isPending && approve.variables === line.target.id} onClick={() => approve.mutate(line.target!.id)}>
                                      Aprobar pago
                                    </Button>
                                  </div>
                                ) : null}
                              </div>
                            ) : line.kind === "AMBIGUOUS" ? (
                              <div className="stack" style={{ gap: 4 }}>
                                <span className="muted small">Podría ser de varios. Decide tú cuál es:</span>
                                {line.candidates.map((candidate) => (
                                  <span key={candidate.id} className="small">
                                    <Target target={candidate} /> <span className="muted">({candidate.source === "REGISTERED" ? "ya registrado" : "aviso por aprobar"})</span>
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <span className="muted small">Ningún pago ni aviso coincide. Pregunta de quién es: quizá el cliente aún no avisó.</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          {result.missingInBank.length > 0 ? (
            <Card title="Pagos registrados que no aparecen en el banco">
              <p className="muted small">Son pagos por transferencia o depósito de este periodo. Si el dinero no llegó, revisa si se registró por error.</p>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Fecha</th>
                      <th>Préstamo</th>
                      <th className="num">Monto</th>
                      <th>Referencia</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.missingInBank.map((payment) => (
                      <tr key={payment.id}>
                        <td>{formatDate(payment.date)}</td>
                        <td>
                          <Target target={payment} />
                        </td>
                        <td className="num">{formatCents(payment.amountCents)}</td>
                        <td>{payment.reference ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          ) : null}

          {result.skipped.length > 0 ? (
            <p className="muted small">
              Se dejaron de lado {result.skipped.length} {result.skipped.length === 1 ? "fila" : "filas"} que no se pudieron leer (por ejemplo, la fila {result.skipped[0]!.row}: {result.skipped[0]!.reason}).
              {result.summary.debitsIgnored > 0 ? ` Además hay ${result.summary.debitsIgnored} salidas de dinero que no se revisan.` : ""}
            </p>
          ) : result.summary.debitsIgnored > 0 ? (
            <p className="muted small">Hay {result.summary.debitsIgnored} salidas de dinero (retiros, comisiones…) que no se revisan aquí.</p>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
