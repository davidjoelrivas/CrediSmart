import { ValidationError } from "../../../shared/application/errors";

/** El logo pesa poco: sale en la entrada pública y en cada PDF. */
export const MAX_LOGO_BYTES = 256 * 1024;
/** Colores de CrediSmart cuando el prestamista no eligió uno. */
export const DEFAULT_BRAND_COLOR = "#0f3d3e";

const HEX = /^#[0-9a-f]{6}$/;

/** «#14595A» o «14595a» → «#14595a»; null si no es un color de seis cifras. */
export function normalizeColor(value: string): string | null {
  const color = `#${value.trim().replace(/^#/, "").toLowerCase()}`;
  return HEX.test(color) ? color : null;
}

/** Luminancia relativa (WCAG 2.x) de un color #rrggbb, de 0 (negro) a 1 (blanco). */
export function luminanceOf(color: string): number {
  const channel = (start: number) => {
    const value = Number.parseInt(color.slice(start, start + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** Cuánto contraste hay entre el color y el texto blanco (1 a 21). El mínimo para texto normal es 4.5. */
export function contrastWithWhite(color: string): number {
  return 1.05 / (luminanceOf(color) + 0.05);
}

/** El color de la marca: seis cifras y lo bastante oscuro para que el texto blanco se lea encima (botones y encabezados). */
export function validateBrandColor(value: string): string {
  const color = normalizeColor(value);
  if (!color) {
    throw new ValidationError("El color debe tener la forma #14595a (seis cifras)");
  }
  if (contrastWithWhite(color) < 4.5) {
    throw new ValidationError("Ese color es demasiado claro: el texto blanco no se leería sobre él. Elige uno más oscuro");
  }
  return color;
}
