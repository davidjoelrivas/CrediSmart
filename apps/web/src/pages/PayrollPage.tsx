import type { PayrollApplyResultView, PayrollPreviewView, PayrollRunView } from "@app/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import { today } from "../components/TermsForm";
import { Badge, Button, Card, EmptyState, ErrorNotice, Field, Loading, Modal, PageHead, Stat, useToast } from "../components/ui";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { formatCents, formatDate } from "../lib/format";
import { useVocabulary } from "../lib/vocabulary";

const PAYROLL_KEY = ["payroll"] as const;
const isIsoDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);

/** Fechas de pago comunes en Honduras: el 15 y el último día del mes (quincena), a partir de hoy. */
export function suggestedPayDates(from: string): Array<{ label: string; date: string }> {
  const [year, month] = from.split("-").map(Number) as [number, number];
  const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
  const next = month === 12 ? { y: year + 1, m: 1 } : { y: year, m: month + 1 };
  const candidates = [
    iso(year, month, 15),
    iso(year, month, lastDay(year, month)),
    iso(next.y, next.m, 15),
  ].filter((date) => date > from);
  return [{ label: "Hoy", date: from }, ...candidates.slice(0, 2).map((date) => ({ label: formatDate(date), date }))];
}

const installmentsText = (numbers: number[]) => (numbers.length === 1 ? `Cuota ${numbers[0]}` : `Cuotas ${numbers.join(", ")}`);

