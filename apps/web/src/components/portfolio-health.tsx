import { Card, ErrorNotice, Loading } from "./ui";
import { formatBp, formatCents } from "../lib/format";
import { useDashboard } from "../lib/queries";

/** Barra de «caja y bancos» frente a «lo prestado». */
export function CapitalBar({ cash, portfolio }: { cash: number; portfolio: number }) {
  const total = Math.max(cash, 0) + Math.max(portfolio, 0);
  const cashShare = total === 0 ? 0 : (Math.max(cash, 0) / total) * 100;
  return (
    <div>
      <div className="bar" role="img" aria-label={`Caja ${cashShare.toFixed(0)} %, cartera ${(100 - cashShare).toFixed(0)} %`}>
        <span style={{ width: `${cashShare}%`, background: "var(--brand-2)" }} />
      </div>
      <div className="legend" style={{ marginTop: 8 }}>
        <span>
          <i className="dot" style={{ background: "var(--brand-2)" }} />
          Caja y bancos {formatCents(cash)}
        </span>
        <span>
          <i className="dot" style={{ background: "var(--line)" }} />
          Prestado {formatCents(portfolio)}
        </span>
      </div>
    </div>
  );
}

function RiskBar({ label, basisPoints }: { label: string; basisPoints: number }) {
  return (
    <div>
      <div className="row spread small">
        <span>{label}</span>
        <strong>{formatBp(basisPoints)}</strong>
      </div>
      <div className={`bar${basisPoints >= 1000 ? " danger" : ""}`}>
        <span style={{ width: `${Math.min(basisPoints / 100, 100)}%` }} />
      </div>
    </div>
  );
}

/**
 * El detalle explicado de dónde está el dinero y qué tan sana está la cartera. Vive en Contabilidad;
 * el tablero solo muestra un resumen rápido con enlace a esta sección.
 */
export function PortfolioHealth() {
  const dashboard = useDashboard();
  if (dashboard.isPending) {
    return <Loading />;
  }
  if (dashboard.isError) {
    return <ErrorNotice error={dashboard.error} />;
  }
  const data = dashboard.data;

  return (
    <div className="grid cols-2">
      <Card title="Dónde está tu dinero">
        <CapitalBar cash={data.capital.cashCents} portfolio={data.capital.portfolioCents} />
        <dl className="kv" style={{ marginTop: 16 }}>
          <dt>Préstamos activos</dt>
          <dd>{data.loans.active}</dd>
          <dt>Pendientes de firma</dt>
          <dd>{data.loans.pendingSignature}</dd>
          <dt>Terminados de pagar</dt>
          <dd>{data.loans.paidOff}</dd>
          <dt>Capital pendiente de cobro</dt>
          <dd>{formatCents(data.risk.outstandingPrincipalCents)}</dd>
        </dl>
      </Card>
      <Card title="Salud de la cartera">
        <div className="stack">
          <RiskBar label="Capital en riesgo a más de 7 días" basisPoints={data.risk.par7Bp} />
          <RiskBar label="Capital en riesgo a más de 30 días" basisPoints={data.risk.par30Bp} />
          <p className="muted small">Es la parte del capital pendiente que está en préstamos atrasados. Por debajo de 5 % se considera sana.</p>
          <dl className="kv">
            <dt>Mayor deudor</dt>
            <dd>
              {data.exposure.largestBorrowerName
                ? `${data.exposure.largestBorrowerName} · ${formatCents(data.exposure.largestBorrowerCents)} (${formatBp(data.exposure.concentrationBp)} de tu capital)`
                : "—"}
            </dd>
            <dt>Liquidez</dt>
            <dd>{data.exposure.liquidityDays === null ? "Sin desembolsos recientes" : `Tu caja cubre ${data.exposure.liquidityDays} días de desembolsos`}</dd>
          </dl>
        </div>
      </Card>
    </div>
  );
}
