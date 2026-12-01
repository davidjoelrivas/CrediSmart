import type { AttachmentView, PaymentReportView } from "@app/contracts";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { client, collector, loanDetail, loanSummary, mockServer, owner, renderAt } from "./test-utils";

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => vi.unstubAllGlobals());

const BORROWER_ID = loanSummary.borrowerId;
const borrower = { id: BORROWER_ID, fullName: "María Fernanda López", nationalIdMasked: "****-****-12345", phone: "99887766", address: null, status: "ACTIVE", privacyConsentOn: "2026-12-01", createdOn: "2026-12-01" };
const dni: AttachmentView = { id: "88888888-8888-4888-8888-888888888888", kind: "ID_FRONT", filename: "dni frente.jpg", contentType: "image/jpeg", sizeBytes: 150_000, uploadedOn: "2026-12-02" };

const pdfFile = (name = "contrato.pdf", content = "%PDF-1.4 prueba") => new File([content], name, { type: "application/pdf" });
const base64Of = (text: string) => btoa(text);

function borrowerServer(extra: Record<string, unknown> = {}) {
  return mockServer({
    "GET /auth/me": { body: { user: collector } },
    [`GET /borrowers/${BORROWER_ID}`]: { body: { borrower } },
    "GET /loans": { body: { loans: [] } },
    [`GET /borrowers/${BORROWER_ID}/references`]: { body: { references: [] } },
    ...extra,
  } as Parameters<typeof mockServer>[0]);
}

describe("documentos del cliente", () => {
  it("lista los documentos con enlace al archivo y permite subir un PDF con su tipo", async () => {
    const user = userEvent.setup();
    const server = borrowerServer({
      [`GET /borrowers/${BORROWER_ID}/documents`]: { body: { documents: [dni] } },
      [`POST /borrowers/${BORROWER_ID}/documents`]: { status: 201, body: { document: dni } },
    });
    renderAt(`/clientes/${BORROWER_ID}`);

    const link = await screen.findByRole("link", { name: "dni frente.jpg" });
    expect(link).toHaveAttribute("href", `/api/v1/files/${dni.id}`);
    expect(screen.getByText("146 KB", { exact: false })).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Tipo de documento"), "PROOF_OF_ADDRESS");
    await user.upload(screen.getByLabelText("Elegir archivo"), pdfFile("recibo luz.pdf", "%PDF-1.4 luz"));

    await waitFor(() => expect(server.last("POST", `/borrowers/${BORROWER_ID}/documents`)).toBeDefined());
    expect(server.last("POST", `/borrowers/${BORROWER_ID}/documents`)!.body).toEqual({ kind: "PROOF_OF_ADDRESS", filename: "recibo luz.pdf", dataBase64: base64Of("%PDF-1.4 luz") });
  });

  it("avisa sin enviar nada si el archivo no es foto ni PDF, o si pesa más de 2 MB", async () => {
    const user = userEvent.setup({ applyAccept: false });
    const server = borrowerServer({ [`GET /borrowers/${BORROWER_ID}/documents`]: { body: { documents: [] } } });
    renderAt(`/clientes/${BORROWER_ID}`);
    await screen.findByText("Sin documentos todavía");

    await user.upload(screen.getByLabelText("Elegir archivo"), new File(["<svg/>"], "dibujo.svg", { type: "image/svg+xml" }));
    expect(await screen.findByText(/Solo se aceptan fotos/)).toBeInTheDocument();

    await user.upload(screen.getByLabelText("Elegir archivo"), pdfFile("enorme.pdf", "%PDF" + "x".repeat(2 * 1024 * 1024 + 10)));
    expect(await screen.findByText(/pesa más de 2 MB/)).toBeInTheDocument();
    expect(server.last("POST", `/borrowers/${BORROWER_ID}/documents`)).toBeUndefined();
  });

  it("una foto que el navegador no puede abrir se avisa en español, sin enviar nada", async () => {
    const user = userEvent.setup();
    const server = borrowerServer({ [`GET /borrowers/${BORROWER_ID}/documents`]: { body: { documents: [] } } });
    renderAt(`/clientes/${BORROWER_ID}`);
    await screen.findByText("Sin documentos todavía");

    await user.upload(screen.getByLabelText("Elegir archivo"), new File(["no es una imagen"], "rota.png", { type: "image/png" }));

    expect(await screen.findByText(/No se pudo leer esa imagen/)).toBeInTheDocument();
    expect(server.last("POST", `/borrowers/${BORROWER_ID}/documents`)).toBeUndefined();
  });

  it("quitar pide confirmación antes de borrar", async () => {
    const user = userEvent.setup();
    const server = borrowerServer({
      [`GET /borrowers/${BORROWER_ID}/documents`]: { body: { documents: [dni] } },
      [`DELETE /files/${dni.id}`]: { status: 204, body: null },
    });
    renderAt(`/clientes/${BORROWER_ID}`);

    await user.click(await screen.findByRole("button", { name: "Quitar" }));
    expect(server.last("DELETE", `/files/${dni.id}`)).toBeUndefined();
    await user.click(screen.getByRole("button", { name: "Sí, quitar" }));

    await waitFor(() => expect(server.last("DELETE", `/files/${dni.id}`)).toBeDefined());
  });

  it("quien no puede escribir ve los documentos pero no los botones", async () => {
    const accountant = { ...collector, role: "ACCOUNTANT" as const, permissions: ["borrowers:read", "loans:read"] };
    mockServer({
      "GET /auth/me": { body: { user: accountant } },
      [`GET /borrowers/${BORROWER_ID}`]: { body: { borrower } },
      "GET /loans": { body: { loans: [] } },
      [`GET /borrowers/${BORROWER_ID}/references`]: { body: { references: [] } },
      [`GET /borrowers/${BORROWER_ID}/documents`]: { body: { documents: [dni] } },
    });
    renderAt(`/clientes/${BORROWER_ID}`);

    expect(await screen.findByRole("link", { name: "dni frente.jpg" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Subir archivo" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Quitar" })).not.toBeInTheDocument();
  });
});

