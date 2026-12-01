import type { RouteStopView } from "@app/contracts";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Badge, Card, EmptyState, ErrorNotice, Loading, PageHead, Stat, type Tone } from "../components/ui";
import { api } from "../lib/api";
import { formatCents, formatDate, whatsappLink } from "../lib/format";

const REASONS: Record<RouteStopView["reason"], { label: string; tone: Tone }> = {
  PROMISED_TODAY: { label: "Prometió pagar hoy", tone: "info" },
  OVERDUE: { label: "Atrasado", tone: "danger" },
  DUE_TODAY: { label: "Vence hoy", tone: "warn" },
};

/** Enlace para buscar una dirección en el mapa (no necesita coordenadas). */
export function addressLink(address: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
}

/**
 * La ruta del día de quien cobra: a quién ver hoy y en qué orden. Primero quienes prometieron pagar hoy, luego los atrasados
 * y al final los que vencen hoy. Solo informa: cobrar y anotar contactos se hace en cada préstamo.
 */
export function RoutePage() {
  const route = useQuery({
    queryKey: ["route-today"],
    queryFn: () => api<{ stops: RouteStopView[] }>("/route/today"),
    select: (data) => data.stops,
  });

  if (route.isPending) {
    return <Loading />;
  }
  if (route.isError) {
    return <ErrorNotice error={route.error} />;
  }
  const stops = route.data;
  const total = stops.reduce((sum, stop) => sum + stop.dueNowCents, 0);

  return (
    <div className="stack">
      <PageHead title="Mi ruta de hoy" subtitle="A quién ver hoy, en orden. Los que prometieron pagar hoy van primero, luego los más atrasados." />
      <div className="grid stats">
        <Stat label="Paradas" value={stops.length} hint="Préstamos con algo por cobrar hoy" />
        <Stat label="Por cobrar hoy" value={formatCents(total)} hint="Lo vencido y lo que vence hoy" />
        <Stat label="Ya contactados hoy" value={stops.filter((stop) => stop.contactedToday).length} hint="No hace falta insistir dos veces" />
      </div>
      <Card>
        {stops.length === 0 ? (
          <EmptyState title="No hay nada por cobrar hoy">Cuando una cuota venza o se atrase, aparecerá aquí.</EmptyState>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Cliente</th>
                  <th className="num">Debe hoy</th>
                  <th>Por qué</th>
                  <th>Contacto</th>
                </tr>
              </thead>
              <tbody>
                {stops.map((stop, index) => {
                  const reason = REASONS[stop.reason];
                  const whatsapp = whatsappLink(stop.phone, `Hola ${stop.borrowerName.split(" ")[0]}, te escribimos por tu préstamo ${stop.loanCode}. Hoy tienes ${formatCents(stop.dueNowCents)} por pagar.`);
                  return (
                    <tr key={stop.loanId}>
                      <td>{index + 1}</td>
                      <td>
                        <Link to={`/prestamos/${stop.loanId}`}>{stop.borrowerName}</Link>
                        <div className="muted small">
                          {stop.loanCode}
                          {stop.address ? (
                            <>
                              {" · "}
                              <a href={addressLink(stop.address)} target="_blank" rel="noreferrer">
                                {stop.address}
                              </a>
                            </>
                          ) : null}
                        </div>
                      </td>
                      <td className="num">{formatCents(stop.dueNowCents)}</td>
                      <td>
                        <Badge tone={reason.tone}>{reason.label}</Badge>
                        {stop.daysOverdue > 0 ? <div className="muted small">{stop.daysOverdue} {stop.daysOverdue === 1 ? "día" : "días"} de atraso</div> : null}
                        {stop.promisedOn ? (
                          <div className="muted small">
                            Prometió pagar el {formatDate(stop.promisedOn)}
                            {stop.promisedAmountCents ? ` (${formatCents(stop.promisedAmountCents)})` : ""}
                          </div>
                        ) : null}
                      </td>
                      <td>
                        <div className="row" style={{ gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                          {stop.phone ? (
                            <a className="btn secondary small" href={`tel:${stop.phone.replace(/\D/g, "")}`}>
                              Llamar
                            </a>
                          ) : null}
                          {whatsapp ? (
                            <a className="btn secondary small" href={whatsapp} target="_blank" rel="noreferrer">
                              WhatsApp
                            </a>
                          ) : null}
                          {stop.contactedToday ? <Badge tone="ok">Contactado hoy</Badge> : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
