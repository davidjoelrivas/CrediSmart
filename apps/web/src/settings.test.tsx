import type { LoanDefaultsView, SettingsView } from "@app/contracts";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { collector, mockServer, owner, renderAt } from "./test-utils";
import { requestOf } from "./pages/SettingsPage";
import { valuesFromDefaults } from "./lib/loan-defaults";

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => vi.unstubAllGlobals());

const settings: SettingsView = {
  name: "Crédito Inteligente",
  rtn: "0801-1990-123456",
  permitNumber: "PM-2026-014",
  address: "Barrio El Centro",
  phone: "99887766",
  aprCapBp: 6000,
  loanDefaults: null,
  riskLimits: null,
};

const defaults: LoanDefaultsView = {
  rateBp: 800,
  ratePeriod: "MONTHLY",
  paymentFrequency: "WEEKLY",
  installments: 8,
  interestMethod: "DECLINING",
  lateFee: { type: "PERCENT_PER_DAY", rateBp: 10 },
  graceDays: 3,
};

describe("configuración del negocio", () => {
  it("muestra lo guardado y guarda los cambios con el tope legal en puntos base", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      "GET /auth/me": { body: { user: owner } },
      "GET /settings": { body: { settings } },
      "PUT /settings": { body: { settings: { ...settings, name: "Crédito Inteligente SA" } } },
    });
    renderAt("/configuracion");

    expect(await screen.findByDisplayValue("Crédito Inteligente")).toBeInTheDocument();
    expect(screen.getByDisplayValue("0801-1990-123456")).toBeInTheDocument();
    expect(screen.getByDisplayValue("60")).toBeInTheDocument();
    const name = screen.getByLabelText("Nombre del negocio");
    await user.clear(name);
    await user.type(name, "Crédito Inteligente SA");
    await user.click(screen.getByRole("button", { name: "Guardar cambios" }));

    await waitFor(() => expect(server.last("PUT", "/settings")).toBeDefined());
    expect(server.last("PUT", "/settings")!.body).toEqual({
      name: "Crédito Inteligente SA",
      rtn: "0801-1990-123456",
      permitNumber: "PM-2026-014",
      address: "Barrio El Centro",
      phone: "99887766",
      aprCapBp: 6000,
      loanDefaults: null,
      riskLimits: null,
    });
  });

  it("el cobrador no ve la opción en el menú", async () => {
    mockServer({ "GET /auth/me": { body: { user: collector } } });
    renderAt("/");

    await screen.findByRole("navigation", { name: "Principal" });
    expect(screen.queryByRole("link", { name: "Configuración" })).not.toBeInTheDocument();
  });

  it("un tope inválido se avisa sin enviar nada", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      "GET /auth/me": { body: { user: owner } },
      "GET /settings": { body: { settings } },
    });
    renderAt("/configuracion");

    const cap = await screen.findByLabelText(/Tope de la TEA/);
    await user.clear(cap);
    // Las letras ya ni aparecen en el campo; lo que sí se avisa es un porcentaje que no tiene sentido (menos de 1 %).
    await user.type(cap, "abc");
    expect(cap).toHaveValue("");
    await user.type(cap, "0.5");
    await user.click(screen.getByRole("button", { name: "Guardar cambios" }));

    expect(await screen.findByText(/El tope legal debe ser un porcentaje válido/)).toBeInTheDocument();
    expect(server.last("PUT", "/settings")).toBeUndefined();
  });

  it("al activar los valores propios aparecen los campos y se envían convertidos (tasa en puntos base, mora por día)", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      "GET /auth/me": { body: { user: owner } },
      "GET /settings": { body: { settings: { ...settings, aprCapBp: null } } },
      "PUT /settings": { body: { settings } },
    });
    renderAt("/configuracion");

    await user.click(await screen.findByLabelText("Usar mis propios valores iniciales"));
    await user.clear(screen.getByLabelText("Tasa (%)"));
    await user.type(screen.getByLabelText("Tasa (%)"), "8");
    await user.selectOptions(screen.getByLabelText("Mora"), "FIXED_PER_DAY");
    await user.type(screen.getByLabelText("Monto por día (L)"), "25");
    await user.click(screen.getByRole("button", { name: "Guardar cambios" }));

    await waitFor(() => expect(server.last("PUT", "/settings")).toBeDefined());
    expect(server.last("PUT", "/settings")!.body).toMatchObject({
      aprCapBp: null,
      loanDefaults: { rateBp: 800, ratePeriod: "MONTHLY", paymentFrequency: "BIWEEKLY", installments: 4, interestMethod: "FLAT", lateFee: { type: "FIXED_PER_DAY", amountCents: 2500 }, graceDays: 0 },
    });
  });
});

