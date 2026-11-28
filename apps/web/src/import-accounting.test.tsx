import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { collector, mockServer, owner, renderAt } from "./test-utils";
import { templateCsv } from "./lib/portfolio-file";

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => vi.unstubAllGlobals());

const previewOk = {
  dryRun: true,
  imported: false,
  rows: [
    { line: 2, fullName: "María Fernanda López", ok: true, errors: [], borrowerExists: false, principalCents: 1_000_000, paidCents: 275_000, outstandingCents: 825_000, outstandingPrincipalCents: 750_000, status: "ACTIVE", daysOverdue: 0, nextDueDate: "2026-12-15" },
    { line: 3, fullName: "Carlos Alberto Reyes", ok: true, errors: [], borrowerExists: true, principalCents: 500_000, paidCents: 0, outstandingCents: 540_000, outstandingPrincipalCents: 500_000, status: "ACTIVE", daysOverdue: 12, nextDueDate: "2026-11-19" },
  ],
  totals: { loans: 2, newBorrowers: 1, outstandingPrincipalCents: 1_250_000, outstandingCents: 1_365_000, paidCents: 275_000 },
};

const file = () => new File([templateCsv()], "cartera.csv", { type: "text/csv" });

describe("importar cartera", () => {
  it("lee el archivo, revisa sin guardar y luego importa todo junto", async () => {
    const server = mockServer({
      "GET /auth/me": { body: { user: owner } },
      "POST /import/portfolio": (call) => ({ body: (call.body as { dryRun: boolean }).dryRun ? previewOk : { ...previewOk, dryRun: false, imported: true } }),
    });
    renderAt("/importar");
    const user = userEvent.setup();

    await user.upload(await screen.findByLabelText("Archivo CSV"), file());
    await user.click(await screen.findByRole("button", { name: "Revisar 2 préstamos" }));

    expect(await screen.findByText("Capital que sigue prestado")).toBeInTheDocument();
    expect(screen.getByText("Atraso 12 días")).toBeInTheDocument();
    expect(screen.getByText("Cliente ya registrado")).toBeInTheDocument();
    const review = server.last("POST", "/import/portfolio")!.body as { dryRun: boolean; rows: Array<Record<string, unknown>>; lateFee: unknown };
    expect(review.dryRun).toBe(true);
    expect(review.rows[0]).toMatchObject({ principalCents: 1_000_000, payments: [{ date: "2026-11-15", amountCents: 275_000 }] });
    expect(review.lateFee).toEqual({ type: "NONE" });

    await user.click(screen.getByRole("button", { name: "Importar 2 préstamos" }));

    expect(await screen.findByText(/se importaron/)).toBeInTheDocument();
    expect((server.last("POST", "/import/portfolio")!.body as { dryRun: boolean }).dryRun).toBe(false);
    expect(within(screen.getByRole("main")).getByRole("link", { name: "Contabilidad" })).toBeInTheDocument();
  });

  it("si el servidor rechaza filas, muestra el motivo de cada una y no ofrece importar", async () => {
    mockServer({
      "GET /auth/me": { body: { user: owner } },
      "POST /import/portfolio": {
        status: 422,
        body: {
          error: {
            code: "IMPORT_ERRORS",
            message: "1 fila con errores. No se importó nada: corrige el archivo y vuelve a intentar.",
            details: { ...previewOk, rows: [{ ...previewOk.rows[0]!, ok: false, errors: ["Ya existe un préstamo igual para este cliente: ¿ya lo importaste?"] }, previewOk.rows[1]!] },
          },
        },
      },
    });
    renderAt("/importar");
    const user = userEvent.setup();

    await user.upload(await screen.findByLabelText("Archivo CSV"), file());
    await user.click(await screen.findByRole("button", { name: "Revisar 2 préstamos" }));

    expect(await screen.findByText(/ya lo importaste/)).toBeInTheDocument();
    expect(screen.getByText(/No se importó nada/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Importar/ })).not.toBeInTheDocument();
  });

  it("un archivo con filas ilegibles muestra la línea y el problema, y bloquea la importación", async () => {
    mockServer({ "GET /auth/me": { body: { user: owner } } });
    renderAt("/importar");
    const user = userEvent.setup();
    const bad = "nombre;dni;telefono;monto;tasa_porcentaje;periodo_tasa;frecuencia_pago;cuotas;fecha_inicio;metodo_interes;pagos\nAna;0801199012345;;abc;5;mensual;quincenal;4;2026-11-01;;";

    await user.upload(await screen.findByLabelText("Archivo CSV"), new File([bad], "malo.csv", { type: "text/csv" }));

    expect(await screen.findByText(/Línea 2: Monto inválido/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Revisar/ })).not.toBeInTheDocument();
  });

  it("la mora solo se aplica si el dueño la elige, con una advertencia sobre fechas pasadas", async () => {
    const server = mockServer({
      "GET /auth/me": { body: { user: owner } },
      "POST /import/portfolio": { body: previewOk },
    });
    renderAt("/importar");
    const user = userEvent.setup();

    await user.selectOptions(await screen.findByLabelText("Política de mora"), "PERCENT_OF_OVERDUE");
    expect(screen.getByText(/ya pasadas/)).toBeInTheDocument();
    await user.upload(screen.getByLabelText("Archivo CSV"), file());
    await user.click(await screen.findByRole("button", { name: "Revisar 2 préstamos" }));

    await waitFor(() => expect(server.last("POST", "/import/portfolio")).toBeDefined());
    expect(server.last("POST", "/import/portfolio")!.body).toMatchObject({ lateFee: { type: "PERCENT_OF_OVERDUE", rateBp: 500 }, graceDays: 3 });
  });

  it("el cobrador no ve la opción de importar en el menú", async () => {
    mockServer({
      "GET /auth/me": { body: { user: collector } },
      "GET /dashboard": { status: 403, body: { error: { code: "FORBIDDEN", message: "x" } } },
      "GET /borrowers": { body: { borrowers: [] } },
    });
    renderAt("/clientes");

    const nav = await screen.findByRole("navigation", { name: "Principal" });
    expect(nav).not.toHaveTextContent("Importar cartera");
    expect(nav).not.toHaveTextContent("Contabilidad");
  });
});

