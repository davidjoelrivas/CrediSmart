import type { PublicStatsView, RankingView } from "@app/contracts";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import { DepartmentField } from "../components/form-parts";
import { PublicShell } from "../components/PublicShell";
import { RankingList } from "../components/trust";
import { ErrorNotice, Loading } from "../components/ui";
import { api } from "../lib/api";
import { formatBp } from "../lib/format";

/** El ranking público. Se puede filtrar por departamento; los números son reales y se recalculan en cada consulta. */
export function useRanking(department: string, limit = 20) {
  const params = new URLSearchParams({ limit: String(limit) });
  if (department) params.set("department", department);
  return useQuery({ queryKey: ["public", "ranking", department, limit], queryFn: () => api<{ ranking: RankingView }>(`/public/ranking?${params.toString()}`), select: (data) => data.ranking });
}

export function usePublicStats() {
  return useQuery({ queryKey: ["public", "stats"], queryFn: () => api<{ stats: PublicStatsView }>("/public/stats"), select: (data) => data.stats, staleTime: 60_000 });
}

export function RankingPage() {
  const [department, setDepartment] = useState("");
  const ranking = useRanking(department);
  return (
    <PublicShell>
      <section className="pub-hero">
        <h1>Ranking de confianza</h1>
        <p>
          Los negocios de crédito verificados, ordenados por su <strong>Índice de Confianza</strong>: créditos pagados, costo frente al mercado, rapidez para
          responder, cumplimiento de lo que ofrecen y opinión de sus clientes. Nadie paga por aparecer ni por subir.
        </p>
      </section>
      <div className="form-grid">
        <DepartmentField label="Filtrar por departamento" value={department} onChange={setDepartment} />
      </div>
      {ranking.isPending ? <Loading /> : null}
      {ranking.isError ? <ErrorNotice error={ranking.error} /> : null}
      {ranking.data ? (
        <>
          <p className="small muted">
            Entra quien tiene al menos {ranking.data.minimumCompleted} créditos pagados completos.
            {ranking.data.marketMedianAprBp !== null ? ` Costo real al año típico del mercado hoy: ${formatBp(ranking.data.marketMedianAprBp)}.` : ""} Pesos del índice: historial{" "}
            {ranking.data.weights.history}, costo justo {ranking.data.weights.fairCost}, rapidez {ranking.data.weights.speed}, cumplimiento {ranking.data.weights.fulfillment} y opinión{" "}
            {ranking.data.weights.rating}.
          </p>
          <RankingList entries={ranking.data.entries} />
        </>
      ) : null}
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <Link className="btn accent" to="/credito">
          Pedir un crédito
        </Link>
        <Link className="btn secondary" to="/prestamistas/solicitar">
          Quiero aparecer aquí
        </Link>
      </div>
    </PublicShell>
  );
}
