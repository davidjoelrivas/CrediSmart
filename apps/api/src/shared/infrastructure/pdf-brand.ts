import type PDFDocument from "pdfkit";

/** La marca del prestamista para sus PDF: su color y su logo (PNG o JPEG). Sin nada, los colores de CrediSmart. */
export interface PdfBrand {
  color: string | null;
  logo: { contentType: string; content: Buffer } | null;
}

/** El color verde oscuro de CrediSmart. */
export const DEFAULT_PDF_COLOR = "#0f3d3e";

export const brandColor = (brand?: PdfBrand | null): string => brand?.color ?? DEFAULT_PDF_COLOR;

/**
 * Dibuja el logo dentro de una caja, sin deformarlo. Un logo dañado nunca impide imprimir un recibo o un contrato: si no se puede
 * dibujar, se omite y devuelve falso.
 */
export function drawLogo(document: InstanceType<typeof PDFDocument>, brand: PdfBrand | null | undefined, x: number, y: number, box: { width: number; height: number }): boolean {
  if (!brand?.logo) {
    return false;
  }
  try {
    document.image(brand.logo.content, x, y, { fit: [box.width, box.height] });
    return true;
  } catch {
    return false;
  }
}
