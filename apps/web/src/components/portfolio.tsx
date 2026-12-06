import type { CollectorResultsView, TeamMemberView } from "@app/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../lib/api";
import { formatCents } from "../lib/format";
import { useUsers } from "../lib/queries";
import { Badge, Button, Card, EmptyState, ErrorNotice, Field, Loading, Modal, useToast } from "./ui";

/** Los cobradores del equipo (solo quien administra el equipo los puede listar). */
export function useCollectors(enabled: boolean) {
  const team = useUsers(enabled);
  const collectors = (team.data ?? []).filter((person) => person.role === "COLLECTOR");
  return {
    /** Los que pueden recibir clientes. */
    active: collectors.filter((person) => person.status === "ACTIVE"),
    /** El nombre de quien tiene un cliente, aunque ya no esté activo. */
    nameOf: (collectorId: string | null): string => (collectorId ? (collectors.find((person) => person.id === collectorId)?.fullName ?? "Cobrador") : "Sin cobrador"),
  };
}

/** «Sin cobrador» o uno de los cobradores activos. El valor vacío significa sin cobrador. */
function CollectorSelect({ label, value, collectors, exclude, onChange }: { label: string; value: string; collectors: TeamMemberView[]; exclude?: string; onChange: (value: string) => void }) {
  return (
    <Field label={label}>
      {(props) => (
        <select {...props} value={value} onChange={(event) => onChange(event.target.value)}>
          <option value="">Sin cobrador</option>
          {collectors
            .filter((person) => person.id !== exclude)
            .map((person) => (
              <option key={person.id} value={person.id}>
                {person.fullName}
              </option>
            ))}
        </select>
      )}
    </Field>
  );
}

function refreshPortfolio(queryClient: ReturnType<typeof useQueryClient>) {
  void queryClient.invalidateQueries({ queryKey: ["borrowers"] });
  void queryClient.invalidateQueries({ queryKey: ["borrower"] });
  void queryClient.invalidateQueries({ queryKey: ["collector-results"] });
}

/** El dueño asigna uno o varios clientes a un cobrador (o los deja sin cobrador). */
export function AssignModal({ borrowerIds, subject, current, onClose, onDone }: { borrowerIds: string[]; subject: string; current?: string | null; onClose: () => void; onDone?: () => void }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const { active } = useCollectors(true);
  const [collectorId, setCollectorId] = useState(current ?? "");
  const assign = useMutation({
    mutationFn: () => api<{ assigned: number }>("/borrowers/assign", { method: "POST", body: { borrowerIds, collectorId: collectorId || null } }),
    onSuccess: (result) => {
      refreshPortfolio(queryClient);
      toast(collectorId ? `${result.assigned} cliente${result.assigned === 1 ? "" : "s"} en la cartera de ${active.find((person) => person.id === collectorId)?.fullName ?? "ese cobrador"}.` : "Sin cobrador: solo tú los ves.");
      onDone?.();
      onClose();
    },
  });
  return (
    <Modal title="Asignar a un cobrador" onClose={onClose}>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
          assign.mutate();
        }}
      >
        {assign.isError ? <ErrorNotice error={assign.error} /> : null}
        <p style={{ margin: 0 }}>
          {subject}. El cobrador verá estos clientes, sus préstamos y sus cobros; los demás cobradores no.
        </p>
        <CollectorSelect label="Cobrador" value={collectorId} collectors={active} onChange={setCollectorId} />
        {active.length === 0 ? <div className="notice info">Todavía no tienes cobradores. Créalos en Equipo → Nuevo usuario (rol Cobrador).</div> : null}
        <div className="modal-actions">
          <Button variant="secondary" type="button" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" loading={assign.isPending}>
            Guardar
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** Toda la cartera de un cobrador pasa a otro: para cuando alguien se va o cambia de zona. */
export function ReassignModal({ from, clients, onClose }: { from: { id: string; fullName: string }; clients: number; onClose: () => void }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const { active } = useCollectors(true);
  const [toId, setToId] = useState("");
  const reassign = useMutation({
    mutationFn: () => api<{ moved: number }>(`/collectors/${from.id}/reassign`, { method: "POST", body: { toCollectorId: toId || null } }),
    onSuccess: (result) => {
      refreshPortfolio(queryClient);
      toast(`${result.moved} cliente${result.moved === 1 ? "" : "s"} pasaron ${toId ? `a ${active.find((person) => person.id === toId)?.fullName ?? "otro cobrador"}` : "a «sin cobrador»"}.`);
      onClose();
    },
  });
  return (
    <Modal title={`Pasar la cartera de ${from.fullName}`} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
          reassign.mutate();
        }}
      >
        {reassign.isError ? <ErrorNotice error={reassign.error} /> : null}
        <p style={{ margin: 0 }}>
          Sus <strong>{clients}</strong> cliente{clients === 1 ? "" : "s"} pasarán a la persona que elijas, con sus préstamos y su historial. Queda anotado en la bitácora.
        </p>
        <CollectorSelect label="Nuevo cobrador" value={toId} collectors={active} exclude={from.id} onChange={setToId} />
        <div className="modal-actions">
          <Button variant="secondary" type="button" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" variant="accent" loading={reassign.isPending}>
            Pasar la cartera
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** El mes de hoy como «AAAA-MM». */
export const currentMonth = (): string => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
};

export const useCollectorResults = (month: string, enabled = true) =>
  useQuery({
    queryKey: ["collector-results", month],
    queryFn: () => api<{ results: CollectorResultsView }>(`/collectors/results?month=${month}`),
    select: (data) => data.results,
    enabled,
  });

/** Qué logra la cartera de cada cobrador en un mes. «Sin cobrador» junta lo que nadie tiene asignado, así las filas suman el negocio. */
export function CollectorResultsCard() {
  const [month, setMonth] = useState(currentMonth);
  const results = useCollectorResults(month);
  return (
    <Card title="Resultados por cobrador">
      <div className="row" style={{ alignItems: "end", marginBottom: "0.75rem" }}>
        <Field label="Mes">{(props) => <input {...props} type="month" value={month} max={currentMonth()} onChange={(event) => event.target.value && setMonth(event.target.value)} />}</Field>
      </div>
      {results.isPending ? (
        <Loading />
      ) : results.isError ? (
        <ErrorNotice error={results.error} />
      ) : results.data.rows.length === 0 ? (
        <EmptyState title="Todavía no hay carteras">Asigna clientes a tus cobradores desde Clientes y aquí verás lo que logra cada uno.</EmptyState>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Cobrador</th>
                <th className="num">Clientes</th>
                <th className="num">Préstamos activos</th>
                <th className="num">Por cobrar</th>
                <th className="num">Atrasados</th>
                <th className="num">Monto atrasado</th>
                <th className="num">Cobrado en el mes</th>
              </tr>
            </thead>
            <tbody>
              {results.data.rows.map((row) => (
                <tr key={row.collectorId ?? "sin-cobrador"}>
                  <td>
                    {row.collectorName} {!row.active ? <Badge tone="warn">Inactivo</Badge> : null}
                  </td>
                  <td className="num">{row.borrowers}</td>
                  <td className="num">{row.activeLoans}</td>
                  <td className="num">{formatCents(row.outstandingCents)}</td>
                  <td className="num">{row.overdueLoans}</td>
                  <td className="num">{formatCents(row.overdueCents)}</td>
                  <td className="num">{formatCents(row.collectedCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="muted small" style={{ marginBottom: 0 }}>
        Se mide por la cartera de cada cobrador (los clientes que tiene asignados hoy), no por quién registró cada cobro.
      </p>
    </Card>
  );
}