function ApplyModal({ preview, onClose }: { preview: PayrollPreviewView; onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const words = useVocabulary();
  const apply = useMutation({
    mutationFn: () => api<{ result: PayrollApplyResultView }>("/payroll/apply", { method: "POST", body: { payDate: preview.payDate } }),
    onSuccess: ({ result }) => {
      void queryClient.invalidateQueries();
      toast(
        result.applied === 0
          ? "Esa planilla ya estaba aplicada: no se cobró nada dos veces."
          : `Planilla aplicada: ${result.applied} ${result.applied === 1 ? "pago" : "pagos"} por ${formatCents(result.appliedCents)}, cada uno con su recibo.`,
      );
      onClose();
    },
  });

  return (
    <Modal title={`Aplicar la planilla del ${formatDate(preview.payDate)}`} onClose={onClose}>
      <div className="stack">
        {apply.isError ? <ErrorNotice error={apply.error} /> : null}
        <p>
          Se registrará <strong>un pago por cada {words.borrower.toLowerCase()}</strong> ({preview.pendingCount} en total) por{" "}
          <strong>{formatCents(preview.pendingCents)}</strong>, con fecha {formatDate(preview.payDate)}, en Bancos y con su recibo.
        </p>
        <p className="muted small">
          Se aplica todo o nada. Si la aplicas otra vez, no se cobra dos veces: solo se aplica lo que falte. Un pago de planilla se corrige
          con un reverso, como cualquier otro pago.
        </p>
        <div className="modal-actions">
          <Button variant="secondary" type="button" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="accent" loading={apply.isPending} onClick={() => apply.mutate()}>
            Aplicar planilla
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function PreviewTable({ preview }: { preview: PayrollPreviewView }) {
  const words = useVocabulary();
  if (preview.rows.length === 0) {
    return (
      <EmptyState title="Nada que descontar en esa fecha">
        Ninguna cuota de tus {words.borrowers.toLowerCase()} vence hasta el {formatDate(preview.payDate)} sin pagar.
      </EmptyState>
    );
  }
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Código</th>
            <th>{words.borrower}</th>
            <th>{words.loan}</th>
            <th className="num">Capital</th>
            <th className="num">Interés</th>
            <th className="num">Mora</th>
            <th className="num">Deducción</th>
            <th>Estado</th>
          </tr>
        </thead>
        <tbody>
          {preview.rows.map((row) => (
            <tr key={row.loanId}>
              <td>{row.employeeCode ?? <span className="muted">Sin código</span>}</td>
              <td>
                <Link to={`/clientes/${row.borrowerId}`}>{row.borrowerName}</Link>
              </td>
              <td>
                <Link to={`/prestamos/${row.loanId}`}>{row.loanCode}</Link>
                <div className="muted small">{installmentsText(row.installments)}</div>
              </td>
              <td className="num">{formatCents(row.principalCents)}</td>
              <td className="num">{formatCents(row.interestCents)}</td>
              <td className="num">{formatCents(row.lateFeeCents)}</td>
              <td className="num">
                <strong>{formatCents(row.amountCents)}</strong>
              </td>
              <td>
                {row.applied ? (
                  <Badge tone="ok">Aplicada{row.receiptFolio ? ` · ${row.receiptFolio}` : ""}</Badge>
                ) : (
                  <Badge tone="warn">Por aplicar</Badge>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Planilla de deducciones (empresas que prestan a sus colaboradores): en cada fecha de pago, lo que se descuenta a cada uno, el archivo
 * para Recursos Humanos y el botón para aplicarla en lote, con un recibo por colaborador.
 */
export function PayrollPage() {
  const { can } = useAuth();
  const words = useVocabulary();
  const [payDate, setPayDate] = useState(today());
  const [confirming, setConfirming] = useState(false);
  const valid = isIsoDate(payDate);
  const preview = useQuery({
    queryKey: [...PAYROLL_KEY, payDate],
    queryFn: () => api<{ payroll: PayrollPreviewView }>(`/payroll?payDate=${payDate}`),
    select: (data) => data.payroll,
    enabled: valid,
  });
  const runs = useQuery({
    queryKey: [...PAYROLL_KEY, "runs"],
    queryFn: () => api<{ runs: PayrollRunView[] }>("/payroll/runs"),
    select: (data) => data.runs,
  });
  const canApply = can("payroll:apply");
  const future = valid && payDate > today();

  return (
    <div className="stack">
      <PageHead
        title="Planilla"
        subtitle={`Lo que se descuenta a tus ${words.borrowers.toLowerCase()} en cada fecha de pago: todo lo vencido hasta ese día, nunca cuotas futuras.`}
      >
        {valid ? (
          <a className="btn secondary" href={`/api/v1/payroll/deductions.csv?payDate=${payDate}`} download>
            Descargar CSV para Recursos Humanos
          </a>
        ) : null}
        {canApply && preview.data?.canApply ? (
          <Button variant="accent" onClick={() => setConfirming(true)}>
            Aplicar planilla
          </Button>
        ) : null}
      </PageHead>

      <Card title="Fecha de pago">
        <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap", gap: 12 }}>
          <Field label="Día de pago de la planilla">
            {(props) => <input {...props} type="date" value={payDate} onChange={(event) => setPayDate(event.target.value)} />}
          </Field>
          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            {suggestedPayDates(today()).map((option) => (
              <Button key={option.date} variant="secondary" small onClick={() => setPayDate(option.date)} aria-pressed={payDate === option.date}>
                {option.label}
              </Button>
            ))}
          </div>
        </div>
        {future ? (
          <p className="muted small" style={{ marginTop: 12 }}>
            Es una fecha futura: puedes revisar la planilla y enviar el CSV a Recursos Humanos, y aplicarla el día de pago.
          </p>
        ) : null}
      </Card>

      {!valid ? null : preview.isPending ? (
        <Loading />
      ) : preview.isError ? (
        <ErrorNotice error={preview.error} />
      ) : (
        <>
          <div className="grid cols-3">
            <Stat label="Por aplicar" value={formatCents(preview.data.pendingCents)} hint={`${preview.data.pendingCount} ${preview.data.pendingCount === 1 ? "deducción" : "deducciones"}`} hero />
            <Stat label="Ya aplicado en esta fecha" value={formatCents(preview.data.appliedCents)} hint={`${preview.data.appliedCount} con su recibo`} tone={preview.data.appliedCount > 0 ? "ok" : undefined} />
            <Stat label="Total de la planilla" value={formatCents(preview.data.pendingCents + preview.data.appliedCents)} hint={formatDate(preview.data.payDate)} />
          </div>
          <Card title={`Planilla del ${formatDate(preview.data.payDate)}`}>
            <PreviewTable preview={preview.data} />
          </Card>
          {confirming ? <ApplyModal preview={preview.data} onClose={() => setConfirming(false)} /> : null}
        </>
      )}

      <Card title="Planillas aplicadas">
        {runs.isPending ? (
          <Loading />
        ) : runs.isError ? (
          <ErrorNotice error={runs.error} />
        ) : runs.data.length === 0 ? (
          <EmptyState title="Todavía no has aplicado una planilla">Cuando la apliques, aquí queda cada fecha con cuántos pagos y por cuánto.</EmptyState>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Fecha de pago</th>
                  <th className="num">Pagos</th>
                  <th className="num">Total</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {runs.data.map((run) => (
                  <tr key={run.payDate}>
                    <td>{formatDate(run.payDate)}</td>
                    <td className="num">{run.count}</td>
                    <td className="num">{formatCents(run.totalCents)}</td>
                    <td>
                      <div className="row" style={{ justifyContent: "flex-end" }}>
                        <Button variant="secondary" small onClick={() => setPayDate(run.payDate)}>
                          Ver
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
