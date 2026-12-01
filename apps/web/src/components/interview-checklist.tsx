import type { InterviewChecklistView, InterviewItemKey } from "@app/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import { formatDate } from "../lib/format";
import { Badge, ErrorNotice, Loading } from "./ui";

/** Puntos de la entrevista por confirmar antes de decidir. Se guarda al marcar; solo ayuda, no bloquea la decisión. */
export function InterviewChecklistPanel({ submissionId, canEdit }: { submissionId: string; canEdit: boolean }) {
  const queryClient = useQueryClient();
  const queryKey = ["checklist", submissionId];
  const mutationKey = ["checklist-save", submissionId];
  const checklist = useQuery({
    queryKey,
    queryFn: () => api<{ checklist: InterviewChecklistView }>(`/prescreening/${submissionId}/checklist`),
    select: (data) => data.checklist,
  });
  const save = useMutation({
    mutationKey,
    mutationFn: (checked: InterviewItemKey[]) => api(`/prescreening/${submissionId}/checklist`, { method: "PUT", body: { checked } }),
    // Con varios cambios seguidos, solo al terminar el último se vuelve a leer lo guardado (así una respuesta vieja no pisa a una nueva).
    // Si el guardado falló, esa lectura devuelve la casilla a como quedó en el servidor.
    onSettled: () => {
      if (queryClient.isMutating({ mutationKey }) <= 1) {
        void queryClient.invalidateQueries({ queryKey });
      }
    },
  });

  if (checklist.isPending) {
    return <Loading />;
  }
  if (checklist.isError) {
    return <ErrorNotice error={checklist.error} />;
  }
  const { items, checkedCount, totalCount, updatedOn } = checklist.data;

  function toggle(key: InterviewItemKey) {
    // Se parte de lo que ya se ve en pantalla (aunque el guardado anterior no haya terminado) y la casilla cambia al instante.
    const next = items.filter((item) => (item.key === key ? !item.checked : item.checked)).map((item) => item.key);
    void queryClient.cancelQueries({ queryKey });
    queryClient.setQueryData<{ checklist: InterviewChecklistView }>(queryKey, (old) =>
      old
        ? { checklist: { ...old.checklist, items: old.checklist.items.map((item) => ({ ...item, checked: next.includes(item.key) })), checkedCount: next.length } }
        : old,
    );
    save.mutate(next);
  }

  return (
    <div>
      <div className="row spread">
        <h3 style={{ marginBottom: 6 }}>Entrevista: ¿qué ya confirmaste?</h3>
        <Badge tone={checkedCount === totalCount ? "ok" : "neutral"}>
          {checkedCount} de {totalCount}
        </Badge>
      </div>
      {save.isError ? <ErrorNotice error={save.error} /> : null}
      <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {items.map((item) => (
          <li key={item.key}>
            <label style={{ display: "flex", gap: 8, alignItems: "center", padding: "4px 0" }}>
              <input type="checkbox" checked={item.checked} disabled={!canEdit} onChange={() => toggle(item.key)} />
              {item.label}
            </label>
          </li>
        ))}
      </ul>
      <p className="muted small">
        {updatedOn ? `Última actualización: ${formatDate(updatedOn)}. ` : ""}Es una ayuda para no olvidar nada; la decisión sigue siendo tuya.
      </p>
    </div>
  );
}
