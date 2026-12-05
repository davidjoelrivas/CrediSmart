import { useEffect, useRef, useState } from "react";
import { useAuth } from "../lib/auth";
import { ROLE_LABELS, labelOf } from "../lib/format";
import { useInstallPrompt } from "../lib/install";

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "")).toUpperCase() || "?";
}

/** El menú de la cuenta, arriba a la derecha: quién soy, instalar la app, cambiar la contraseña y cerrar sesión. */
export function UserMenu({ onChangePassword }: { onChangePassword: () => void }) {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const install = useInstallPrompt();

  // Se cierra al tocar fuera o con Escape, como cualquier menú.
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

  if (!user) return null;
  const firstName = user.fullName.split(/\s+/)[0] ?? user.fullName;
  const choose = (action: () => void) => () => {
    setOpen(false);
    action();
  };

  return (
    <div className="user-menu" ref={ref}>
      <button type="button" className="user-button" aria-haspopup="menu" aria-expanded={open} aria-label={`Cuenta de ${user.fullName}`} onClick={() => setOpen((value) => !value)}>
        <span className="avatar" aria-hidden="true">
          {initialsOf(user.fullName)}
        </span>
        <span className="user-name">{firstName}</span>
      </button>
      {open ? (
        <div className="user-panel" role="menu" aria-label="Cuenta">
          <div className="user-who">
            <strong>{user.fullName}</strong>
            <span>{labelOf(ROLE_LABELS, user.role)}</span>
          </div>
          {install.available ? (
            <button type="button" role="menuitem" onClick={choose(() => void install.install())}>
              Instalar la app
            </button>
          ) : null}
          <button type="button" role="menuitem" onClick={choose(onChangePassword)}>
            Cambiar contraseña
          </button>
          <button type="button" role="menuitem" className="danger-item" onClick={choose(() => void logout())}>
            Cerrar sesión
          </button>
        </div>
      ) : null}
    </div>
  );
}
