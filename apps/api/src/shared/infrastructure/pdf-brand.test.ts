import { describe, expect, it } from "vitest";
import { renderReceiptPdf } from "../../modules/collections/infrastructure/receipt-pdf";
import { renderCancellationPdf } from "../../modules/lending/infrastructure/cancellation-pdf";
import { brandColor, DEFAULT_PDF_COLOR } from "./pdf-brand";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const receipt = {
  folio: "REC-000001",
  issuedOn: "2026-12-05",
  verificationCode: "ABCDEF123456",
  organizationName: "Créditos Uno",
  organizationDetails: null,
  borrowerName: "María López",
  loanCode: "PR-0001",
  amountCents: 150_000,
  method: "CASH",
  reference: null,
  receivedOn: "2026-12-05",
  allocation: { lateFeeCents: 0, interestCents: 20_000, principalCents: 130_000 },
  loanBalanceCents: 850_000,
  voided: false,
};

describe("la marca en los PDF", () => {
  it("sin marca usa el verde de CrediSmart, y con ella el color del prestamista", () => {
    expect(brandColor()).toBe(DEFAULT_PDF_COLOR);
    expect(brandColor({ color: null, logo: null })).toBe(DEFAULT_PDF_COLOR);
    expect(brandColor({ color: "#1a237e", logo: null })).toBe("#1a237e");
  });

  it("el recibo sale en PDF con o sin marca, y con el logo pesa más", async () => {
    const plain = await renderReceiptPdf(receipt, "https://ejemplo.test");
    const branded = await renderReceiptPdf(receipt, "https://ejemplo.test", { color: "#1a237e", logo: { contentType: "image/png", content: PNG } });
    expect(plain.subarray(0, 5).toString()).toBe("%PDF-");
    expect(branded.subarray(0, 5).toString()).toBe("%PDF-");
    expect(branded.length).toBeGreaterThan(plain.length);
  });

  it("un logo dañado no impide imprimir: el recibo y la constancia salen igual", async () => {
    const broken = { color: "#1a237e", logo: { contentType: "image/png", content: Buffer.from("esto no es una imagen") } };
    expect((await renderReceiptPdf(receipt, "https://ejemplo.test", broken)).subarray(0, 5).toString()).toBe("%PDF-");
    const cancellation = {
      organizationName: "Créditos Uno",
      lender: { rtn: null, permitNumber: null, address: null, phone: null },
      loanCode: "PR-0001",
      borrower: { fullName: "María López", nationalId: "0801-1990-12345" },
      principalCents: 1_000_000,
      disbursedOn: "2026-09-01",
      closedOn: "2026-12-01",
      totalPaidCents: 1_100_000,
      issuedOn: "2026-12-05",
    };
    const pdf = await renderCancellationPdf(cancellation, broken);
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  });
});
