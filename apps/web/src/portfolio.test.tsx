import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { collector, loanSummary, mockServer, owner, renderAt } from "./test-utils";

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => vi.unstubAllGlobals());

const ANA = "33333333-3333-4333-8333-333333333333";
const BETO = "44444444-4444-4444-8444-444444444444";
const MARIA = "22222222-2222-4222-8222-222222222222";
const PEDRO = "55555555-5555-4555-8555-555555555555";
const person = (id: string, fullName: string, extra: object = {}) => ({ id, fullName, role: "COLLECTOR", email: `${fullName.toLowerCase()}@ejemplo.com`, phone: null, permissions: [], twoFactor: false, status: "ACTIVE", ...extra });
const team = [{ ...owner, twoFactor: false, status: "ACTIVE" }, person(ANA, "Ana"), person(BETO, "Beto"), person("66666666-6666-4666-8666-666666666666", "Carla", { status: "DISABLED" })];
const borrowerOf = (id: string, fullName: string, collectorId: string | null) => ({ id, fullName, nationalIdMasked: "****-****-12345", phone: "99887766", address: null, status: "ACTIVE", privacyConsentOn: "2026-11-27", createdOn: "2026-11-27", collectorId });
const maria = borrowerOf(MARIA, "María López", ANA);
const pedro = borrowerOf(PEDRO, "Pedro Pérez", null);
const ownerHome = { "GET /auth/me": { body: { user: owner } }, "GET /users": { body: { users: team } }, "GET /notifications": { body: { notifications: [], unread: 0 } } };

