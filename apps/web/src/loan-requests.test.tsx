import type { LoanRequestView } from "@app/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { client, collector, loanSummary, mockServer, owner, renderAt } from "./test-utils";

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => vi.unstubAllGlobals());

const request: LoanRequestView = {
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  borrowerId: loanSummary.borrowerId,
  borrowerName: "María Fernanda López",
  borrowerPhone: "99887766",
  amountCents: 800_000,
  installments: 6,
  paymentFrequency: "BIWEEKLY",
  purpose: "Mercadería",
  status: "PENDING",
  decisionNote: null,
  decidedOn: null,
  createdOn: "2026-12-01",
  activeLoans: 1,
  maxDaysOverdue: 12,
  risk: null,
};

describe("el cliente pide un préstamo desde su portal", () => {
  it("llena el pedido y lo envía con monto en centavos, cuotas y frecuencia", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      "GET /auth/me": { body: { user: client } },
      "GET /portal/loans": { body: { loans: [] } },
      "GET /portal/loan-requests": { body: { requests: [] } },
      "POST /portal/loan-requests": { status: 201, body: { request } },
    });
    renderAt("/portal");

    await user.click(await screen.findByRole("button", { name: "Pedir un préstamo" }));
    const dialog = await screen.findByRole("dialog");
    const send = within(dialog).getByRole("button", { name: "Enviar pedido" });
    expect(send).toBeDisabled();
    await user.type(within(dialog).getByLabelText("¿Cuánto necesitas?"), "8000");
    await user.selectOptions(within(dialog).getByLabelText("¿Cada cuánto prefieres pagar?"), "MONTHLY");
    await user.clear(within(dialog).getByLabelText("¿En cuántas cuotas?"));
    await user.type(within(dialog).getByLabelText("¿En cuántas cuotas?"), "4");
    await user.type(within(dialog).getByLabelText(/¿Para qué lo necesitas/), "Mercadería");
    await user.click(send);

    await waitFor(() => expect(server.last("POST", "/portal/loan-requests")).toBeDefined());
    expect(server.last("POST", "/portal/loan-requests")!.body).toEqual({ amountCents: 800_000, installments: 4, paymentFrequency: "MONTHLY", purpose: "Mercadería" });
  });

  it("muestra sus pedidos con la respuesta del prestamista y deja retirar el pendiente", async () => {
    const user = userEvent.setup();
    const rejected: LoanRequestView = { ...request, id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", status: "REJECTED", decisionNote: "Primero ponte al día" };
    const server = mockServer({
      "GET /auth/me": { body: { user: client } },
      "GET /portal/loans": { body: { loans: [] } },
      "GET /portal/loan-requests": { body: { requests: [request, rejected] } },
      [`POST /portal/loan-requests/${request.id}/cancel`]: { status: 204, body: null },
    });
    renderAt("/portal");

    expect(await screen.findByText("Primero ponte al día")).toBeInTheDocument();
    expect(screen.getByText("Rechazado")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Retirar" })).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Retirar" }));

    await waitFor(() => expect(server.last("POST", `/portal/loan-requests/${request.id}/cancel`)).toBeDefined());
  });
});

describe("el personal revisa los pedidos", () => {
  it("el dueño ve el contexto del cliente, aprueba con nota y puede crear el préstamo con lo pedido", async () => {
    const user = userEvent.setup();
    const approved: LoanRequestView = { ...request, status: "APPROVED", decisionNote: "Adelante" };
    const server = mockServer({
      "GET /auth/me": { body: { user: owner } },
      "GET /loan-requests": { body: { requests: [request] } },
      [`POST /loan-requests/${request.id}/decision`]: { body: { request: approved } },
    });
    renderAt("/pedidos");

    expect(await screen.findByText("Atrasado 12 días")).toBeInTheDocument();
    expect(screen.getByText("1 préstamo activo")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Aprobar" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText(/Nota para el cliente/), "Adelante");
    await user.click(within(dialog).getByRole("button", { name: "Aprobar pedido" }));

    await waitFor(() => expect(server.last("POST", `/loan-requests/${request.id}/decision`)).toBeDefined());
    expect(server.last("POST", `/loan-requests/${request.id}/decision`)!.body).toEqual({ decision: "APPROVE", note: "Adelante" });
  });

  it("rechazar no se puede sin motivo", async () => {
    const user = userEvent.setup();
    mockServer({
      "GET /auth/me": { body: { user: owner } },
      "GET /loan-requests": { body: { requests: [request] } },
    });
    renderAt("/pedidos");

    await user.click(await screen.findByRole("button", { name: "Rechazar" }));
    const dialog = await screen.findByRole("dialog");
    const confirm = within(dialog).getByRole("button", { name: "Rechazar pedido" });
    expect(confirm).toBeDisabled();
    await user.type(within(dialog).getByLabelText(/Motivo/), "No por ahora");
    expect(confirm).toBeEnabled();
  });

  it("un pedido aprobado ofrece crear el préstamo con monto, cuotas y frecuencia ya escritos", async () => {
    mockServer({
      "GET /auth/me": { body: { user: owner } },
      "GET /loan-requests": { body: { requests: [{ ...request, status: "APPROVED" }] } },
    });
    renderAt("/pedidos");

    const link = await screen.findByRole("link", { name: "Crear préstamo" });
    expect(link).toHaveAttribute("href", `/prestamos/nuevo?cliente=${request.borrowerId}&monto=8000.00&cuotas=6&frecuencia=BIWEEKLY`);
  });

  it("el cobrador ve los pedidos y puede contactar al cliente, pero no decide", async () => {
    mockServer({
      "GET /auth/me": { body: { user: collector } },
      "GET /loan-requests": { body: { requests: [request] } },
    });
    renderAt("/pedidos");

    expect(await screen.findByRole("link", { name: "WhatsApp" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Aprobar" })).not.toBeInTheDocument();
    expect(screen.getByText(/Solo el dueño aprueba o rechaza/)).toBeInTheDocument();
  });
});

describe("nuevo préstamo desde un pedido", () => {
  it("abre el formulario con el monto, las cuotas y la frecuencia que pidió el cliente", async () => {
    mockServer({
      "GET /auth/me": { body: { user: owner } },
      "GET /borrowers": { body: { borrowers: [] } },
      "POST /loans/simulate": { status: 422, body: { error: { code: "VALIDATION", message: "x" } } },
    });
    renderAt(`/prestamos/nuevo?cliente=${request.borrowerId}&monto=8000.00&cuotas=6&frecuencia=WEEKLY`);

    expect(await screen.findByDisplayValue("8000.00")).toBeInTheDocument();
    expect(screen.getByDisplayValue("6")).toBeInTheDocument();
  });
});