describe("valores iniciales de un préstamo", () => {
  it("se convierten a lo que se escribe en el formulario", () => {
    expect(valuesFromDefaults(defaults)).toEqual({
      rate: "8",
      ratePeriod: "MONTHLY",
      paymentFrequency: "WEEKLY",
      installments: "8",
      interestMethod: "DECLINING",
      lateFeeType: "PERCENT_PER_DAY",
      lateFeeValue: "0.1",
      graceDays: "3",
    });
    expect(valuesFromDefaults({ ...defaults, lateFee: { type: "FIXED_PER_DAY", amountCents: 2500 } }).lateFeeValue).toBe("25.00");
    expect(valuesFromDefaults({ ...defaults, lateFee: { type: "NONE" } }).lateFeeValue).toBe("");
  });

  it("el simulador se abre con los valores del dueño", async () => {
    mockServer({
      "GET /auth/me": { body: { user: owner } },
      "GET /settings/loan-defaults": { body: { loanDefaults: defaults } },
      "POST /loans/simulate": { status: 422, body: { error: { code: "VALIDATION", message: "x" } } },
    });
    renderAt("/simulador");

    // Tasa 8 % y 8 cuotas (el simulador no pide mora ni días de gracia).
    await waitFor(() => expect(screen.getAllByDisplayValue("8")).toHaveLength(2));
  });

  it("si los valores del dueño llegan tarde, lo que la persona ya escribió no se pisa", async () => {
    const user = userEvent.setup();
    mockServer({
      "GET /auth/me": { body: { user: owner } },
      "GET /settings/loan-defaults": { body: { loanDefaults: defaults } },
      "POST /loans/simulate": { status: 422, body: { error: { code: "VALIDATION", message: "x" } } },
    });
    // La respuesta de los valores iniciales queda retenida hasta que la liberemos (como en una conexión lenta).
    const answer = globalThis.fetch;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/settings/loan-defaults")) {
        await gate;
      }
      return answer(url, init);
    }));
    renderAt("/simulador");

    const rate = await screen.findByLabelText("Tasa de interés");
    await user.clear(rate);
    await user.type(rate, "7");
    release();
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(screen.getByLabelText("Tasa de interés")).toHaveValue("7");
    expect(screen.queryByDisplayValue("8")).not.toBeInTheDocument();
  });

  it("un pedido de cliente manda sobre los valores del dueño en monto, cuotas y frecuencia", async () => {
    mockServer({
      "GET /auth/me": { body: { user: owner } },
      "GET /borrowers": { body: { borrowers: [] } },
      "GET /settings/loan-defaults": { body: { loanDefaults: defaults } },
      "POST /loans/simulate": { status: 422, body: { error: { code: "VALIDATION", message: "x" } } },
    });
    renderAt("/prestamos/nuevo?monto=5000.00&cuotas=12&frecuencia=MONTHLY");

    expect(await screen.findByDisplayValue("5000.00")).toBeInTheDocument();
    expect(await screen.findByDisplayValue("12")).toBeInTheDocument();
    // Los valores del dueño que el pedido no dicta (días de gracia) sí se aplican.
    expect(await screen.findByDisplayValue("3")).toBeInTheDocument();
  });
});

describe("requestOf", () => {
  const base = {
    name: "Mi negocio",
    rtn: "",
    permitNumber: "",
    address: "",
    phone: "",
    aprCap: "",
    maxConcentration: "",
    minLiquidityDays: "",
    useDefaults: false,
    rate: "5",
    ratePeriod: "MONTHLY" as const,
    paymentFrequency: "BIWEEKLY" as const,
    installments: "4",
    interestMethod: "FLAT" as const,
    lateFeeType: "NONE" as const,
    lateFeeValue: "",
    graceDays: "0",
  };

  it("sin valores propios envía null y los campos vacíos como ausentes", () => {
    expect(requestOf(base)).toEqual({ name: "Mi negocio", rtn: undefined, permitNumber: undefined, address: undefined, phone: undefined, aprCapBp: null, loanDefaults: null, riskLimits: null });
  });

  it("rechaza cuotas, días de gracia o mora inválidos", () => {
    expect(requestOf({ ...base, useDefaults: true, installments: "0" })).toMatch(/Revisa los valores iniciales/);
    expect(requestOf({ ...base, useDefaults: true, graceDays: "61" })).toMatch(/Revisa los valores iniciales/);
    expect(requestOf({ ...base, useDefaults: true, lateFeeType: "FIXED_PER_DAY", lateFeeValue: "" })).toMatch(/Revisa los valores iniciales/);
  });
});