describe("Clientes: asignar a un cobrador", () => {
  it("el dueño ve a quién cobra cada cliente, filtra por cartera y asigna varios de una vez", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      ...ownerHome,
      "GET /borrowers": (call) => ({ body: { borrowers: call.query?.includes("collector=none") ? [pedro] : [maria, pedro], page: { total: 2, limit: 25, offset: 0 } } }),
      "POST /borrowers/assign": { body: { assigned: 2 } },
    });
    renderAt("/clientes");

    const row = (await screen.findByText("María López")).closest("tr")!;
    expect(within(row).getByText("Ana")).toBeInTheDocument();
    expect(within(screen.getByText("Pedro Pérez").closest("tr")!).getByText("Sin cobrador")).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Cartera"), "none");
    await waitFor(() => expect(server.calls.some((call) => call.path === "/borrowers" && call.query?.includes("collector=none"))).toBe(true));
    expect(screen.getByRole("option", { name: "De Ana" })).toBeInTheDocument();
    // Una persona inactiva no se ofrece como cobrador.
    expect(screen.queryByRole("option", { name: "De Carla" })).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Cartera"), "");

    await user.click(await screen.findByRole("checkbox", { name: "Elegir todos los de esta página" }));
    expect(await screen.findByText("2 clientes elegidos.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Asignar a un cobrador" }));
    const dialog = await screen.findByRole("dialog");
    await user.selectOptions(within(dialog).getByLabelText("Cobrador"), BETO);
    await user.click(within(dialog).getByRole("button", { name: "Guardar" }));

    await waitFor(() => expect(server.last("POST", "/borrowers/assign")?.body).toEqual({ borrowerIds: [MARIA, PEDRO], collectorId: BETO }));
    await waitFor(() => expect(screen.queryByText("2 clientes elegidos.")).not.toBeInTheDocument());
  });

  it("también se pueden dejar sin cobrador", async () => {
    const user = userEvent.setup();
    const server = mockServer({ ...ownerHome, "GET /borrowers": { body: { borrowers: [maria], page: { total: 1, limit: 25, offset: 0 } } }, "POST /borrowers/assign": { body: { assigned: 1 } } });
    renderAt("/clientes");
    await user.click(await screen.findByRole("checkbox", { name: "Elegir a María López" }));
    await user.click(screen.getByRole("button", { name: "Asignar a un cobrador" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByLabelText("Cobrador")).toHaveValue("");
    await user.click(within(dialog).getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(server.last("POST", "/borrowers/assign")?.body).toEqual({ borrowerIds: [MARIA], collectorId: null }));
  });

  it("el cobrador ve «su cartera»: sin filtros ni casillas, y un mensaje claro si todavía no tiene clientes", async () => {
    const user = userEvent.setup();
    mockServer({
      "GET /auth/me": { body: { user: collector } },
      "GET /notifications": { body: { notifications: [], unread: 0 } },
      "GET /borrowers": { body: { borrowers: [], page: { total: 0, limit: 25, offset: 0 } } },
    });
    renderAt("/clientes");
    expect(await screen.findByText("Aún no tienes clientes asignados")).toBeInTheDocument();
    expect(screen.getByText(/Tu cartera/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Cartera")).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "Cobrador" })).not.toBeInTheDocument();
    // Registrar un cliente sigue permitido: nace en su cartera.
    expect(screen.getByRole("button", { name: "Nuevo cliente" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Nuevo cliente" }));
  });

  it("el cobrador no pide la lista del equipo (solo el dueño la tiene)", async () => {
    const server = mockServer({
      "GET /auth/me": { body: { user: collector } },
      "GET /notifications": { body: { notifications: [], unread: 0 } },
      "GET /borrowers": { body: { borrowers: [maria], page: { total: 1, limit: 25, offset: 0 } } },
    });
    renderAt("/clientes");
    await screen.findByText("María López");
    expect(server.calls.some((call) => call.path === "/users")).toBe(false);
  });
});

describe("la ficha del cliente", () => {
  it("el dueño ve el cobrador y lo cambia", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      ...ownerHome,
      [`GET /borrowers/${MARIA}`]: { body: { borrower: maria } },
      "GET /loans": { body: { loans: [] } },
      "POST /borrowers/assign": { body: { assigned: 1 } },
    });
    renderAt(`/clientes/${MARIA}`);
    const row = (await screen.findByText("Cobrador")).closest("dt")!.nextElementSibling as HTMLElement;
    expect(within(row).getByText("Ana")).toBeInTheDocument();
    await user.click(within(row).getByRole("button", { name: "Cambiar" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByLabelText("Cobrador")).toHaveValue(ANA);
    await user.selectOptions(within(dialog).getByLabelText("Cobrador"), BETO);
    await user.click(within(dialog).getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(server.last("POST", "/borrowers/assign")?.body).toEqual({ borrowerIds: [MARIA], collectorId: BETO }));
  });

  it("el cobrador no ve ese dato ni puede cambiarlo", async () => {
    mockServer({
      "GET /auth/me": { body: { user: collector } },
      "GET /notifications": { body: { notifications: [], unread: 0 } },
      [`GET /borrowers/${MARIA}`]: { body: { borrower: maria } },
      "GET /loans": { body: { loans: [] } },
    });
    renderAt(`/clientes/${MARIA}`);
    await screen.findByText("Datos del cliente");
    expect(screen.queryByText("Cobrador", { selector: "dt" })).not.toBeInTheDocument();
  });
});

describe("Equipo: pasar la cartera de un cobrador a otro", () => {
  const results = (rows: object[]) => ({ body: { results: { month: "2026-12", rows } } });
  const row = (collectorId: string | null, collectorName: string, borrowers: number) => ({ collectorId, collectorName, active: true, borrowers, activeLoans: borrowers, outstandingCents: 0, overdueLoans: 0, overdueCents: 0, collectedCents: 0 });

  it("cada cobrador muestra cuántos clientes tiene y el dueño pasa su cartera a otro", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      ...ownerHome,
      "GET /collectors/results": results([row(ANA, "Ana", 3), row(BETO, "Beto", 0), row(null, "Sin cobrador", 2)]),
      [`POST /collectors/${ANA}/reassign`]: { body: { moved: 3 } },
    });
    renderAt("/usuarios");

    const anaRow = (await screen.findByText("Ana")).closest("tr")!;
    expect(await within(anaRow).findByText("3 clientes")).toBeInTheDocument();
    expect(within((await screen.findByText("Beto")).closest("tr")!).queryByRole("button", { name: "Pasar su cartera" })).not.toBeInTheDocument();
    await user.click(within(anaRow).getByRole("button", { name: "Pasar su cartera" }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("3")).toBeInTheDocument();
    // No se ofrece pasarla a sí misma, ni a alguien inactivo.
    expect(within(dialog).queryByRole("option", { name: "Ana" })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole("option", { name: "Carla" })).not.toBeInTheDocument();
    await user.selectOptions(within(dialog).getByLabelText("Nuevo cobrador"), BETO);
    await user.click(within(dialog).getByRole("button", { name: "Pasar la cartera" }));
    await waitFor(() => expect(server.last("POST", `/collectors/${ANA}/reassign`)?.body).toEqual({ toCollectorId: BETO }));
  });
});

describe("Cobranza: resultados por cobrador", () => {
  const rows = [
    { collectorId: ANA, collectorName: "Ana", active: true, borrowers: 3, activeLoans: 3, outstandingCents: 900_000, overdueLoans: 2, overdueCents: 250_000, collectedCents: 400_000 },
    { collectorId: null, collectorName: "Sin cobrador", active: true, borrowers: 1, activeLoans: 1, outstandingCents: 100_000, overdueLoans: 0, overdueCents: 0, collectedCents: 0 },
  ];

  it("el dueño ve lo que logra cada cartera y puede cambiar de mes", async () => {
    const server = mockServer({
      ...ownerHome,
      "GET /loans": { body: { loans: [], page: { total: 0, limit: 25, offset: 0 } } },
      "GET /contacts": { body: { contacts: [] } },
      "GET /borrowers": { body: { borrowers: [], page: { total: 0, limit: 200, offset: 0 } } },
      "GET /collectors/results": (call) => ({ body: { results: { month: call.query?.replace("month=", "") ?? "", rows } } }),
    });
    renderAt("/cobranza");

    const card = (await screen.findByText("Resultados por cobrador")).closest(".card") as HTMLElement;
    const ana = (await within(card).findByText("Ana")).closest("tr")!;
    expect(within(ana).getAllByRole("cell").map((cell) => cell.textContent)).toEqual(expect.arrayContaining(["3", "2"]));
    expect(within(card).getByText("Sin cobrador")).toBeInTheDocument();

    const month = within(card).getByLabelText("Mes");
    fireEvent.change(month, { target: { value: "2026-11" } });
    await waitFor(() => expect(server.calls.some((call) => call.path === "/collectors/results" && call.query === "month=2026-11")).toBe(true));
  });

  it("el cobrador no ve los resultados de los demás", async () => {
    mockServer({
      "GET /auth/me": { body: { user: collector } },
      "GET /notifications": { body: { notifications: [], unread: 0 } },
      "GET /loans": { body: { loans: [loanSummary] } },
      "GET /contacts": { body: { contacts: [] } },
      "GET /borrowers": { body: { borrowers: [], page: { total: 0, limit: 200, offset: 0 } } },
    });
    renderAt("/cobranza");
    expect(await screen.findByText(/Los préstamos atrasados de tu cartera/)).toBeInTheDocument();
    expect(screen.queryByText("Resultados por cobrador")).not.toBeInTheDocument();
  });
});

describe("al entrar", () => {
  it("el cobrador empieza por su ruta de hoy, no por el tablero del negocio", async () => {
    mockServer({
      "GET /auth/me": { body: { user: collector } },
      "GET /notifications": { body: { notifications: [], unread: 0 } },
      "GET /route/today": { body: { stops: [] } },
    });
    renderAt("/");
    expect(await screen.findByRole("heading", { name: /ruta/i })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Tablero" })).not.toBeInTheDocument();
  });
});
