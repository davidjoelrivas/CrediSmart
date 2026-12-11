import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { BrandMark } from "./PublicShell";
import { WelcomeSplash } from "./welcome";
import { OfflineBanner, SyncManager } from "../lib/offline";
import { Icon } from "./ui";
import { NotificationBell } from "./NotificationBell";
import { ThemeToggle } from "./theme-toggle";
import { UserMenu } from "./UserMenu";
import { RequireTwoFactor } from "./two-factor";
import type { BusinessProfileView, Vocabulary } from "@app/contracts";
import { useVocabulary } from "../lib/vocabulary";

/** Las entradas del menú que cambian de nombre según el tipo de negocio. */
function labelOf(item: NavItem, words: Vocabulary): string {
  if (item.to === "/clientes") return words.borrowers;
  if (item.to === "/prestamos") return words.loans;
  if (item.to === "/importar") return `Importar ${words.portfolio.toLowerCase()}`;
  return item.label;
}

/** El nombre que ve la gente: el comercial si lo tiene (marca propia), si no, el del negocio. */
export function businessNameOf(business: BusinessProfileView | null | undefined): string {
  return business ? (business.displayName ?? business.name) : "CrediSmart";
}

/** Logo y nombre del negocio (o los de CrediSmart para la plataforma). */
function BusinessBrand({ business }: { business: BusinessProfileView | null | undefined }) {
  const logo = business?.hasLogo && business.slug ? `/api/v1/public/lenders/${encodeURIComponent(business.slug)}/logo` : null;
  return (
    <>
      {logo ? <img src={logo} alt="" style={{ height: 28, width: "auto", maxWidth: 96, objectFit: "contain" }} /> : <BrandMark />}
      {businessNameOf(business)}
    </>
  );
}

/** El negocio se vende con su nombre; CrediSmart firma abajo. */
function PoweredBy({ business }: { business: BusinessProfileView | null | undefined }) {
  return business ? (
    <p className="small muted" style={{ margin: "auto 16px 16px", fontSize: "0.75rem" }}>
      Con tecnología de CrediSmart
    </p>
  ) : null;
}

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
  { to: "/catalogo", label: "Catálogo", icon: "tag", permission: "catalog:read" },
  { to: "/planilla", label: "Planilla", icon: "payroll", permission: "payroll:read" },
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

/** El personal de un prestamista y la plataforma. El administrador de plataforma no entra sin su verificación en dos pasos. */
export function Layout() {
  const { user } = useAuth();
  return user?.role === "PLATFORM_ADMIN" ? (
    <RequireTwoFactor>
      <AppShell />
    </RequireTwoFactor>
  ) : (
    <AppShell />
  );
}

function AppShell() {
  const { can, user } = useAuth();
  const words = useVocabulary();
  const business = user?.business;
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
            <BusinessBrand business={business} />
          </a>
          <button type="button" className="menu-close" aria-label="Cerrar menú" onClick={() => setMenuOpen(false)}>
            <Icon name="close" />
          </button>
        </div>
        <nav className="nav" aria-label="Principal">
          {items.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end}>
              <Icon name={item.icon} />
              {labelOf(item, words)}
            </NavLink>
          ))}
        </nav>
        <PoweredBy business={business} />
      </aside>
      {menuOpen ? <div className="scrim" onClick={() => setMenuOpen(false)} aria-hidden="true" /> : null}
      <div className="app-body">
        {/* Barra superior: en el teléfono abre el menú; en todos los tamaños, los avisos, el tema y la cuenta. */}
        <header className="topbar">
          <button type="button" className="menu-open" aria-label="Abrir menú" aria-expanded={menuOpen} aria-controls="menu-principal" onClick={() => setMenuOpen(true)}>
            <Icon name="menu" />
          </button>
          <strong className="topbar-brand">{businessNameOf(business)}</strong>
          <div className="topbar-actions">
            <NotificationBell />
            <ThemeToggle className="icon-only" />
            <UserMenu />
          </div>
        </header>
        <main className="main">
          <WelcomeSplash />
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
  const { user } = useAuth();
  const business = user?.business;
  return (
    <div>
      <header className="topbar portal">
        <span className="topbar-brand">
          <BusinessBrand business={business} />
          {business ? <span className="small muted" style={{ marginLeft: 8, fontWeight: 400 }}>· con tecnología de CrediSmart</span> : null}
        </span>
        <div className="topbar-actions">
          <NotificationBell />
          <ThemeToggle className="icon-only" />
          <UserMenu />
        </div>
      </header>
      <main className="main" style={{ margin: "0 auto" }}>
        <WelcomeSplash />
        <Outlet />
      </main>
    </div>
  );
}
