import type { PageInfo } from "@app/contracts";
import { Button } from "./ui";

/**
 * Pasar de página en una lista larga: «1–25 de 320», Anterior y Siguiente. Si todo cabe en una página, no se muestra.
 * La lista la corta el servidor: la pantalla solo recibe la página que se ve.
 */
export function Pager({ page, onChange }: { page: PageInfo | undefined; onChange: (offset: number) => void }) {
  // Al cambiar de página se vuelve al comienzo de la pantalla, para leer la página nueva desde arriba.
  const go = (offset: number) => {
    onChange(offset);
    if (typeof window.scrollTo === "function") window.scrollTo({ top: 0, behavior: "smooth" });
  };
  if (!page || (page.offset === 0 && page.total <= page.limit)) {
    return null;
  }
  const from = page.total === 0 ? 0 : page.offset + 1;
  const to = Math.min(page.offset + page.limit, page.total);
  return (
    <nav className="pager" aria-label="Páginas">
      <span className="muted" aria-live="polite">
        {from}–{to} de {page.total}
      </span>
      <div className="row">
        <Button small variant="secondary" disabled={page.offset === 0} onClick={() => go(Math.max(0, page.offset - page.limit))}>
          Anterior
        </Button>
        <Button small variant="secondary" disabled={to >= page.total} onClick={() => go(page.offset + page.limit)}>
          Siguiente
        </Button>
      </div>
    </nav>
  );
}
