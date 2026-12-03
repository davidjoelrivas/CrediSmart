import type { ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";
import { PLATFORM_NOTICE } from "../lib/plans";
import { ThemeToggle } from "./theme-toggle";

export function BrandMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="14" fill="#0f3d3e" />
      <path d="M38 20a14 14 0 1 0 0 24" fill="none" stroke="#7ee0c3" strokeWidth="7" strokeLinecap="round" />
      <circle cx="43" cy="32" r="4" fill="#7ee0c3" />
    </svg>
  );
}

/** Marco de las páginas públicas (sin sesión): encabezado con las dos puertas y pie con el aviso legal. */
export function PublicShell({ children }: { children: ReactNode }) {
  return (
    <div className="public">
      <header className="public-header">
        <Link to="/" className="public-brand" aria-label="CrediSmart, ir al inicio">
          <BrandMark />
          <span>CrediSmart</span>
        </Link>
        <nav className="public-nav" aria-label="Principal">
          <NavLink to="/prestamistas">Soy prestamista</NavLink>
          <NavLink to="/credito">Necesito un crédito</NavLink>
          <NavLink to="/planes">Planes</NavLink>
        </nav>
        <div className="public-actions">
          <ThemeToggle />
          <Link className="btn secondary small" to="/login">
            Iniciar sesión
          </Link>
        </div>
      </header>
      <main className="public-main">{children}</main>
      <footer className="public-footer">
        <p>{PLATFORM_NOTICE}</p>
        <p>
          <Link to="/privacidad">Aviso de privacidad</Link> · Los textos legales son un borrador pendiente de revisión por un abogado.
        </p>
      </footer>
    </div>
  );
}
