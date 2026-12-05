import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { client, collector, loanDetail, mockServer, owner, renderAt } from "./test-utils";

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => vi.unstubAllGlobals());

const report = {
  id: "77777777-7777-4777-8777-777777777777",
  loanId: loanDetail.id,
  loanCode: "PR-0001",
  borrowerName: "María Fernanda López",
  amountCents: 275_000,
  method: "TRANSFER",
  reference: "BAC-123",
  paidOn: "2026-12-15",
  note: "Pagué por el banco",
  status: "PENDING",
  decisionNote: null,
  decidedOn: null,
  createdOn: "2026-12-16",
};

describe("portal del cliente: reportar un pago", () => {
  it("el cliente avisa su pago con el monto en centavos exactos y ve el estado", async () => {
    const server = mockServer({
      "GET /auth/me": { body: { user: client } },
      [`GET /portal/loans/${loanDetail.id}`]: { body: { loan: loanDetail } },
      "GET /portal/payment-reports": { body: { reports: [{ ...report, status: "REJECTED", decisionNote: "No veo ese depósito" }] } },
      "POST /portal/payment-reports": { status: 201, body: { report } },
    });
    renderAt(`/portal/prestamos/${loanDetail.id}`);
    const user = userEvent.setup();

    expect(await screen.findByText("Pagos que avisaste")).toBeInTheDocument();
    expect(screen.getByText("No veo ese depósito")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Reportar un pago" }));
    const amount = screen.getByLabelText("¿Cuánto pagaste?");
    await user.clear(amount);
    await user.type(amount, "2,750.00");
    await user.type(screen.getByLabelText("Número de referencia"), "BAC-123");
    await user.click(screen.getByRole("button", { name: "Avisar mi pago" }));

    await waitFor(() => expect(server.last("POST", "/portal/payment-reports")).toBeDefined());
    expect(server.last("POST", "/portal/payment-reports")!.body).toMatchObject({ loanId: loanDetail.id, amountCents: 275_000, method: "TRANSFER", reference: "BAC-123" });
  });

  it("muestra el error del servidor, por ejemplo cuando ya hay reportes pendientes", async () => {
    mockServer({
      "GET /auth/me": { body: { user: client } },
      [`GET /portal/loans/${loanDetail.id}`]: { body: { loan: loanDetail } },
      "GET /portal/payment-reports": { body: { reports: [] } },
      "POST /portal/payment-reports": { status: 409, body: { error: { code: "CONFLICT", message: "Ya tienes pagos reportados esperando revisión en este préstamo." } } },
    });
    renderAt(`/portal/prestamos/${loanDetail.id}`);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Reportar un pago" }));
    await user.click(screen.getByRole("button", { name: "Avisar mi pago" }));

    expect(await screen.findByText(/esperando revisión/)).toBeInTheDocument();
  });
});

describe("pagos reportados (personal)", () => {
  it("aprobar envía la decisión; rechazar sin motivo muestra el error del servidor", async () => {
    const server = mockServer({
      "GET /auth/me": { body: { user: collector } },
      "GET /payment-reports": { body: { reports: [report] } },
      [`POST /payment-reports/${report.id}/decision`]: (call) =>
        (call.body as { decision: string }).decision === "REJECT"
          ? { status: 422, body: { error: { code: "VALIDATION", message: "Rechazar un pago reportado requiere un motivo de al menos 5 caracteres" } } }
          : { body: { report: { ...report, status: "APPROVED" } } },
    });
    renderAt("/pagos-reportados");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "María Fernanda López" }));
    expect(screen.getByText(/confirma que el dinero de verdad llegó/)).toBeInTheDocument();
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Rechazar" }));
    expect(await screen.findByText(/requiere un motivo/)).toBeInTheDocument();

    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Aprobar y registrar el pago" }));
    await waitFor(() => expect(server.last("POST", `/payment-reports/${report.id}/decision`)!.body).toMatchObject({ decision: "APPROVE" }));
  });

  it("sin pagos por revisar lo dice con claridad", async () => {
    mockServer({ "GET /auth/me": { body: { user: collector } }, "GET /payment-reports": { body: { reports: [] } } });
    renderAt("/pagos-reportados");

    expect(await screen.findByText("No hay pagos por revisar")).toBeInTheDocument();
  });
});

describe("cuentas", () => {
  it("cambiar la contraseña exige que la nueva se repita igual y envía las dos claves", async () => {
    const server = mockServer({
      "GET /auth/me": { body: { user: owner } },
      "GET /dashboard": { status: 403, body: { error: { code: "FORBIDDEN", message: "x" } } },
      "POST /auth/change-password": { body: { ok: true } },
    });
    renderAt("/clientes");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: /^Cuenta de / }));
    await user.click(screen.getByRole("menuitem", { name: "Cambiar contraseña" }));
    await user.type(screen.getByLabelText("Contraseña actual"), "la-clave-actual-1");
    await user.type(screen.getByLabelText("Contraseña nueva"), "una-clave-nueva-456");
    await user.type(screen.getByLabelText("Repite la contraseña nueva"), "otra-distinta-999");
    expect(screen.getByText("No coincide")).toBeInTheDocument();
    const buttons = screen.getAllByRole("button", { name: "Cambiar contraseña" });
    expect(buttons.at(-1)).toBeDisabled();
    await user.clear(screen.getByLabelText("Repite la contraseña nueva"));
    await user.type(screen.getByLabelText("Repite la contraseña nueva"), "una-clave-nueva-456");
    await user.click(screen.getAllByRole("button", { name: "Cambiar contraseña" }).at(-1)!);

    await waitFor(() => expect(server.last("POST", "/auth/change-password")).toBeDefined());
    expect(server.last("POST", "/auth/change-password")!.body).toEqual({ currentPassword: "la-clave-actual-1", newPassword: "una-clave-nueva-456" });
  });

  it("dar acceso al portal muestra la contraseña provisional una sola vez", async () => {
    const BORROWER_ID = "22222222-2222-4222-8222-222222222222";
    const borrower = { id: BORROWER_ID, fullName: "María Fernanda López", nationalIdMasked: "****-****-12345", phone: "99887766", address: null, status: "ACTIVE", privacyConsentOn: "2026-11-27", createdOn: "2026-11-27" };
    mockServer({
      "GET /auth/me": { body: { user: owner } },
      [`GET /borrowers/${BORROWER_ID}`]: { body: { borrower } },
      "GET /loans": { body: { loans: [] } },
      [`POST /borrowers/${BORROWER_ID}/portal-access`]: { status: 201, body: { login: "99887766", temporaryPassword: "Zx81kQp3LwT" } },
    });
    renderAt(`/clientes/${BORROWER_ID}`);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Dar acceso al portal" }));
    await user.click(screen.getByRole("button", { name: "Crear acceso" }));

    expect(await screen.findByText("Zx81kQp3LwT")).toBeInTheDocument();
    expect(screen.getByText(/no se vuelve a mostrar/)).toBeInTheDocument();
    expect(within(screen.getByRole("dialog")).getByText("99887766")).toBeInTheDocument();
  });
});
