import { lempirasInWords, Money } from "@app/domain";
import PDFDocument from "pdfkit";
import { brandColor, type PdfBrand } from "../../../shared/infrastructure/pdf-brand";
import { longDate } from "../../../shared/infrastructure/spanish-dates";
import type { CancellationData } from "../application/cancellation-queries";

const money = (cents: number) => Money.fromCents(cents).format();

/**
 * Constancia de cancelación de un préstamo (paz y salvo). Como el contrato, el texto es un BORRADOR pendiente de revisión
 * legal, y cada página lo dice al pie.
 */
export function renderCancellationPdf(data: CancellationData, brand?: PdfBrand | null): Promise<Buffer> {
  const color = brandColor(brand);
  const document = new PDFDocument({
    size: "LETTER",
    margins: { top: 64, bottom: 64, left: 72, right: 72 },
    info: { Title: `Constancia de cancelación ${data.loanCode}`, Author: data.organizationName, Subject: "Constancia de cancelación de préstamo" },
  });
  const chunks: Buffer[] = [];
  document.on("data", (chunk: Buffer) => chunks.push(chunk));
  const finished = new Promise<Buffer>((resolve, reject) => {
    document.on("end", () => resolve(Buffer.concat(chunks)));
    document.on("error", reject);
  });
  const left = document.page.margins.left;
  const width = document.page.width - left - document.page.margins.right;

  if (brand?.logo) {
    try {
      document.image(brand.logo.content, { fit: [150, 52], align: "center" });
      document.moveDown(0.6);
    } catch {
      // Un logo dañado no impide imprimir la constancia.
    }
  }
  document.font("Helvetica-Bold").fontSize(18).fillColor(color).text(data.organizationName, { align: "center" });
  const details = [
    data.lender.rtn ? `RTN ${data.lender.rtn}` : null,
    data.lender.permitNumber ? `Permiso municipal ${data.lender.permitNumber}` : null,
    data.lender.address,
    data.lender.phone ? `Tel. ${data.lender.phone}` : null,
  ].filter((part): part is string => Boolean(part));
  if (details.length > 0) {
    document.font("Helvetica").fontSize(9).fillColor("#555").text(details.join(" · "), { align: "center" });
  }
  document.moveDown(2);
  document.font("Helvetica-Bold").fontSize(15).fillColor("#111").text("CONSTANCIA DE CANCELACIÓN", { align: "center" });
  document.moveDown(1.5);

  document
    .font("Helvetica")
    .fontSize(11)
    .fillColor("#111")
    .text(
      `${data.organizationName} hace constar que ${data.borrower.fullName}, con DNI ${data.borrower.nationalId}, ha cancelado en su totalidad el préstamo ${data.loanCode}, ` +
        `por la suma de ${money(data.principalCents)} (${lempirasInWords(Money.fromCents(data.principalCents)).toLowerCase()})` +
        `${data.disbursedOn ? `, entregado el ${longDate(data.disbursedOn)}` : ""}.`,
      { align: "justify", lineGap: 3 },
    )
    .moveDown(0.8)
    .text(
      `Los pagos recibidos por este préstamo suman ${money(data.totalPaidCents)}. A la fecha ${longDate(data.closedOn)} no queda ningún saldo pendiente de capital, interés ni mora.`,
      { align: "justify", lineGap: 3 },
    )
    .moveDown(0.8)
    .text("Se extiende la presente constancia a solicitud del interesado, para los fines que estime convenientes.", { align: "justify", lineGap: 3 });

  document.moveDown(1.2).text(`Emitida el ${longDate(data.issuedOn)}.`);

  const signY = document.y + 90;
  document.moveTo(left + width - 220, signY).lineTo(left + width, signY).strokeColor("#111").stroke();
  document.font("Helvetica").fontSize(9).fillColor("#111").text("EL ACREEDOR", left + width - 220, signY + 4, { width: 220, align: "center" });
  document.text(data.organizationName, left + width - 220, signY + 16, { width: 220, align: "center" });

  document
    .font("Helvetica")
    .fontSize(7.5)
    .fillColor("#8a5a00")
    .text("Texto en borrador: pendiente de revisión legal. No usar con clientes reales hasta que un abogado lo apruebe.", left, document.page.height - 44, {
      width,
      align: "center",
      lineBreak: false,
    });

  document.end();
  return finished;
}
