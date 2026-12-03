import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { ChangePasswordModal } from "./account-modals";
import { useAuth } from "../lib/auth";
import { OfflineBanner, SyncManager } from "../lib/offline";
import { ROLE_LABELS, labelOf } from "../lib/format";
import { Button, Icon } from "./ui";
import { NotificationBell } from "./NotificationBell";
import { ThemeToggle } from "./theme-toggle";

interface NavItem {
  to: string;
  label: string;
  icon: Parameters<typeof Icon>[0]["name"];
  permission: string;
  end?: boolean;
}

const NAV: NavItem[] = [
  { to: "/", label: "Tablero", icon: "dashboard", permission: "reports:read", end: true },
  { to: "/clientes", label: "Clientes", icon: "users", permission: "borrowers:read" },
  { to: "/prestamos", label: "Préstamos", icon: "loans", permission: "loans:read" },
  { to: "/precalificacion", label: "Solicitudes", icon: "inbox", permission: "prescreening:read" },
  { to: "/pedidos", label: "Pedidos de clientes", icon: "inbox", permission: "requests:read" },
  { to: "/pagos-reportados", label: "Pagos reportados", icon: "check", permission: "payments:register" },
  { to: "/ruta", label: "Mi ruta de hoy", icon: "route", permission: "collections:contact" },
  { to: "/cobranza", label: "Cobranza", icon: "alert", permission: "loans:read" },
  { to: "/contabilidad", label: "Contabilidad", icon: "wallet", permission: "accounting:read" },
  { to: "/conciliacion", label: "Conciliación", icon: "check", permission: "reconciliation:read" },
  { to: "/importar", label: "Importar cartera", icon: "upload", permission: "portfolio:import" },
  { to: "/exportar", label: "Exportar datos", icon: "download", permission: "data:export" },
  { to: "/simulador", label: "Simulador", icon: "calc", permission: "loans:simulate" },
  { to: "/bitacora", label: "Bitácora", icon: "shield", permission: "audit:read" },
  { to: "/usuarios", label: "Equipo", icon: "team", permission: "users:manage" },
  { to: "/configuracion", label: "Configuración", icon: "sliders", permission: "settings:manage" },
  { to: "/mercado", label: "Mercado", icon: "inbox", permission: "marketplace:offer" },
  { to: "/plataforma", label: "Plataforma", icon: "shield", permission: "platform:manage" },
];

function BrandMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="14" fill="#14595a" />
      <path d="M38 20a14 14 0 1 0 0 24" fill="none" stroke="#7ee0c3" strokeWidth="7" strokeLinecap="round" />
      <circle cx="43" cy="32" r="4" fill="#7ee0c3" />
    </svg>
  );
}

export function Layout() {
  const { user, can, logout } = useAuth();
  const [changing, setChanging] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();
  const items = NAV.filter((item) => can(item.permission));

  // En el teléfono el menú es un cajón: se cierra al cambiar de pantalla y con la tecla Escape.
  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);
  useEffect(() => {
    if (!menuOpen) {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  return (
    <div className="app">
      <aside id="menu-principal" className={`sidebar${menuOpen ? " open" : ""}`}>
        <div className="sidebar-top">
          <a className="brand" href="/">
            <BrandMark />
            CrediSmart
          </a>
          <button type="button" className="menu-close" aria-label="Cerrar menú" onClick={() => setMenuOpen(false)}>
            <Icon name="close" />
          </button>
        </div>
        <nav className="nav" aria-label="Principal">
          {items.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end}>
              <Icon name={item.icon} />
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-foot">
          <strong>{user?.fullName}</strong>
          <span>{user ? labelOf(ROLE_LABELS, user.role) : ""}</span>
          <div className="sidebar-actions">
            <NotificationBell />
            <ThemeToggle />
            <Button variant="ghost" small onClick={() => setChanging(true)}>
              Cambiar contraseña
            </Button>
            <Button variant="ghost" small onClick={() => void logout()}>
              Cerrar sesión
            </Button>
          </div>
        </div>
      </aside>
      {menuOpen ? <div className="scrim" onClick={() => setMenuOpen(false)} aria-hidden="true" /> : null}
      {changing ? <ChangePasswordModal onClose={() => setChanging(false)} /> : null}
      <div className="app-body">
        <div className="mobile-bar">
          <button type="button" className="menu-open" aria-label="Abrir menú" aria-expanded={menuOpen} aria-controls="menu-principal" onClick={() => setMenuOpen(true)}>
            <Icon name="menu" />
          </button>
          <strong>CrediSmart</strong>
          <NotificationBell />
          <ThemeToggle className="icon-only" />
        </div>
        <main className="main">
          <SyncManager />
          <OfflineBanner />
          <Outlet />
        </main>
      </div>
    </div>
  );
}

/** Pantalla del cliente final: sin menú de gestión, solo lo suyo. */
export function PortalLayout() {
  const { user, logout } = useAuth();
  const [changing, setChanging] = useState(false);
  return (
    <div>
      <div className="mobile-bar" style={{ display: "flex" }}>
        <strong>CrediSmart</strong>
        <span className="row portal-actions">
          <span className="small portal-name">{user?.fullName}</span>
          <NotificationBell />
          <ThemeToggle className="icon-only" />
          <Button variant="ghost" small onClick={() => setChanging(true)} style={{ color: "#fff" }}>
            Contraseña
          </Button>
          <Button variant="ghost" small onClick={() => void logout()} style={{ color: "#fff" }}>
            Salir
          </Button>
        </span>
      </div>
      <main className="main" style={{ margin: "0 auto" }}>
        <Outlet />
      </main>
      {changing ? <ChangePasswordModal onClose={() => setChanging(false)} /> : null}
    </div>
  );
}
