import type { RiskAssessmentView, RiskFactorView } from "@app/contracts";
import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import { Badge, Card, ErrorNotice, Loading, type Tone } from "./ui";

const LEVEL_TONES: Record<RiskAssessmentView["level"], Tone> = {
  NO_HISTORY: "neutral",
  LOW: "ok",
  MEDIUM: "warn",
  HIGH: "danger",
};

const EFFECT_MARKS: Record<RiskFactorView["effect"], { mark: string; label: string; color: string }> = {
  GOOD: { mark: "✓", label: "A favor", color: "var(--ok, #067647)" },
  NEUTRAL: { mark: "•", label: "Dato", color: "inherit" },
  BAD: { mark: "!", label: "En contra", color: "var(--danger, #b42318)" },
};

/** Etiqueta corta con el nivel (para listas). */
export function RiskBadge({ risk }: { risk: RiskAssessmentView }) {
  return <Badge tone={LEVEL_TONES[risk.level]}>{risk.levelLabel}</Badge>;
}

/** Los motivos, uno por línea, con una marca que no depende solo del color. */
export function RiskFactors({ factors }: { factors: RiskFactorView[] }) {
  return (
    <ul className="stack" style={{ listStyle: "none", margin: 0, padding: 0, gap: 6 }}>
      {factors.map((factor) => {
        const effect = EFFECT_MARKS[factor.effect];
        return (
          <li key={factor.code}>
            <span aria-label={effect.label} style={{ color: effect.color, fontWeight: 700, marginRight: 8 }}>
              {effect.mark}
            </span>
            <strong>{factor.label}.</strong> <span className="muted">{factor.detail}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** Las reglas exactas, para que nadie tenga que adivinar cómo se llegó al resultado. */
export function RiskRules({ rules }: { rules: RiskAssessmentView["rules"] }) {
  return (
    <details>
      <summary className="small">¿Cómo se calcula?</summary>
      <div className="small stack" style={{ marginTop: 8 }}>
        <p>
          Solo cuenta <strong>cómo ha pagado esta persona en tu negocio</strong>. No usa edad, sexo, lugar ni nada personal. Y es una guía: <strong>no aprueba ni rechaza nada, decides tú</strong>.
        </p>
        <ul>
          <li>
            <strong>Riesgo alto</strong> si tiene un préstamo castigado, lleva más de {rules.highOverdueDays} días de atraso hoy, o el {rules.highLatePercent}% o más de sus cuotas vencidas se pagaron tarde o siguen sin pagar.
          </li>
          <li>
            <strong>Riesgo medio</strong> si lleva {rules.mediumOverdueDays} a {rules.highOverdueDays} días de atraso hoy, el {rules.mediumLatePercent}% o más de sus cuotas se pagaron tarde, alguna cuota llegó a más de {rules.highOverdueDays} días de atraso, o tiene {rules.manyActiveLoans} préstamos activos a la vez.
          </li>
          <li>
            <strong>Riesgo bajo</strong> si tiene al menos {rules.minHistoryInstallments} cuotas vencidas y nada de lo anterior.
          </li>
          <li>
            <strong>Sin historial suficiente</strong> si tiene menos de {rules.minHistoryInstallments} cuotas vencidas: todavía no hay cómo saber cómo paga.
          </li>
          <li>Pagar hasta {rules.onTimeGraceDays} días después del vencimiento cuenta como a tiempo.</li>
        </ul>
      </div>
    </details>
  );
}

/** Tarjeta de la ficha del cliente: nivel, motivos con cifras y reglas. */
export function RiskCard({ borrowerId }: { borrowerId: string }) {
  const risk = useQuery({
    queryKey: ["risk", borrowerId],
    queryFn: () => api<{ risk: RiskAssessmentView }>(`/borrowers/${borrowerId}/risk`),
    select: (data) => data.risk,
  });

  return (
    <Card title="Guía de riesgo" action={risk.data ? <RiskBadge risk={risk.data} /> : undefined}>
      {risk.isPending ? (
        <Loading />
      ) : risk.isError ? (
        <ErrorNotice error={risk.error} />
      ) : (
        <div className="stack">
          <RiskFactors factors={risk.data.factors} />
          <p className="muted small">Es solo una guía, basada en cómo ha pagado esta persona. No aprueba ni rechaza nada: decides tú.</p>
          <RiskRules rules={risk.data.rules} />
        </div>
      )}
    </Card>
  );
}
