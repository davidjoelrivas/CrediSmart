import type { PaymentAccountView } from "@app/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { client, loanDetail, mockServer, owner, renderAt } from "./test-utils";

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => vi.unstubAllGlobals());

const account: PaymentAccountView = {
  id: "44444444-4444-4444-8444-444444444444",
  bankName: "Banco Atlántida",
  holderName: "Mauricio Mejía",
  accountNumber: "1234-5678",
  accountType: "SAVINGS",
  active: true,
};

describe("cuentas para recibir pagos (dueño)", () => {
  it("lista las cuentas y permite agregar una nueva", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      "GET /auth/me": { body: { user: owner } },
      "GET /users": { body: { users: [] } },
      "GET /payment-accounts": { body: { accounts: [account] } },
      "POST /payment-accounts": { status: 201, body: { account: { ...account, id: "55555555-5555-4555-8555-555555555555", bankName: "Tigo Money" } } },
    });
    renderAt("/usuarios");

    expect(await screen.findByText("Banco Atlántida")).toBeInTheDocument();
    expect(screen.getByText("Visible al cliente")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Agregar cuenta" }));
    const dialog = await screen.findByRole("dialog");
    const save = within(dialog).getByRole("button", { name: "Guardar cuenta" });
    expect(save).toBeDisabled();
    await user.type(within(dialog).getByLabelText(/Banco o billetera/), "Tigo Money");
    await user.type(within(dialog).getByLabelText("Nombre del titular"), "Mauricio Mejía");
    await user.type(within(dialog).getByLabelText(/Número de cuenta/), "9988-7766");
    await user.selectOptions(within(dialog).getByLabelText("Tipo"), "WALLET");
    await user.click(save);

    await waitFor(() => expect(server.last("POST", "/payment-accounts")).toBeDefined());
    expect(server.last("POST", "/payment-accounts")!.body).toEqual({ bankName: "Tigo Money", holderName: "Mauricio Mejía", accountNumber: "9988-7766", accountType: "WALLET" });
  });

  it("desactiva una cuenta", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      "GET /auth/me": { body: { user: owner } },
      "GET /users": { body: { users: [] } },
      "GET /payment-accounts": { body: { accounts: [account] } },
      [`DELETE /payment-accounts/${account.id}`]: { status: 204, body: null },
    });
    renderAt("/usuarios");

    await user.click(await screen.findByRole("button", { name: "Desactivar" }));

    await waitFor(() => expect(server.last("DELETE", `/payment-accounts/${account.id}`)).toBeDefined());
  });
});

describe("portal del cliente: dónde pagar, recibo y contrato", () => {
  it("muestra las cuentas del prestamista, el enlace al recibo y al contrato", async () => {
    mockServer({
      "GET /auth/me": { body: { user: client } },
      [`GET /portal/loans/${loanDetail.id}`]: { body: { loan: loanDetail } },
      "GET /portal/payment-reports": { body: { reports: [] } },
      "GET /portal/payment-accounts": { body: { accounts: [account] } },
    });
    renderAt(`/portal/prestamos/${loanDetail.id}`);

    expect(await screen.findByText("Dónde pagar")).toBeInTheDocument();
    expect(screen.getByText("1234-5678")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copiar" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Descargar contrato" })).toHaveAttribute("href", `/api/v1/portal/loans/${loanDetail.id}/contract.pdf`);
    const receipt = screen.getByRole("link", { name: "REC-000001" });
    expect(receipt.getAttribute("href")).toMatch(/^\/api\/v1\/portal\/payments\/.+\/receipt\.pdf$/);
  });

  it("no muestra la tarjeta si el prestamista aún no registró cuentas", async () => {
    mockServer({
      "GET /auth/me": { body: { user: client } },
      [`GET /portal/loans/${loanDetail.id}`]: { body: { loan: loanDetail } },
      "GET /portal/payment-reports": { body: { reports: [] } },
      "GET /portal/payment-accounts": { body: { accounts: [] } },
    });
    renderAt(`/portal/prestamos/${loanDetail.id}`);

    expect(await screen.findByText("Tus cuotas")).toBeInTheDocument();
    expect(screen.queryByText("Dónde pagar")).not.toBeInTheDocument();
  });
});
