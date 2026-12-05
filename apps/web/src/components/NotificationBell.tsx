import type { NotificationView } from "@app/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { Button } from "./ui";

/** «hace 5 min», «hace 3 h» o la fecha: lo justo para saber si el aviso es de hoy. */
function whenOf(iso: string, now = Date.now()): string {
  const minutes = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
  if (minutes < 1) return "ahora";
  if (minutes < 60) return `hace ${minutes} min`;
  if (minutes < 24 * 60) return `hace ${Math.round(minutes / 60)} h`;
  return new Date(iso).toLocaleDateString("es-HN", { day: "numeric", month: "short" });
}

interface BellData {
  unread: number;
  notifications: NotificationView[];
}

/** La campana de avisos: cuántos hay sin leer y la lista; al tocar uno, lo marca como leído y va a donde corresponde. */
export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const client = useQueryClient();
  const bell = useQuery({ queryKey: ["notifications"], queryFn: () => api<BellData>("/notifications"), refetchInterval: 60_000 });
  const markRead = useMutation({
    mutationFn: (ids?: string[]) => api("/notifications/read", { method: "POST", body: ids ? { ids } : {} }),
    onSuccess: () => void client.invalidateQueries({ queryKey: ["notifications"] }),
  });
  const unread = bell.data?.unread ?? 0;
  const ref = useRef<HTMLDivElement>(null);
  // Se cierra al tocar fuera o con Escape.
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="bell" ref={ref}>
      <Button variant="ghost" small onClick={() => setOpen((value) => !value)} aria-expanded={open} aria-label={unread > 0 ? `Avisos: ${unread} sin leer` : "Avisos"}>
        🔔{unread > 0 ? <span className="bell-count">{unread}</span> : null}
      </Button>
      {open ? (
        <div className="bell-panel" role="dialog" aria-label="Avisos">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <strong>Avisos</strong>
            {unread > 0 ? (
              <Button small variant="secondary" onClick={() => markRead.mutate(undefined)}>
                Marcar todos como leídos
              </Button>
            ) : null}
          </div>
          {bell.data && bell.data.notifications.length > 0 ? (
            <ul className="bell-list">
              {bell.data.notifications.map((item) => (
                <li key={item.id} className={item.read ? "" : "unread"}>
                  <button
                    type="button"
                    onClick={() => {
                      markRead.mutate([item.id]);
                      setOpen(false);
                      if (item.link) navigate(item.link);
                    }}
                  >
                    <strong>{item.title}</strong>
                    {item.body ? <span>{item.body}</span> : null}
                    <time dateTime={item.createdAt}>{whenOf(item.createdAt)}</time>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">No tienes avisos.</p>
          )}
        </div>
      ) : null}
    </div>
  );
}
