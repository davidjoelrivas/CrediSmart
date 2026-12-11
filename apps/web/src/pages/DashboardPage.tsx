import type { AccrualResult } from "@app/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { CapitalBar } from "../components/portfolio-health";
import { Badge, Button, Card, EmptyState, ErrorNotice, Loading, PageHead, Stat, useToast } from "../components/ui";
import { greeting } from "../components/welcome";
import { api, messageOf } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useVocabulary } from "../lib/vocabulary";
import { PAYMENT_METHOD_LABELS, formatBp, formatCents, formatDate, formatDays, labelOf } from "../lib/format";
import { useDashboard } from "../lib/queries";

export function DashboardPage() {
  const dashboard = useDashboard();
  const { can, user } = useAuth();
  const words = useVocabulary();
  const firstName = user?.fullName.trim().split(/\s+/)[0] ?? "";
  const queryClient = useQueryClient();
  const toast = useToast();

  const accrue = useMutation({
    mutationFn: () => api<AccrualResult>("/late-fees/accrue", { method: "POST", body: {} }),
    onSuccess: (result) => {
      void queryClient.invalidateQueries();
      toast(
        result.installmentsUpdated === 0
          ? "La mora ya estaba al día."
          : `Mora actualizada en ${result.loansUpdated} préstamo${result.loansUpdated === 1 ? "" : "s"}.`,
      );
    },
    onError: (error) => toast(messageOf(error), "danger"),
  });

  if (dashboard.isPending) {
    return <Loading />;
  }
  if (dashboard.isError) {
    return <ErrorNotice error={dashboard.error} />;
  }
  const data = dashboard.data;

  return (
    <div className="stack">
      {data.alerts.length > 0 ? (
        <div className="stack" aria-label="Alertas">
          {data.alerts.map((alert) => (
            <div key={alert.code} role="alert" className="notice warn">
              <strong>{alert.title}.</strong> {alert.detail} <Link to="/configuracion">Cambiar mis límites</Link>
            </div>
          ))}
        </div>
      ) : null}
      <PageHead title="Tablero" subtitle={`${greeting()}${firstName ? `, ${firstName}` : ""}. Resumen de tu negocio al ${formatDate(data.asOf)}`}>
        {can("late-fees:run") ? (
          <Button variant="secondary" loading={accrue.isPending} onClick={() => accrue.mutate()}>
            Recalcular mora
          </Button>
        ) : null}
        {can("borrowers:write") ? (
          <Link className="btn secondary" to="/clientes">
            {words.newBorrower}
          </Link>
        ) : null}
        {can("loans:approve") ? (
          <Link className="btn accent" to="/prestamos/nuevo">
            {words.newLoan}
          </Link>
        ) : null}
      </PageHead>

      <div className="grid cols-4">
        <Stat hero label="Capital total" value={formatCents(data.capital.totalCents)} hint="Caja y bancos más lo prestado" />
        <Stat label="Intereses ganados" value={formatCents(data.income.interestCents)} hint={`Mora cobrada ${formatCents(data.income.lateFeeCents)}`} tone="ok" />
        <Stat label="Cobrado este mes" value={formatCents(data.income.collectedThisMonthCents)} hint="Pagos recibidos desde el día 1" />
        <Stat
          label="Vencido por cobrar"
          value={formatCents(data.risk.overdueAmountCents)}
          hint={`${data.risk.overdueLoans} préstamo${data.risk.overdueLoans === 1 ? "" : "s"} en mora`}
          tone={data.risk.overdueAmountCents > 0 ? "danger" : undefined}
        />
      </div>

      <Card title="De un vistazo" action={can("accounting:read") ? <Link to="/contabilidad">Ver el detalle en Contabilidad</Link> : undefined}>
        <CapitalBar cash={data.capital.cashCents} portfolio={data.capital.portfolioCents} />
        <div className="glance">
          <div>
            <span className="muted small">Préstamos activos</span>
            <strong>{data.loans.active}</strong>
          </div>
          <div>
            <span className="muted small">Capital en riesgo a más de 7 días</span>
            <strong>{formatBp(data.risk.par7Bp)}</strong>
          </div>
          <div>
            <span className="muted small">Mayor deudor</span>
            <strong>
              {data.exposure.largestBorrowerName
                ? `${data.exposure.largestBorrowerName} · ${formatCents(data.exposure.largestBorrowerCents)} (${formatBp(data.exposure.concentrationBp)})`
                : "—"}
            </strong>
          </div>
          <div>
            <span className="muted small">Liquidez</span>
            <strong>{data.exposure.liquidityDays === null ? "Sin desembolsos recientes" : `Tu caja cubre ${data.exposure.liquidityDays} días de desembolsos`}</strong>
          </div>
        </div>
      </Card>

      <div className="grid cols-2">
        <Card title="Más atrasados" action={<Link to="/cobranza">Ver cobranza</Link>}>
          {data.topOverdue.length === 0 ? (
            <EmptyState title="Nadie está atrasado">Todos los préstamos están al día.</EmptyState>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Cliente</th>
                    <th className="num">Atraso</th>
                    <th className="num">Debe</th>
                  </tr>
                </thead>
                <tbody>
                  {data.topOverdue.slice(0, 5).map((row) => (
                    <tr key={row.loanId}>
                      <td>
                        <Link to={`/prestamos/${row.loanId}`}>{row.borrowerName}</Link>
                        <div className="muted small">{row.loanCode}</div>
                      </td>
                      <td className="num">
                        <Badge tone={row.daysOverdue > 30 ? "danger" : "warn"}>{formatDays(row.daysOverdue)}</Badge>
                      </td>
                      <td className="num">{formatCents(row.overdueCents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card title="Próximos 7 días">
          {data.upcoming.length === 0 ? (
            <EmptyState title="Sin cuotas por vencer">No hay cuotas que venzan esta semana.</EmptyState>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Cliente</th>
                    <th>Vence</th>
                    <th className="num">Monto</th>
                  </tr>
                </thead>
                <tbody>
                  {data.upcoming.slice(0, 5).map((row) => (
                    <tr key={`${row.loanId}-${row.installmentNumber}`}>
                      <td>
                        <Link to={`/prestamos/${row.loanId}`}>{row.borrowerName}</Link>
                        <div className="muted small">
                          {row.loanCode} · cuota {row.installmentNumber}
                        </div>
                      </td>
                      <td>{formatDate(row.dueDate)}</td>
                      <td className="num">{formatCents(row.amountCents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <Card title="Últimos pagos">
        {data.recentPayments.length === 0 ? (
          <EmptyState title="Todavía no hay pagos" />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Cliente</th>
                  <th>Préstamo</th>
                  <th>Forma</th>
                  <th className="num">Monto</th>
                </tr>
              </thead>
              <tbody>
                {data.recentPayments.slice(0, 5).map((payment) => (
                  <tr key={payment.paymentId}>
                    <td>{formatDate(payment.receivedOn)}</td>
                    <td>{payment.borrowerName}</td>
                    <td>{payment.loanCode}</td>
                    <td>{labelOf(PAYMENT_METHOD_LABELS, payment.method)}</td>
                    <td className="num">
                      {payment.isReversal ? <Badge tone="danger">Reverso</Badge> : null} {formatCents(payment.amountCents)}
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
