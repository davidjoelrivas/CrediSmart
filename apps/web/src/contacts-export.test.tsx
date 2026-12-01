import type { ContactView } from "@app/contracts";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { collector, loanDetail, loanSummary, mockServer, owner, renderAt } from "./test-utils";

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => vi.unstubAllGlobals());

const overdueLoan = { ...loanSummary, daysOverdue: 12, outstandingCents: 825_000 };
const borrower = { id: loanSummary.borrowerId, fullName: "María Fernanda López", nationalIdMasked: "****-****-12345", phone: "99887766", address: null, status: "ACTIVE", privacyConsentOn: "2026-12-01", createdOn: "2026-12-01" };

const contact: ContactView = {
  id: "33333333-3333-4333-8333-333333333333",
  loanId: loanSummary.id,
  loanCode: "PR-0001",
  borrowerName: "María Fernanda López",
  channel: "CALL",
  outcome: "PROMISED",
  note: "Cobra el viernes",
  promisedOn: "2026-12-24",
  promisedAmountCents: 275_000,
  promiseStatus: "BROKEN",
  createdOn: "2026-12-18",
};

describe("cobranza con registro de contactos", () => {
  it("muestra el último contacto y el estado de la promesa de cada préstamo atrasado", async () => {
    mockServer({
      "GET /auth/me": { body: { user: collector } },
      "GET /loans": { body: { loans: [overdueLoan] } },
      "GET /borrowers": { body: { borrowers: [borrower] } },
      "GET /contacts": { body: { contacts: [contact] } },
    });
    renderAt("/cobranza");

    expect(await screen.findByText("Prometió pagar")).toBeInTheDocument();
    expect(screen.getByText("Promesa incumplida")).toBeInTheDocument();
    expect(screen.getByText(/Llamada/)).toBeInTheDocument();
  });

  it("dice 'Sin contactar' cuando nadie ha llamado todavía", async () => {
    mockServer({
      "GET /auth/me": { body: { user: collector } },
      "GET /loans": { body: { loans: [overdueLoan] } },
      "GET /borrowers": { body: { borrowers: [borrower] } },
      "GET /contacts": { body: { contacts: [] } },
    });
    renderAt("/cobranza");

    expect(await screen.findByText("Sin contactar")).toBeInTheDocument();
  });

  it("registra un contacto con promesa: pide fecha y monto y envía todo a la API", async () => {
    const server = mockServer({
      "GET /auth/me": { body: { user: collector } },
      "GET /loans": { body: { loans: [overdueLoan] } },
      "GET /borrowers": { body: { borrowers: [borrower] } },
      "GET /contacts": { body: { contacts: [] } },
      [`POST /loans/${loanSummary.id}/contacts`]: { status: 201, body: { contact } },
    });
    renderAt("/cobranza");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Registrar contacto" }));
    const dialog = await screen.findByRole("dialog");
    await user.selectOptions(within(dialog).getByLabelText("¿Cómo lo contactaste?"), "WHATSAPP");
    await user.selectOptions(within(dialog).getByLabelText("¿Qué pasó?"), "PROMISED");
    const amount = within(dialog).getByLabelText("¿Cuánto dijo que pagará?");
    expect(amount).toHaveValue("2750.00");
    await user.clear(amount);
    await user.type(amount, "1500");
    await user.type(within(dialog).getByLabelText(/Nota/), "Cobra el viernes");
    await user.click(within(dialog).getByRole("button", { name: "Guardar contacto" }));

    expect(await screen.findByText("Contacto registrado.")).toBeInTheDocument();
    const body = server.last("POST", `/loans/${loanSummary.id}/contacts`)!.body as Record<string, unknown>;
    expect(body).toMatchObject({ channel: "WHATSAPP", outcome: "PROMISED", promisedAmountCents: 150_000, note: "Cobra el viernes" });
    expect(body.promisedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("una promesa sin monto válido no se puede guardar", async () => {
    mockServer({
      "GET /auth/me": { body: { user: collector } },
      "GET /loans": { body: { loans: [{ ...overdueLoan, nextDueCents: 0 }] } },
      "GET /borrowers": { body: { borrowers: [borrower] } },
      "GET /contacts": { body: { contacts: [] } },
    });
    renderAt("/cobranza");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Registrar contacto" }));
    const dialog = await screen.findByRole("dialog");
    await user.selectOptions(within(dialog).getByLabelText("¿Qué pasó?"), "PROMISED");

    expect(within(dialog).getByRole("button", { name: "Guardar contacto" })).toBeDisabled();
  });
});

describe("detalle del préstamo", () => {
  it("muestra el historial de contactos del préstamo activo", async () => {
    mockServer({
      "GET /auth/me": { body: { user: owner } },
      [`GET /loans/${loanSummary.id}`]: { body: { loan: loanDetail } },
      [`GET /loans/${loanSummary.id}/contacts`]: { body: { contacts: [contact] } },
    });
    renderAt(`/prestamos/${loanSummary.id}`);

    expect(await screen.findByText("Contactos de cobranza")).toBeInTheDocument();
    expect(await screen.findByText("Cobra el viernes")).toBeInTheDocument();
    expect(screen.getByText("Promesa incumplida")).toBeInTheDocument();
  });
});

describe("exportar datos y aviso de privacidad", () => {
  it("el dueño ve las tres descargas CSV", async () => {
    mockServer({ "GET /auth/me": { body: { user: owner } } });
    renderAt("/exportar");

    expect(await screen.findByRole("heading", { name: "Exportar datos" })).toBeInTheDocument();
    for (const kind of ["clientes", "prestamos", "pagos"]) {
      const link = screen.getAllByRole("link").find((item) => item.getAttribute("href") === `/api/v1/export/${kind}`);
      expect(link, kind).toBeTruthy();
      expect(link).toHaveAttribute("download");
    }
    expect(within(screen.getByRole("navigation", { name: "Principal" })).getByRole("link", { name: "Exportar datos" })).toBeInTheDocument();
  });

  it("el dueño puede descargar la copia completa en JSON y se le explica qué incluye", async () => {
    mockServer({ "GET /auth/me": { body: { user: owner } } });
    renderAt("/exportar");

    const link = await screen.findByRole("link", { name: "Descargar copia completa (JSON)" });
    expect(link).toHaveAttribute("href", "/api/v1/backup");
    expect(link).toHaveAttribute("download");
    expect(screen.getByText(/db:backup/)).toBeInTheDocument();
  });

  it("el cobrador no ve la opción de exportar en el menú", async () => {
    mockServer({ "GET /auth/me": { body: { user: collector } }, "GET /dashboard": { status: 403, body: { error: { code: "FORBIDDEN", message: "x" } } } });
    renderAt("/clientes");

    await screen.findByRole("navigation", { name: "Principal" });
    expect(within(screen.getByRole("navigation", { name: "Principal" })).queryByRole("link", { name: "Exportar datos" })).toBeNull();
  });

  it("el aviso de privacidad es público y explica el cifrado del DNI", async () => {
    mockServer({ "GET /auth/me": { status: 401, body: { error: { code: "UNAUTHENTICATED", message: "x" } } } });
    renderAt("/privacidad");

    expect(await screen.findByRole("heading", { name: "Aviso de privacidad" })).toBeInTheDocument();
    expect(screen.getByText(/Se guarda/)).toBeInTheDocument();
    expect(screen.getByText(/Borrador pendiente de revisión legal/)).toBeInTheDocument();
  });
});
