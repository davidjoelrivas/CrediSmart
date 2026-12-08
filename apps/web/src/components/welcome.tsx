import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { prefersReducedMotion } from "./motion";

const KEY = "credismart.welcome";

/** Al iniciar sesión se anota el nombre; la pantalla que sigue lo usa para dar la bienvenida una sola vez. */
export function markWelcome(fullName: string): void {
  try {
    window.sessionStorage.setItem(KEY, fullName.trim().split(/\s+/)[0] ?? "");
  } catch {
    // Sin almacenamiento (ventana privada): simplemente no hay bienvenida.
  }
}

/** «Buenos días», «Buenas tardes» o «Buenas noches» según la hora de quien mira. */
export function greeting(date: Date = new Date()): string {
  const hour = date.getHours();
  return hour < 12 ? "Buenos días" : hour < 19 ? "Buenas tardes" : "Buenas noches";
}

/**
 * Bienvenida breve después de entrar: un círculo que se dibuja, el nombre y listo (unos dos segundos).
 * Solo aparece al iniciar sesión, nunca al recargar la página, y no aparece si la persona pidió menos movimiento.
 */
export function WelcomeSplash() {
  const [name] = useState<string | null>(() => {
    try {
      return window.sessionStorage.getItem(KEY) || null;
    } catch {
      return null;
    }
  });
  const [phase, setPhase] = useState<"in" | "out" | "gone">(name && !prefersReducedMotion() ? "in" : "gone");

  useEffect(() => {
    try {
      window.sessionStorage.removeItem(KEY);
    } catch {
      // nada que limpiar
    }
  }, []);
  // Los dos temporizadores se crean una sola vez, al montar: si dependieran de la fase, el primero cancelaría al segundo
  // y la bienvenida (ya invisible) se quedaría encima de la pantalla, tapando los clics.
  useEffect(() => {
    if (!name || prefersReducedMotion()) return;
    const leave = window.setTimeout(() => setPhase("out"), 1900);
    const gone = window.setTimeout(() => setPhase("gone"), 2300);
    return () => {
      window.clearTimeout(leave);
      window.clearTimeout(gone);
    };
  }, [name]);

  if (!name || phase === "gone") return null;
  return createPortal(
    <div className={`welcome-splash${phase === "out" ? " out" : ""}`} role="status" aria-live="polite">
      <div className="welcome-in">
        <svg viewBox="0 0 56 56" aria-hidden="true">
          <circle cx="28" cy="28" r="24" />
          <path d="M18 29l7 7 13-14" />
        </svg>
        <h2>Bienvenido, {name}</h2>
        <p>Preparando todo para ti…</p>
      </div>
    </div>,
    document.body,
  );
}
