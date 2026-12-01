import type { ReconciliationView } from "@app/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decodeBankCsv } from "./pages/ReconciliationPage";
import { collector, mockServer, owner, renderAt } from "./test-utils";

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => vi.unstubAllGlobals());

const target = (id: string, borrowerName: string, amountCents: number, date: string) => ({ id, loanId: "11111111-1111-4111-8111-111111111111", loanCode: "PR-0001", borrowerName, amountCents, date, reference: null });

const result: ReconciliationView = {
  periodFrom: "2026-12-03",
  periodTo: "2026-12-08",
  summary: { creditLines: 4, creditCents: 450_000, registered: 1, reported: 1, unexplained: 1, unexplainedCents: 33_300, ambiguous: 1, missingInBank: 1, debitsIgnored: 2 },
  lines: [
    { row: 4, date: "2026-12-03", description: "TRANSF MARIA", amountCents: 275_000, kind: "REPORTED", reasons: ["Mismo monto", "La referencia aparece en la descripción del banco"], target: target("rep-1", "María Fernanda López", 275_000, "2026-12-02"), candidates: [] },
    { row: 5, date: "2026-12-04", description: "DEPOSITO CAJA", amountCents: 100_000, kind: "REGISTERED", reasons: ["Mismo monto", "Misma fecha"], target: target("pay-1", "Carlos Reyes", 100_000, "2026-12-04"), candidates: [] },
    { row: 6, date: "2026-12-05", description: "TRANSF DESCONOCIDA", amountCents: 33_300, kind: "UNEXPLAINED", reasons: [], target: null, candidates: [] },
    { row: 7, date: "2026-12-08", description: "TRANSF DOBLE", amountCents: 42_000, kind: "AMBIGUOUS", reasons: ["Hay más de un pago posible"], target: null, candidates: [{ ...target("rep-2", "Ana Mejía", 42_000, "2026-12-08"), source: "REPORTED" }, { ...target("rep-3", "Luis Ordóñez", 42_000, "2026-12-08"), source: "REPORTED" }] },
  ],
  missingInBank: [target("pay-9", "Pedro Zelaya", 80_000, "2026-12-06")],
  skipped: [{ row: 12, reason: "no tiene una fecha válida" }],
};

const csvFile = (content = "Fecha,Descripción,Crédito\n03/12/2026,TRANSF,2750.00\n") => new File([content], "diciembre.csv", { type: "text/csv" });

