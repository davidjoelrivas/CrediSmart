import type { BorrowerReferenceView, GuarantorView } from "@app/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { collector, loanDetail, loanSummary, mockServer, owner, renderAt } from "./test-utils";

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => vi.unstubAllGlobals());

const BORROWER_ID = loanSummary.borrowerId;
const borrower = { id: BORROWER_ID, fullName: "María Fernanda López", nationalIdMasked: "****-****-12345", phone: "99887766", address: null, status: "ACTIVE", privacyConsentOn: "2026-12-01", createdOn: "2026-12-01" };
const reference: BorrowerReferenceView = { id: "66666666-6666-4666-8666-666666666666", fullName: "Rosa Elena Pineda", phone: "99112233", relationship: "Hermana" };
const guarantor: GuarantorView = {
  id: "77777777-7777-4777-8777-777777777777",
  loanId: loanDetail.id,
  fullName: "Julio César Banegas",
  nationalIdMasked: "****-****-00123",
  phone: "99551122",
  address: null,
  relationship: "Tío",
};

describe("referencias personales del cliente", () => {
  it("lista las referencias y permite agregar una nueva", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      "GET /auth/me": { body: { user: collector } },
      [`GET /borrowers/${BORROWER_ID}`]: { body: { borrower } },
      "GET /loans": { body: { loans: [] } },
      [`GET /borrowers/${BORROWER_ID}/references`]: { body: { references: [reference] } },
      [`POST /borrowers/${BORROWER_ID}/references`]: { status: 201, body: { reference } },
    });
    renderAt(`/clientes/${BORROWER_ID}`);

    expect(await screen.findByText("Rosa Elena Pineda")).toBeInTheDocument();
    expect(screen.getByText("Hermana")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Agregar referencia" }));
    const dialog = await screen.findByRole("dialog");
    const save = within(dialog).getByRole("button", { name: "Guardar referencia" });
    expect(save).toBeDisabled();
    await user.type(within(dialog).getByLabelText("Nombre completo"), "Pedro Luna Mejía");
    await user.type(within(dialog).getByLabelText("Teléfono"), "9988-7700");
    await user.click(save);

    await waitFor(() => expect(server.last("POST", `/borrowers/${BORROWER_ID}/references`)).toBeDefined());
    expect(server.last("POST", `/borrowers/${BORROWER_ID}/references`)!.body).toEqual({ fullName: "Pedro Luna Mejía", phone: "9988-7700", relationship: undefined });
  });

  it("sin permiso de escritura no aparece el botón de agregar", async () => {
    const accountant = { ...collector, role: "ACCOUNTANT" as const, permissions: ["borrowers:read", "loans:read"] };
    mockServer({
      "GET /auth/me": { body: { user: accountant } },
      [`GET /borrowers/${BORROWER_ID}`]: { body: { borrower } },
      "GET /loans": { body: { loans: [] } },
      [`GET /borrowers/${BORROWER_ID}/references`]: { body: { references: [] } },
    });
    renderAt(`/clientes/${BORROWER_ID}`);

    expect(await screen.findByText("Sin referencias todavía")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Agregar referencia" })).not.toBeInTheDocument();
  });
});

describe("fiador del préstamo", () => {
  const pending = { ...loanDetail, status: "PENDING_SIGNATURE" as const };

  it("el dueño registra al fiador con su DNI", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      "GET /auth/me": { body: { user: owner } },
      [`GET /loans/${pending.id}`]: { body: { loan: pending } },
      [`GET /loans/${pending.id}/guarantor`]: { body: { guarantor: null } },
      [`PUT /loans/${pending.id}/guarantor`]: { body: { guarantor } },
    });
    renderAt(`/prestamos/${pending.id}`);

    expect(await screen.findByText("Sin fiador")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Agregar fiador" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Nombre completo"), "Julio César Banegas");
    await user.type(within(dialog).getByLabelText(/DNI del fiador/), "0501-1980-00123");
    await user.type(within(dialog).getByLabelText("Teléfono"), "9955-1122");
    await user.click(within(dialog).getByRole("button", { name: "Guardar fiador" }));

    await waitFor(() => expect(server.last("PUT", `/loans/${pending.id}/guarantor`)).toBeDefined());
    expect(server.last("PUT", `/loans/${pending.id}/guarantor`)!.body).toMatchObject({ fullName: "Julio César Banegas", nationalId: "0501-1980-00123", phone: "9955-1122" });
  });

  it("muestra al fiador con el DNI enmascarado", async () => {
    mockServer({
      "GET /auth/me": { body: { user: owner } },
      [`GET /loans/${pending.id}`]: { body: { loan: pending } },
      [`GET /loans/${pending.id}/guarantor`]: { body: { guarantor } },
    });
    renderAt(`/prestamos/${pending.id}`);

    expect(await screen.findByText("Julio César Banegas")).toBeInTheDocument();
    expect(screen.getByText("****-****-00123")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cambiar fiador" })).toBeInTheDocument();
  });
});