const report = {
  from: null,
  to: "2026-12-01",
  balanced: true,
  trialBalance: [
    { accountCode: "1101", accountName: "Caja", type: "ASSET", debitCents: 10_275_000, creditCents: 1_000_000 },
    { accountCode: "3101", accountName: "Capital del propietario", type: "EQUITY", debitCents: 0, creditCents: 10_000_000 },
  ],
  incomeStatement: { interestCents: 25_000, lateFeeCents: 0, badDebtCents: 0, operatingCents: 0, netIncomeCents: 25_000 },
  balanceSheet: { cashCents: 9_275_000, bankCents: 0, portfolioCents: 750_000, totalAssetsCents: 10_025_000, capitalCents: 10_000_000, withdrawalsCents: 0, retainedEarningsCents: 25_000, totalEquityCents: 10_025_000 },
  journal: [{ date: "2026-12-01", description: "Aporte de capital del propietario", lines: [{ accountCode: "1101", accountName: "Caja", debitCents: 10_000_000, creditCents: 0 }, { accountCode: "3101", accountName: "Capital del propietario", debitCents: 0, creditCents: 10_000_000 }] }],
};

describe("contabilidad", () => {
  it("muestra el resumen, el libro diario y el balance de comprobación", async () => {
    mockServer({ "GET /auth/me": { body: { user: owner } }, "GET /accounting/report": { body: report } });
    renderAt("/contabilidad");
    const user = userEvent.setup();

    expect(await screen.findByText(/La contabilidad cuadra/)).toBeInTheDocument();
    expect(screen.getByText("Estado de resultados")).toBeInTheDocument();
    expect(screen.getByText(/✓ cuadra/)).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Libro diario" }));
    expect(screen.getByText("Aporte de capital del propietario")).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Balance de comprobación" }));
    const totals = screen.getByText("Totales").closest("tr")!;
    expect(within(totals).getAllByText("L 102,750.00")).toHaveLength(1);
  });

  it("avisa fuerte si la contabilidad no cuadra", async () => {
    mockServer({ "GET /auth/me": { body: { user: owner } }, "GET /accounting/report": { body: { ...report, balanced: false } } });
    renderAt("/contabilidad");

    expect(await screen.findByRole("alert")).toHaveTextContent(/no son iguales a los créditos/);
  });

  it("el dueño registra un aporte de capital", async () => {
    const server = mockServer({
      "GET /auth/me": { body: { user: owner } },
      "GET /accounting/report": { body: report },
      "POST /capital": { status: 201, body: { balanceCents: 5_000_000 } },
    });
    renderAt("/contabilidad");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Aporte o retiro de capital" }));
    const register = screen.getByRole("button", { name: "Registrar" });
    expect(register).toBeDisabled();
    await user.type(screen.getByLabelText("Monto"), "50,000");
    await user.click(register);

    await waitFor(() => expect(server.last("POST", "/capital")).toBeDefined());
    expect(server.last("POST", "/capital")!.body).toMatchObject({ type: "CONTRIBUTION", amountCents: 5_000_000, method: "CASH" });
  });
});
