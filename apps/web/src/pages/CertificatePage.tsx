import type { PublicCertificateView } from "@app/contracts";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { CertificateFacts } from "../components/certificates";
import { PublicShell } from "../components/PublicShell";
import { Badge, Button, Loading } from "../components/ui";
import { api, ApiError } from "../lib/api";
import { formatDate } from "../lib/format";

const TEXT = {
  VALID: { tone: "ok" as const, label: "Constancia vigente" },
  EXPIRED: { tone: "warn" as const, label: "Constancia vencida" },
  REVOKED: { tone: "neutral" as const, label: "Constancia anulada" },
};

/** Cualquiera con el código comprueba una constancia de pagos y la puede imprimir. No muestra datos personales. */
export function CertificatePage() {
  const { code = "" } = useParams();
  const certificate = useQuery({
    queryKey: ["certificate", code],
    queryFn: () => api<{ certificate: PublicCertificateView }>(`/public/certificates/${encodeURIComponent(code)}`),
    select: (data) => data.certificate,
    retry: false,
  });

  if (certificate.isPending) {
    return (
      <PublicShell>
        <Loading />
      </PublicShell>
    );
  }
  if (certificate.isError) {
    const missing = certificate.error instanceof ApiError && certificate.error.status === 404;
    return (
      <PublicShell>
        <section className="stack" style={{ maxWidth: 640, margin: "2rem auto" }}>
          <h1>No encontramos esa constancia</h1>
          <p className="notice danger" role="alert">
            {missing ? "El código no corresponde a ninguna constancia. Revisa que esté completo, o pídele a quien te la dio que la verifique con su prestamista." : "No se pudo comprobar ahora. Intenta de nuevo en un momento."}
          </p>
          <Link to="/">Ir al inicio</Link>
        </section>
      </PublicShell>
    );
  }
  const data = certificate.data;
  const status = TEXT[data.status];
  return (
    <PublicShell>
      <article className="stack" style={{ maxWidth: 640, margin: "2rem auto" }}>
        <header>
          <p className="muted small" style={{ margin: 0 }}>
            Constancia de pagos
          </p>
          <h1 style={{ margin: "0.25rem 0" }}>{data.borrowerLabel}</h1>
          <Badge tone={status.tone}>{status.label}</Badge>
        </header>
        <p>
          <strong>{data.lenderName}</strong> hace constar cómo le ha pagado esta persona, a la fecha de emisión. Vale hasta el {formatDate(data.expiresOn)}.
        </p>
        <CertificateFacts stats={data.stats} />
        <p className="muted small">
          Emitida el {formatDate(data.issuedOn)}. Son los hechos que ese prestamista conoce de su propio cliente; no es una calificación ni una recomendación, y quien la recibe decide por su cuenta. Está hecha con CrediSmart y no se comparte ninguna base entre prestamistas.
        </p>
        {data.valid ? null : <p className="notice warn">Esta constancia ya no está vigente: no la aceptes como prueba de pagos. Pídele a la persona una nueva.</p>}
        <div className="no-print">
          <Button variant="secondary" onClick={() => window.print()}>
            Imprimir
          </Button>
        </div>
      </article>
    </PublicShell>
  );
}