describe("contrato firmado", () => {
  const pending = { ...loanDetail, status: "PENDING_SIGNATURE" as const };

  it("el dueño sube el escaneo y el servidor sabe qué tipo es (no se envía el tipo)", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      "GET /auth/me": { body: { user: owner } },
      [`GET /loans/${pending.id}`]: { body: { loan: pending } },
      [`GET /loans/${pending.id}/guarantor`]: { body: { guarantor: null } },
      [`GET /loans/${pending.id}/signed-contracts`]: { body: { documents: [] } },
      [`POST /loans/${pending.id}/signed-contracts`]: { status: 201, body: { document: dni } },
    });
    renderAt(`/prestamos/${pending.id}`);

    expect(await screen.findByText("Sin escaneo todavía")).toBeInTheDocument();
    await user.upload(screen.getByLabelText("Elegir archivo"), pdfFile("firmado.pdf", "%PDF-1.4 firmado"));

    await waitFor(() => expect(server.last("POST", `/loans/${pending.id}/signed-contracts`)).toBeDefined());
    expect(server.last("POST", `/loans/${pending.id}/signed-contracts`)!.body).toEqual({ filename: "firmado.pdf", dataBase64: base64Of("%PDF-1.4 firmado") });
  });
});

describe("comprobante de pago", () => {
  it("el cliente avisa su pago con comprobante: primero el aviso y luego el archivo", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      "GET /auth/me": { body: { user: client } },
      [`GET /portal/loans/${loanDetail.id}`]: { body: { loan: loanDetail } },
      "GET /portal/payment-reports": { body: { reports: [] } },
      "GET /portal/payment-accounts": { body: { accounts: [] } },
      "POST /portal/payment-reports": { status: 201, body: { report: { id: "99999999-9999-4999-8999-999999999999" } } },
      "POST /portal/payment-reports/99999999-9999-4999-8999-999999999999/voucher": { status: 201, body: { document: dni } },
    });
    renderAt(`/portal/prestamos/${loanDetail.id}`);

    await user.click(await screen.findByRole("button", { name: "Reportar un pago" }));
    await user.upload(await screen.findByLabelText(/Foto o PDF del comprobante/), pdfFile("voucher.pdf", "%PDF-1.4 voucher"));
    expect(screen.getByText(/Se enviará: voucher.pdf/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Avisar mi pago" }));

    await waitFor(() => expect(server.last("POST", "/portal/payment-reports/99999999-9999-4999-8999-999999999999/voucher")).toBeDefined());
    expect(server.last("POST", "/portal/payment-reports/99999999-9999-4999-8999-999999999999/voucher")!.body).toEqual({ filename: "voucher.pdf", dataBase64: base64Of("%PDF-1.4 voucher") });
  });

  it("un comprobante inválido se avisa antes de enviar el aviso de pago", async () => {
    const user = userEvent.setup({ applyAccept: false });
    const server = mockServer({
      "GET /auth/me": { body: { user: client } },
      [`GET /portal/loans/${loanDetail.id}`]: { body: { loan: loanDetail } },
      "GET /portal/payment-reports": { body: { reports: [] } },
      "GET /portal/payment-accounts": { body: { accounts: [] } },
      "POST /portal/payment-reports": { status: 201, body: { report: { id: "99999999-9999-4999-8999-999999999999" } } },
    });
    renderAt(`/portal/prestamos/${loanDetail.id}`);

    await user.click(await screen.findByRole("button", { name: "Reportar un pago" }));
    await user.upload(await screen.findByLabelText(/Foto o PDF del comprobante/), new File(["hola"], "nota.txt", { type: "text/plain" }));
    await user.click(screen.getByRole("button", { name: "Avisar mi pago" }));

    expect(await screen.findByText(/Solo se aceptan fotos/)).toBeInTheDocument();
    expect(server.last("POST", "/portal/payment-reports")).toBeUndefined();
  });

  it("el personal ve el enlace al comprobante en el aviso de pago", async () => {
    const report: PaymentReportView = {
      id: "99999999-9999-4999-8999-999999999999",
      loanId: loanSummary.id,
      loanCode: "PR-0001",
      borrowerName: "María Fernanda López",
      amountCents: 275_000,
      method: "TRANSFER",
      reference: "BAC-1",
      paidOn: "2026-12-15",
      note: null,
      status: "PENDING",
      decisionNote: null,
      decidedOn: null,
      createdOn: "2026-12-16",
      voucherId: dni.id,
    };
    mockServer({
      "GET /auth/me": { body: { user: owner } },
      "GET /payment-reports": { body: { reports: [report] } },
    });
    renderAt("/pagos-reportados");

    expect(await screen.findByRole("link", { name: "Ver comprobante" })).toHaveAttribute("href", `/api/v1/files/${dni.id}`);
  });
});
