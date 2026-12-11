import type { AccountingReportView } from "@app/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Badge, Button, Card, EmptyState, ErrorNotice, Field, Loading, Modal, MoneyInput, PageHead, Stat, useToast } from "../components/ui";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { formatCents, formatDate } from "../lib/format";
import { parseLempiras } from "../lib/money-input";
import { PortfolioHealth } from "../components/portfolio-health";
import { downloadText, toCsv } from "../lib/portfolio-file";

type Tab = "summary" | "portfolio" | "journal" | "trial";

function CapitalModal({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [type, setType] = useState<"CONTRIBUTION" | "WITHDRAWAL">("CONTRIBUTION");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<"CASH" | "TRANSFER">("CASH");
  const [date, setDate] = useState(new Date().toLocaleDateString("en-CA"));
  const [note, setNote] = useState("");
  const cents = parseLempiras(amount);

  const save = useMutation({
    mutationFn: () => api("/capital", { method: "POST", body: { type, amountCents: cents, method, date, note: note || undefined } }),
    onSuccess: () => {
      void queryClient.invalidateQueries();
      toast(type === "CONTRIBUTION" ? "Aporte registrado." : "Retiro registrado.");
      onClose();
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    save.mutate();
  }

  return (
    <Modal title="Aporte o retiro de capital" onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        {save.isError ? <ErrorNotice error={save.error} /> : null}
        <p className="muted">
          Un <strong>aporte</strong> es dinero que pones al negocio (también sirve para declarar con cuánto efectivo empiezas). Un <strong>retiro</strong> es dinero que sacas para ti.
        </p>
        <div className="form-grid">
          <Field label="¿Qué vas a registrar?">
            {(props) => (
              <select {...props} value={type} onChange={(event) => setType(event.target.value as typeof type)}>
                <option value="CONTRIBUTION">Aporte (entra dinero)</option>
                <option value="WITHDRAWAL">Retiro (sale dinero)</option>
              </select>
            )}
          </Field>
          <Field label="Monto" error={amount !== "" && cents === null ? "Escribe un monto válido" : null}>
            {(props) => <MoneyInput {...props} value={amount} onChange={setAmount} />}
          </Field>
          <Field label="¿En caja o en el banco?">
            {(props) => (
              <select {...props} value={method} onChange={(event) => setMethod(event.target.value as typeof method)}>
                <option value="CASH">Efectivo (caja)</option>
                <option value="TRANSFER">Banco</option>
              </select>
            )}
          </Field>
          <Field label="Fecha">
            {(props) => <input {...props} type="date" value={date} max={new Date().toLocaleDateString("en-CA")} onChange={(event) => setDate(event.target.value)} />}
          </Field>
          <Field label="Nota (opcional)" wide>
            {(props) => <input {...props} value={note} maxLength={200} onChange={(event) => setNote(event.target.value)} />}
          </Field>
        </div>
        <div className="modal-actions">
          <Button variant="secondary" type="button" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" variant="accent" loading={save.isPending} disabled={!cents || cents <= 0}>
            Registrar
          </Button>
        </div>
      </form>
    </Modal>
  );
}

const TYPE_LABELS: Record<string, string> = { ASSET: "Activo", LIABILITY: "Pasivo", EQUITY: "Patrimonio", INCOME: "Ingreso", EXPENSE: "Gasto" };

function Summary({ report }: { report: AccountingReportView }) {
  const { incomeStatement: income, balanceSheet: sheet } = report;
  const line = (label: string, cents: number, bold = false) => (
    <tr>
      <td style={bold ? { fontWeight: 700 } : undefined}>{label}</td>
      <td className="num" style={bold ? { fontWeight: 700 } : undefined}>
        {formatCents(cents)}
      </td>
    </tr>
  );
  return (
    <div className="grid cols-2">
      <Card title="Estado de resultados">
        <div className="table-wrap compact">
          <table>
            <tbody>
              {line("Intereses cobrados", income.interestCents)}
              {line("Mora cobrada", income.lateFeeCents)}
              {income.installmentSalesCents > 0 ? line("Ventas a plazos (precio de lo entregado)", income.installmentSalesCents) : null}
              {line("Pérdida por incobrables", -income.badDebtCents)}
              {line("Gastos operativos", -income.operatingCents)}
              {line("Utilidad del periodo", income.netIncomeCents, true)}
            </tbody>
          </table>
        </div>
        <p className="muted small" style={{ marginTop: 8 }}>
          Solo cuenta lo que realmente cobraste en el periodo (el interés de cuotas aún no pagadas no es ingreso todavía).
        </p>
      </Card>
      <Card title={`Balance general al ${formatDate(report.to)}`}>
        <div className="table-wrap compact">
          <table>
            <tbody>
              {line("Caja", sheet.cashCents)}
              {line("Bancos", sheet.bankCents)}
              {line("Cartera de préstamos (capital)", sheet.portfolioCents)}
              {line("Total de lo que tienes", sheet.totalAssetsCents, true)}
              {line("Capital puesto por el dueño", sheet.capitalCents)}
              {line("Retiros del dueño", -sheet.withdrawalsCents)}
              {line("Utilidad acumulada", sheet.retainedEarningsCents)}
              {line("Total del patrimonio", sheet.totalEquityCents, true)}
            </tbody>
          </table>
        </div>
        <p className="muted small" style={{ marginTop: 8 }}>
          Lo que tienes siempre es igual a lo que es tuyo: {sheet.totalAssetsCents === sheet.totalEquityCents ? "✓ cuadra." : "⚠ no cuadra: avisa al administrador."}
        </p>
      </Card>
    </div>
  );
}

/** Contabilidad de partida doble en lenguaje claro: lo que tienes, lo que ganaste y cada movimiento. */
export function AccountingPage() {
  const { can } = useAuth();
  const [tab, setTab] = useState<Tab>("summary");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [capital, setCapital] = useState(false);

  const report = useQuery({
    queryKey: ["accounting", from, to],
    queryFn: () => {
      const params = new URLSearchParams();
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      return api<AccountingReportView>(`/accounting/report${params.size ? `?${params}` : ""}`);
    },
  });

  const tabs: Array<[Tab, string]> = [["summary", "Resumen"], ["portfolio", "Salud de la cartera"], ["journal", "Libro diario"], ["trial", "Balance de comprobación"]];

  return (
    <div className="stack">
      <PageHead title="Contabilidad" subtitle="Cada movimiento de dinero queda en partida doble: nada se edita, todo se corrige con un reverso.">
        {can("capital:manage") ? <Button variant="accent" onClick={() => setCapital(true)}>Aporte o retiro de capital</Button> : null}
      </PageHead>

      <div className="row">
        <Field label="Desde">{(props) => <input {...props} type="date" value={from} onChange={(event) => setFrom(event.target.value)} />}</Field>
        <Field label="Hasta">{(props) => <input {...props} type="date" value={to} onChange={(event) => setTo(event.target.value)} />}</Field>
        {from || to ? (
          <Button variant="ghost" small onClick={() => { setFrom(""); setTo(""); }}>
            Quitar fechas
          </Button>
        ) : null}
      </div>

      {report.isPending ? (
        <Loading />
      ) : report.isError ? (
        <ErrorNotice error={report.error} />
      ) : (
        <>
          <div className={`notice ${report.data.balanced ? "ok" : "danger"}`} role={report.data.balanced ? "status" : "alert"}>
            {report.data.balanced ? "La contabilidad cuadra: los débitos son iguales a los créditos en todo el libro." : "¡Atención! Los débitos no son iguales a los créditos. Avisa al administrador del sistema."}
          </div>
          <div className="grid cols-4">
            <Stat label="Efectivo en caja" value={formatCents(report.data.balanceSheet.cashCents)} />
            <Stat label="En bancos" value={formatCents(report.data.balanceSheet.bankCents)} />
            <Stat label="Prestado (capital)" value={formatCents(report.data.balanceSheet.portfolioCents)} />
            <Stat label="Utilidad del periodo" value={formatCents(report.data.incomeStatement.netIncomeCents)} tone={report.data.incomeStatement.netIncomeCents >= 0 ? "ok" : "danger"} />
          </div>

          <div className="row tabs" role="tablist" aria-label="Reportes">
            {tabs.map(([id, label]) => (
              <button key={id} role="tab" aria-selected={tab === id} className={`btn small ${tab === id ? "" : "secondary"}`} onClick={() => setTab(id)}>
                {label}
              </button>
            ))}
          </div>

          {tab === "summary" ? <Summary report={report.data} /> : null}

          {tab === "portfolio" ? <PortfolioHealth /> : null}

          {tab === "journal" ? (
            <Card
              title="Libro diario"
              action={
                <Button
                  variant="secondary"
                  small
                  disabled={report.data.journal.length === 0}
                  onClick={() =>
                    downloadText(
                      "libro-diario.csv",
                      toCsv(["fecha", "descripcion", "cuenta", "debito", "credito"], report.data.journal.flatMap((entry) => entry.lines.map((item) => [entry.date, entry.description, item.accountName, (item.debitCents / 100).toFixed(2), (item.creditCents / 100).toFixed(2)]))),
                    )
                  }
                >
                  Descargar CSV
                </Button>
              }
            >
              {report.data.journal.length === 0 ? (
                <EmptyState title="Sin movimientos en este periodo" />
              ) : (
                <div className="stack">
                  {report.data.journal.map((entry, index) => (
                    <div key={`${entry.date}-${index}`}>
                      <div className="row spread">
                        <strong>{entry.description}</strong>
                        <span className="muted small">{formatDate(entry.date)}</span>
                      </div>
                      <div className="table-wrap" style={{ marginTop: 4 }}>
                        <table>
                          <tbody>
                            {entry.lines.map((item, lineIndex) => (
                              <tr key={lineIndex}>
                                <td style={{ paddingLeft: item.creditCents > 0 ? 32 : 12 }}>{item.accountName}</td>
                                <td className="num">{item.debitCents > 0 ? formatCents(item.debitCents) : ""}</td>
                                <td className="num">{item.creditCents > 0 ? formatCents(item.creditCents) : ""}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ))}
                  <p className="muted small">Se muestran los últimos 200 asientos; el CSV trae los mismos.</p>
                </div>
              )}
            </Card>
          ) : null}

          {tab === "trial" ? (
            <Card
              title="Balance de comprobación"
              action={
                <Button
                  variant="secondary"
                  small
                  onClick={() =>
                    downloadText("balance-de-comprobacion.csv", toCsv(["cuenta", "tipo", "debito", "credito"], report.data.trialBalance.map((row) => [row.accountName, TYPE_LABELS[row.type] ?? row.type, (row.debitCents / 100).toFixed(2), (row.creditCents / 100).toFixed(2)])))
                  }
                >
                  Descargar CSV
                </Button>
              }
            >
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Cuenta</th>
                      <th>Tipo</th>
                      <th className="num">Débitos</th>
                      <th className="num">Créditos</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.data.trialBalance.map((row) => (
                      <tr key={row.accountCode}>
                        <td>{row.accountName}</td>
                        <td>
                          <Badge>{TYPE_LABELS[row.type] ?? row.type}</Badge>
                        </td>
                        <td className="num">{formatCents(row.debitCents)}</td>
                        <td className="num">{formatCents(row.creditCents)}</td>
                      </tr>
                    ))}
                    <tr>
                      <td colSpan={2}>
                        <strong>Totales</strong>
                      </td>
                      <td className="num">
                        <strong>{formatCents(report.data.trialBalance.reduce((sum, row) => sum + row.debitCents, 0))}</strong>
                      </td>
                      <td className="num">
                        <strong>{formatCents(report.data.trialBalance.reduce((sum, row) => sum + row.creditCents, 0))}</strong>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </Card>
          ) : null}
        </>
      )}
      {capital ? <CapitalModal onClose={() => setCapital(false)} /> : null}
    </div>
  );
}
