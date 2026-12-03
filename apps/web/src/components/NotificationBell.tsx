import type { NotificationView } from "@app/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { Button } from "./ui";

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

  return (
    <div className="bell">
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