describe("conciliación bancaria (pantalla)", () => {
  it("sube el CSV, muestra el resumen y cada entrada con su resultado", async () => {
    const user = userEvent.setup();
    const server = mockServer({ "GET /auth/me": { body: { user: owner } }, "POST /reconciliation": { body: { reconciliation: result } } });
    renderAt("/conciliacion");

    await user.upload(await screen.findByLabelText("Estado de cuenta del banco (CSV)"), csvFile());

    await waitFor(() => expect(server.last("POST", "/reconciliation")).toBeDefined());
    expect(server.last("POST", "/reconciliation")!.body).toEqual({ csv: "Fecha,Descripción,Crédito\n03/12/2026,TRANSF,2750.00\n" });
    expect(await screen.findByText("TRANSF MARIA")).toBeInTheDocument();
    expect(screen.getByText("Aviso por aprobar")).toBeInTheDocument();
    expect(screen.getByText("Ya registrado")).toBeInTheDocument();
    // «Sin explicar» es también el título de una cifra del resumen: se comprueba en la fila de la entrada.
    expect(within(screen.getByText("TRANSF DESCONOCIDA").closest("tr")!).getByText("Sin explicar")).toBeInTheDocument();
    expect(screen.getByText("Dudoso")).toBeInTheDocument();
    expect(screen.getByText("La referencia aparece en la descripción del banco", { exact: false })).toBeInTheDocument();
    expect(screen.getByText(/Ningún pago ni aviso coincide/)).toBeInTheDocument();
    expect(screen.getByText("Pagos registrados que no aparecen en el banco")).toBeInTheDocument();
    expect(screen.getByText(/Pedro Zelaya/)).toBeInTheDocument();
    expect(screen.getByText(/la fila 12: no tiene una fecha válida/)).toBeInTheDocument();
    // En la entrada dudosa se listan las dos posibilidades para que la persona decida.
    const doubtful = screen.getByText("TRANSF DOBLE").closest("tr")!;
    expect(within(doubtful).getByText(/Ana Mejía/)).toBeInTheDocument();
    expect(within(doubtful).getByText(/Luis Ordóñez/)).toBeInTheDocument();
  });

  it("aprobar un aviso usa el flujo de siempre y vuelve a comparar el mismo archivo", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      "GET /auth/me": { body: { user: owner } },
      "POST /reconciliation": { body: { reconciliation: result } },
      "POST /payment-reports/rep-1/decision": { body: { report: {} } },
    });
    renderAt("/conciliacion");
    await user.upload(await screen.findByLabelText("Estado de cuenta del banco (CSV)"), csvFile());
    const row = (await screen.findByText("TRANSF MARIA")).closest("tr")!;

    await user.click(within(row).getByRole("button", { name: "Aprobar pago" }));

    await waitFor(() => expect(server.last("POST", "/payment-reports/rep-1/decision")).toBeDefined());
    expect(server.last("POST", "/payment-reports/rep-1/decision")!.body).toEqual({ decision: "APPROVE" });
    await waitFor(() => expect(server.calls.filter((call) => call.method === "POST" && call.path === "/reconciliation").length).toBe(2));
  });

  it("un archivo que el servidor no entiende se explica en español y no muestra resultados", async () => {
    const user = userEvent.setup();
    mockServer({
      "GET /auth/me": { body: { user: owner } },
      "POST /reconciliation": { status: 422, body: { error: { code: "VALIDATION", message: "No encontré la fila de títulos. El archivo debe tener columnas como Fecha, Descripción y Crédito/Débito (o Monto)." } } },
    });
    renderAt("/conciliacion");

    await user.upload(await screen.findByLabelText("Estado de cuenta del banco (CSV)"), csvFile("nombre,edad\nAna,30"));

    expect(await screen.findByText(/No encontré la fila de títulos/)).toBeInTheDocument();
    expect(screen.queryByText("Entradas de dinero del banco")).not.toBeInTheDocument();
  });

  it("un archivo demasiado grande ni se envía", async () => {
    const user = userEvent.setup();
    const server = mockServer({ "GET /auth/me": { body: { user: owner } } });
    renderAt("/conciliacion");

    await user.upload(await screen.findByLabelText("Estado de cuenta del banco (CSV)"), csvFile("a".repeat(400_001)));

    expect(await screen.findByText(/demasiado grande/)).toBeInTheDocument();
    expect(server.last("POST", "/reconciliation")).toBeUndefined();
  });

  it("el cobrador no ve la conciliación en el menú", async () => {
    mockServer({ "GET /auth/me": { body: { user: collector } }, "GET /dashboard": { status: 403, body: { error: { code: "FORBIDDEN", message: "No tienes permiso" } } } });
    renderAt("/clientes");

    await screen.findByText("Clientes", { selector: "h1, h2" }).catch(() => undefined);
    expect(screen.queryByRole("link", { name: "Conciliación" })).not.toBeInTheDocument();
  });
});

describe("decodeBankCsv", () => {
  it("lee UTF-8 tal cual y recupera los archivos en Windows-1252 con tildes", () => {
    const utf8 = new TextEncoder().encode("Crédito");
    // «Crédito» en Windows-1252: la é es el byte 0xE9.
    const latin = Uint8Array.from([0x43, 0x72, 0xe9, 0x64, 0x69, 0x74, 0x6f]);

    expect(decodeBankCsv(utf8)).toBe("Crédito");
    expect(decodeBankCsv(latin)).toBe("Crédito");
  });
});
