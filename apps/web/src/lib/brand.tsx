import type { PublicBrandView } from "@app/contracts";
import { useQuery } from "@tanstack/react-query";
import type { CSSProperties } from "react";
import { api } from "./api";

/** El nombre, el color y el logo de un prestamista, por su dirección corta (sin sesión). */
export function useLenderBrand(slug: string | undefined) {
  return useQuery({
    queryKey: ["brand", slug],
    queryFn: () => api<{ brand: PublicBrandView }>(`/public/lenders/${encodeURIComponent(slug!)}/brand`),
    select: (data) => data.brand,
    enabled: Boolean(slug),
    retry: false,
    staleTime: 60_000,
  });
}

/** Los colores de CrediSmart se cambian por el del prestamista solo dentro de su pantalla. */
export function brandStyle(color: string | null | undefined): CSSProperties | undefined {
  return color ? ({ "--brand": color, "--brand-2": color, "--on-brand": "#ffffff" } as CSSProperties) : undefined;
}

/** El logo del prestamista, o nada si no subió uno. */
export function LenderLogo({ slug, name, hasLogo, height = 56 }: { slug: string; name: string; hasLogo: boolean; height?: number }) {
  if (!hasLogo) return null;
  return <img src={`/api/v1/public/lenders/${encodeURIComponent(slug)}/logo`} alt={`Logo de ${name}`} style={{ maxHeight: height, maxWidth: 220, objectFit: "contain" }} />;
}
