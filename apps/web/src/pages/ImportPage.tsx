import type { ImportPortfolioView, LateFeeConfigRequest } from "@app/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type ChangeEvent } from "react";
import { Link } from "react-router-dom";
import { Badge, Button, Card, ErrorNotice, Field, PageHead, Stat, useToast } from "../components/ui";
import { ApiError, api } from "../lib/api";
import { formatCents, formatDate } from "../lib/format";
import { parsePercentToBp } from "../lib/money-input";
import { downloadText, parsePortfolioFile, templateCsv, type ParsedPortfolio } from "../lib/portfolio-file";
import { decimalText, integerText } from "../lib/input-filters";

type LateFeeChoice = "NONE" | "PERCENT_OF_OVERDUE";

/** Pasa el cuaderno al sistema: se sube un archivo, se revisa fila por fila y solo entonces se importa (todo o nada). */
export function ImportPage() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [fileName, setFileName] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ParsedPortfolio | null>(null);
  const [lateFeeChoice, setLateFeeChoice] = useState<LateFeeChoice>("NONE");
  const [latePercent, setLatePercent] = useState("5");
  const [graceDays, setGraceDays] = useState("3");
  const [preview, setPreview] = useState<ImportPortfolioView | null>(null);
  const [done, setDone] = useState<ImportPortfolioView | null>(null);

  function lateFee(): LateFeeConfigRequest | null {
    if (lateFeeChoice === "NONE") return { type: "NONE" };
    const rateBp = parsePercentToBp(latePercent);
    return rateBp === null ? null : { type: "PERCENT_OF_OVERDUE", rateBp };
  }

  const run = useMutation({
    mutationFn: async (dryRun: boolean) => {
      const fee = lateFee();
      if (!parsed || !fee) throw new Error("Revisa el porcentaje de mora");
      return api<ImportPortfolioView>("/import/portfolio", {
        method: "POST",
        timeoutMs: 120_000,
        body: { rows: parsed.rows, lateFee: fee, graceDays: lateFeeChoice === "NONE" ? 0 : Number(graceDays) || 0, dryRun },
      });
    },
    onSuccess: (result, dryRun) => {
      if (dryRun) {
        setPreview(result);
      } else {
        setDone(result);
        void queryClient.invalidateQueries();
        toast(`Se importaron ${result.totals.loans} préstamos.`);
      }
    },
    onError: (error) => {
      // Con errores de datos el servidor devuelve el detalle por fila: se muestra para corregir el archivo.
      if (error instanceof ApiError && error.code === "IMPORT_ERRORS") {
        setPreview(error.details as ImportPortfolioView);
      }
    },
  });

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    setPreview(null);
    setDone(null);
    run.reset();
    if (!file) return;
    setFileName(file.name);
    setParsed(parsePortfolioFile(await file.text()));
  }

  const failedRows = preview?.rows.filter((row) => !row.ok) ?? [];

  if (done) {
    return (
      <div className="stack">
        <PageHead title="Cartera importada" />
        <div className="notice ok">
          Listo: se importaron <strong>{done.totals.loans}</strong> préstamos y <strong>{done.totals.newBorrowers}</strong> clientes nuevos. El capital que sigue prestado ({formatCents(done.totals.outstandingPrincipalCents)}) ya aparece en tu tablero.
        </div>
        <Card title="Qué sigue">
          <ol style={{ margin: 0, paddingLeft: 18 }}>
            <li>
              Declara con cuánto <strong>efectivo y banco</strong> empiezas: en <Link to="/contabilidad">Contabilidad</Link> usa "Aporte o retiro de capital". Los pagos viejos no inventan efectivo.
            </li>
            <li>
              Revisa los préstamos en <Link to="/prestamos">Préstamos</Link> y a los atrasados en <Link to="/cobranza">Cobranza</Link>.
            </li>
            <li>A los clientes importados les falta aceptar el aviso de privacidad: complétalo al verlos.</li>
          </ol>
        </Card>
      </div>
    );
  }

  return (
    <div className="stack">
      <PageHead title="Importar cartera existente" subtitle="Pasa los préstamos de tu cuaderno al sistema sin escribirlos uno por uno." />

      <Card title="1. Prepara el archivo">
        <div className="stack">
          <p>
            Usa una hoja de Excel con <strong>una fila por préstamo</strong> y guárdala como CSV. Cada fila lleva las condiciones <strong>originales</strong> del préstamo y los pagos que ya hizo el cliente (<code>fecha:monto</code>, separados por <code>|</code>). El sistema reconstruye el plan de cuotas y aplica los pagos como si se hubieran hecho hoy.
          </p>
          <div>
            <Button variant="secondary" onClick={() => downloadText("plantilla-cartera.csv", templateCsv())}>
              Descargar plantilla de ejemplo
            </Button>
          </div>
        </div>
      </Card>

      <Card title="2. Mora de estos préstamos">
        <div className="form-grid">
          <Field label="Política de mora">
            {(props) => (
              <select {...props} value={lateFeeChoice} onChange={(event) => { setLateFeeChoice(event.target.value as LateFeeChoice); setPreview(null); }}>
                <option value="NONE">Sin mora</option>
                <option value="PERCENT_OF_OVERDUE">% del monto vencido (una sola vez)</option>
              </select>
            )}
          </Field>
          {lateFeeChoice !== "NONE" ? (
            <>
              <Field label="Porcentaje">
                {(props) => <input {...props} value={latePercent} inputMode="decimal" onChange={(event) => { setLatePercent(decimalText(event.target.value)); setPreview(null); }} />}
              </Field>
              <Field label="Días de gracia">
                {(props) => <input {...props} value={graceDays} inputMode="numeric" onChange={(event) => { setGraceDays(integerText(event.target.value, 2)); setPreview(null); }} />}
              </Field>
            </>
          ) : null}
        </div>
        {lateFeeChoice !== "NONE" ? (
          <div className="notice warn" style={{ marginTop: 12 }}>
            Cuidado: la mora se calcula desde las fechas de vencimiento <strong>ya pasadas</strong>. Si un préstamo viejo está atrasado, tendrá mora acumulada desde el primer día. Si no quieres eso, deja "Sin mora".
          </div>
        ) : null}
      </Card>

      <Card title="3. Sube el archivo y revisa">
        <div className="stack">
          <Field label="Archivo CSV" hint="Se lee en tu computadora; solo se envía lo que apruebes en el paso siguiente.">
            {(props) => <input {...props} type="file" accept=".csv,.txt,text/csv" onChange={(event) => void onFile(event)} />}
          </Field>

          {parsed && parsed.problems.length > 0 ? (
            <div className="notice danger" role="alert">
              <strong>{parsed.problems.length} problema{parsed.problems.length === 1 ? "" : "s"} al leer {fileName}:</strong>
              <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
                {parsed.problems.slice(0, 15).map((problem) => (
                  <li key={`${problem.line}-${problem.message}`}>Línea {problem.line}: {problem.message}</li>
                ))}
              </ul>
              {parsed.rows.length > 0 ? <p style={{ marginTop: 6 }}>Las demás filas ({parsed.rows.length}) se pueden revisar, pero corrige estas antes de importar.</p> : null}
            </div>
          ) : null}

          {parsed && parsed.rows.length > 0 ? (
            <div className="row">
              <Button loading={run.isPending && run.variables === true} onClick={() => run.mutate(true)}>
                Revisar {parsed.rows.length} préstamo{parsed.rows.length === 1 ? "" : "s"}
              </Button>
              <span className="muted small">Revisar no guarda nada.</span>
            </div>
          ) : null}
          {run.isError && !(run.error instanceof ApiError && run.error.code === "IMPORT_ERRORS") ? <ErrorNotice error={run.error} /> : null}
        </div>
      </Card>

      {preview ? (
        <>
          {failedRows.length > 0 ? (
            <div className="notice danger" role="alert">
              {failedRows.length} fila{failedRows.length === 1 ? "" : "s"} con errores. <strong>No se importó nada</strong>: corrige el archivo y vuelve a subirlo.
            </div>
          ) : (
            <div className="grid cols-4">
              <Stat label="Préstamos a importar" value={preview.totals.loans} />
              <Stat label="Clientes nuevos" value={preview.totals.newBorrowers} />
              <Stat label="Capital que sigue prestado" value={formatCents(preview.totals.outstandingPrincipalCents)} />
              <Stat label="Falta por cobrar (con interés)" value={formatCents(preview.totals.outstandingCents)} hint={`Ya cobrado: ${formatCents(preview.totals.paidCents)}`} />
            </div>
          )}

          <Card title="Resultado de la revisión">
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Línea</th>
                    <th>Cliente</th>
                    <th className="num">Prestado</th>
                    <th className="num">Pagado</th>
                    <th className="num">Falta</th>
                    <th>Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.map((row) => (
                    <tr key={row.line} className={row.ok ? undefined : "is-overdue"}>
                      <td>{row.line}</td>
                      <td>
                        {row.fullName}
                        {row.borrowerExists ? <div className="muted small">Cliente ya registrado</div> : null}
                      </td>
                      <td className="num">{formatCents(row.principalCents)}</td>
                      <td className="num">{formatCents(row.paidCents)}</td>
                      <td className="num">{formatCents(row.outstandingCents)}</td>
                      <td>
                        {row.ok ? (
                          row.status === "PAID_OFF" ? (
                            <Badge tone="neutral">Pagado</Badge>
                          ) : row.daysOverdue > 0 ? (
                            <Badge tone={row.daysOverdue > 30 ? "danger" : "warn"}>Atraso {row.daysOverdue} días</Badge>
                          ) : (
                            <Badge tone="ok">Al día · próxima {formatDate(row.nextDueDate)}</Badge>
                          )
                        ) : (
                          <ul style={{ margin: 0, paddingLeft: 16, color: "var(--danger)" }}>
                            {row.errors.map((message) => (
                              <li key={message}>{message}</li>
                            ))}
                          </ul>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          {failedRows.length === 0 && (parsed?.problems.length ?? 0) === 0 ? (
            <div className="row">
              <Button variant="accent" loading={run.isPending && run.variables === false} onClick={() => run.mutate(false)}>
                Importar {preview.totals.loans} préstamo{preview.totals.loans === 1 ? "" : "s"}
              </Button>
              <span className="muted small">Se guarda todo junto. Queda registrado en la bitácora.</span>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
