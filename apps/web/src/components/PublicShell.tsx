import type { ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";
import { PLATFORM_NOTICE } from "../lib/plans";
import { useScrolled } from "./motion";
import { ThemeToggle } from "./theme-toggle";

export function BrandMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="14" fill="#12355b" />
      <path d="M38 20a14 14 0 1 0 0 24" fill="none" stroke="#ffffff" strokeWidth="7" strokeLinecap="round" />
      <circle cx="43" cy="32" r="4" fill="#ff6b57" />
    </svg>
  );
}

/**
 * Marco de las páginas públicas (sin sesión): encabezado con las dos puertas y pie con el aviso legal.
 * `wide`: la página dibuja sus propias secciones de lado a lado (la portada); si no, el contenido va en una columna centrada.
 */
export function PublicShell({ children, wide }: { children: ReactNode; wide?: boolean }) {
  const scrolled = useScrolled();
  return (
    <div className="public">
      <header className={`public-header${scrolled ? " scrolled" : ""}`}>
        <Link to="/" className="public-brand" aria-label="CrediSmart, ir al inicio">
          <BrandMark />
          <span>CrediSmart</span>
        </Link>
        <nav className="public-nav" aria-label="Principal">
          <NavLink to="/prestamistas">Soy prestamista</NavLink>
          <NavLink to="/credito">Necesito un crédito</NavLink>
          <NavLink to="/ranking">Ranking</NavLink>
          <NavLink to="/planes">Planes</NavLink>
        </nav>
        <div className="public-actions">
          <ThemeToggle className="icon-only" />
          <Link className="btn secondary small" to="/login">
            Iniciar sesión
          </Link>
        </div>
      </header>
      <main className={`public-main${wide ? " wide" : ""}`}>{children}</main>
      <footer className="public-footer">
        <p>{PLATFORM_NOTICE}</p>
        <p>
          <Link to="/privacidad">Aviso de privacidad</Link> · Los textos legales son un borrador pendiente de revisión por un abogado.
        </p>
      </footer>
    </div>
  );
}
