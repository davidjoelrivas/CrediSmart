import type { ApiKeyView } from "@app/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockServer, owner, renderAt } from "./test-utils";

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => vi.unstubAllGlobals());

const SECRET = "cs_live_AbCdEfGhIjKlMnOpQrStUvWxYz012345"; // secret-scan: allow (clave inventada para la prueba)
const key = (over: Partial<ApiKeyView> = {}): ApiKeyView => ({ id: "11111111-1111-4111-8111-111111111111", name: "Contabilidad", prefix: "cs_live_AbCd", createdOn: "2026-12-05", lastUsedOn: null, revokedOn: null, ...over });
const settingsMocks = {
  "GET /auth/me": { body: { user: owner } },
  "GET /notifications": { body: { unread: 0, notifications: [] } },
  "GET /settings": { body: { settings: { name: "Créditos Uno", rtn: null, permitNumber: null, address: null, phone: null, aprCapBp: null, loanDefaults: null, riskLimits: null } } },
  "GET /plan": { body: { plan: { plan: "BASICO", planName: "Básico", maxOpenLoans: 50, maxStaffUsers: 2, openLoans: 3, staffUsers: 1 } } },
  "GET /branding": { body: { branding: { color: null, hasLogo: false } } },
  "GET /billing": { body: { subscription: { plan: "BASICO", planName: "Básico", monthlyPriceCents: null, dueCents: 0, overdueCount: 0, invoices: [] } } },
  "GET /billing/notices": { body: { notices: [] } },
  "GET /billing/payment-accounts": { body: { accounts: [] } },
};

describe("conexión con otros sistemas", () => {
  it("sin claves se invita a crear una; solo lectura y sin datos personales se dicen desde el principio", async () => {
    mockServer({ ...settingsMocks, "GET /api-keys": { body: { apiKeys: [] } } });
    renderAt("/configuracion");
    expect(await screen.findByText("Todavía no hay claves")).toBeInTheDocument();
    expect(screen.getByText(/de solo lectura/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "documentación de la API" })).toHaveAttribute("href", "/api/v1/openapi.json");
  });

  it("crea una clave, la muestra completa una sola vez y no deja cerrar hasta confirmar que se guardó", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      ...settingsMocks,
      "GET /api-keys": { body: { apiKeys: [] } },
      "POST /api-keys": { status: 201, body: { apiKey: key(), secret: SECRET } },
    });
    renderAt("/configuracion");
    await user.click(await screen.findByRole("button", { name: "Crear clave" }));
    const form = await screen.findByRole("dialog");
    await user.type(within(form).getByLabelText("¿Para qué sistema es?"), "Contabilidad");
    await user.click(within(form).getByRole("button", { name: "Crear clave" }));

    await waitFor(() => expect(server.last("POST", "/api-keys")?.body).toEqual({ name: "Contabilidad" }));
    const reveal = await screen.findByRole("dialog");
    expect(within(reveal).getByTestId("api-key-secret")).toHaveTextContent(SECRET);
    expect(within(reveal).getByText(/única vez que se muestra completa/)).toBeInTheDocument();
    const done = within(reveal).getByRole("button", { name: "Listo" });
    expect(done).toBeDisabled();
    await user.click(within(reveal).getByLabelText("Ya guardé la clave en un lugar seguro"));
    await user.click(done);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("la lista muestra solo el comienzo de la clave, su último uso y su estado; revocar pide confirmación", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      ...settingsMocks,
      "GET /api-keys": { body: { apiKeys: [key({ lastUsedOn: "2026-12-06" }), key({ id: "22222222-2222-4222-8222-222222222222", name: "Hoja vieja", revokedOn: "2026-12-01" })] } },
      "DELETE /api-keys/11111111-1111-4111-8111-111111111111": { body: { apiKey: key({ revokedOn: "2026-12-07" }) } },
    });
    renderAt("/configuracion");
    const row = await screen.findByRole("row", { name: /Contabilidad cs_live_AbCd/ });
    expect(within(row).getByText("cs_live_AbCd…")).toBeInTheDocument();
    expect(within(row).getByText("Activa")).toBeInTheDocument();
    const revokedRow = screen.getByRole("row", { name: /Hoja vieja/ });
    expect(within(revokedRow).getByText(/Revocada el/)).toBeInTheDocument();
    expect(within(revokedRow).queryByRole("button", { name: "Revocar" })).not.toBeInTheDocument();

    await user.click(within(row).getByRole("button", { name: "Revocar" }));
    const confirm = await screen.findByRole("dialog");
    expect(within(confirm).getByText(/dejará de poder leer tus datos/)).toBeInTheDocument();
    expect(server.calls.some((call) => call.method === "DELETE")).toBe(false);
    await user.click(within(confirm).getByRole("button", { name: "Revocar" }));
    await waitFor(() => expect(server.last("DELETE", "/api-keys/11111111-1111-4111-8111-111111111111")).toBeDefined());
  });

  it("con 5 claves activas no se ofrece crear otra", async () => {
    const keys = Array.from({ length: 5 }, (_, index) => key({ id: `1111111${index}-1111-4111-8111-111111111111`, name: `Sistema ${index + 1}` }));
    mockServer({ ...settingsMocks, "GET /api-keys": { body: { apiKeys: keys } } });
    renderAt("/configuracion");
    await screen.findByText("Sistema 5");
    expect(screen.getByRole("button", { name: "Crear clave" })).toBeDisabled();
  });
});
