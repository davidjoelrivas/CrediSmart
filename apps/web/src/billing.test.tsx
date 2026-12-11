import type { SessionUser, SubscriptionInvoiceView } from "@app/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockServer, owner, renderAt } from "./test-utils";

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => vi.unstubAllGlobals());

const admin: SessionUser = { id: "u-admin", fullName: "Admin Plataforma", role: "PLATFORM_ADMIN", email: "admin@plataforma.test", phone: null, permissions: ["platform:manage"] };
const invoice: SubscriptionInvoiceView = {
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
  organizationId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  organizationName: "Créditos Uno",
  period: "2026-12",
  plan: "BASICO",
  planName: "Básico",
  billingModel: "PLAN",
  lines: null,
  amountCents: 50_000,
  status: "PENDING",
  overdue: false,
  issuedOn: "2026-12-05",
  dueOn: "2026-12-15",
  paidOn: null,
  paymentMethod: null,
  paymentReference: null,
  voidReason: null,
};
const base = {
  "GET /auth/me": { body: { user: admin } },
  "GET /platform/applications": { body: { applications: [] } },
  "GET /notifications": { body: { unread: 0, notifications: [] } },
  "GET /platform/billing/summary": { body: { summary: { pendingCents: 50_000, overdueCents: 0, overdueCount: 0, paidThisMonthCents: 0 } } },
  "GET /platform/billing/prices": { body: { prices: { PRUEBA: null, BASICO: 50_000, PROFESIONAL: null, EMPRESARIAL: null } } },
  "GET /platform/billing/invoices": { body: { invoices: [invoice], page: { total: 1, limit: 25, offset: 0 } } },
};

async function openBilling(user: ReturnType<typeof userEvent.setup>) {
  renderAt("/");
  await user.click(await screen.findByRole("tab", { name: "Facturación" }));
  await screen.findByText("Precio mensual de cada plan");
}

describe("facturación en la plataforma", () => {
  it("guarda los precios en centavos y deja vacío lo que está por confirmar", async () => {
    const user = userEvent.setup();
    const server = mockServer({ ...base, "PUT /platform/billing/prices": { body: { prices: { PRUEBA: null, BASICO: 50_000, PROFESIONAL: 150_000, EMPRESARIAL: null } } } });
    await openBilling(user);

    expect(await screen.findByLabelText("Básico (US$ al mes)")).toHaveValue("500.00");
    await user.type(screen.getByLabelText("Profesional (US$ al mes)"), "1500");
    await user.click(screen.getByRole("button", { name: "Guardar precios" }));

    await waitFor(() => expect(server.last("PUT", "/platform/billing/prices")!.body).toEqual({ PRUEBA: null, BASICO: 50_000, PROFESIONAL: 150_000, EMPRESARIAL: null }));
  });

  it("emite las facturas del mes elegido y dice cuántas se crearon", async () => {
    const user = userEvent.setup();
    const server = mockServer({ ...base, "POST /platform/billing/generate": { body: { result: { period: "2026-12", created: 2, alreadyBilled: 1, notBillable: 3, unpriced: 1 } } } });
    await openBilling(user);

    const month = screen.getByLabelText("Mes");
    await user.clear(month);
    await user.type(month, "2026-12");
    await user.click(screen.getByRole("button", { name: "Emitir facturas" }));

    expect(await screen.findByText(/2 facturas nuevas · 1 ya estaban emitidas · 3 sin facturar/)).toBeInTheDocument();
    expect(screen.getByText(/de ellas 1 cobran por módulos y les falta precio/)).toBeInTheDocument();
    expect(server.last("POST", "/platform/billing/generate")!.body).toEqual({ period: "2026-12" });
  });

  it("una factura por módulos muestra su detalle línea por línea", async () => {
    const user = userEvent.setup();
    const byModules = { ...invoice, billingModel: "MODULES", amountCents: 2_500, lines: [{ key: "CORE", label: "Núcleo", cents: 1_500 }, { key: "TEAM", label: "Equipo y cobradores", cents: 1_000 }] };
    mockServer({ ...base, "GET /platform/billing/invoices": { body: { invoices: [byModules], page: { total: 1, limit: 25, offset: 0 } } } });
    await openBilling(user);

    const row = (await screen.findByText("Créditos Uno")).closest("tr")!;
    expect(within(row).getByText("Por módulos")).toBeInTheDocument();
    expect(within(row).getByText("Núcleo: US$ 15.00")).toBeInTheDocument();
    expect(within(row).getByText("Equipo y cobradores: US$ 10.00")).toBeInTheDocument();
  });

  it("registra el pago de una factura con método y referencia", async () => {
    const user = userEvent.setup();
    const server = mockServer({ ...base, [`POST /platform/billing/invoices/${invoice.id}/pay`]: { body: { invoice: { ...invoice, status: "PAID" } } } });
    await openBilling(user);

    await user.click(within((await screen.findByText("Créditos Uno")).closest("tr")!).getByRole("button", { name: "Registrar pago" }));
    await user.selectOptions(screen.getByLabelText("Cómo pagó"), "CASH");
    await user.type(screen.getByLabelText("Referencia (opcional)"), "Recibo 55");
    await user.click(screen.getAllByRole("button", { name: "Registrar pago" }).at(-1)!);

    await screen.findByText("Pago registrado.");
    expect(server.last("POST", `/platform/billing/invoices/${invoice.id}/pay`)!.body).toMatchObject({ method: "CASH", reference: "Recibo 55" });
  });

  it("anular exige un motivo", async () => {
    const user = userEvent.setup();
    const server = mockServer({ ...base, [`POST /platform/billing/invoices/${invoice.id}/void`]: { body: { invoice: { ...invoice, status: "VOID" } } } });
    await openBilling(user);

    await user.click(within((await screen.findByText("Créditos Uno")).closest("tr")!).getByRole("button", { name: "Anular" }));
    const confirm = screen.getByRole("button", { name: "Anular factura" });
    expect(confirm).toBeDisabled();
    await user.type(screen.getByLabelText("Motivo"), "Primer mes gratis del piloto");
    await user.click(confirm);

    await waitFor(() => expect(server.last("POST", `/platform/billing/invoices/${invoice.id}/void`)!.body).toEqual({ reason: "Primer mes gratis del piloto" }));
  });
});

describe("la suscripción del prestamista y los precios públicos", () => {
  it("en Configuración el dueño ve su precio y el aviso de facturas vencidas", async () => {
    mockServer({
      "GET /auth/me": { body: { user: owner } },
      "GET /notifications": { body: { unread: 0, notifications: [] } },
      "GET /settings": { body: { settings: { name: "Créditos Uno", rtn: null, permitNumber: null, address: null, phone: null, aprCapBp: null, loanDefaults: null, riskLimits: null } } },
      "GET /plan": { body: { plan: { plan: "BASICO", planName: "Básico", maxOpenLoans: 50, maxStaffUsers: 2, openLoans: 3, staffUsers: 1 } } },
      "GET /billing": { body: { subscription: { plan: "BASICO", planName: "Básico", monthlyPriceCents: 50_000, dueCents: 50_000, overdueCount: 1, invoices: [{ ...invoice, overdue: true }] } } },
      "GET /branding": { body: { branding: { color: null, hasLogo: false } } },
      "GET /api-keys": { body: { apiKeys: [] } },
      "GET /billing/notices": { body: { notices: [] } },
      "GET /billing/payment-accounts": { body: { accounts: [] } },
    });

    renderAt("/configuracion");

    expect(await screen.findByText("Plan Básico: US$ 500.00 al mes.")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Tienes una factura vencida");
    expect(screen.getByText("Vencida")).toBeInTheDocument();
  });

  it("en Configuración, quien paga por módulos ve el detalle de lo que paga al mes", async () => {
    mockServer({
      "GET /auth/me": { body: { user: owner } },
      "GET /notifications": { body: { unread: 0, notifications: [] } },
      "GET /settings": { body: { settings: { name: "Créditos Uno", rtn: null, permitNumber: null, address: null, phone: null, aprCapBp: null, loanDefaults: null, riskLimits: null } } },
      "GET /plan": { body: { plan: { plan: "BASICO", planName: "Básico", maxOpenLoans: 50, maxStaffUsers: 2, openLoans: 3, staffUsers: 1 } } },
      "GET /billing": { body: { subscription: { plan: "BASICO", planName: "Básico", billingModel: "MODULES", monthlyPriceCents: 2_500, monthlyLines: [{ key: "CORE", label: "Núcleo", cents: 1_500 }, { key: "TEAM", label: "Equipo y cobradores", cents: 1_000 }], dueCents: 0, overdueCount: 0, invoices: [] } } },
      "GET /branding": { body: { branding: { color: null, hasLogo: false } } },
      "GET /api-keys": { body: { apiKeys: [] } },
      "GET /billing/notices": { body: { notices: [] } },
      "GET /billing/payment-accounts": { body: { accounts: [] } },
    });

    renderAt("/configuracion");

    expect(await screen.findByText("Pagas por módulos: US$ 25.00 al mes.")).toBeInTheDocument();
    expect(screen.getByText("Núcleo: US$ 15.00")).toBeInTheDocument();
    expect(screen.getByText("Equipo y cobradores: US$ 10.00")).toBeInTheDocument();
  });

  it("la página de planes muestra el precio que fijó la plataforma, y «a confirmar» en los demás", async () => {
    mockServer({
      "GET /auth/me": { status: 401, body: { error: { code: "UNAUTHORIZED", message: "x" } } },
      "GET /public/plan-prices": { body: { prices: { PRUEBA: null, BASICO: 50_000, PROFESIONAL: null, EMPRESARIAL: null } } },
    });

    renderAt("/planes");

    expect(await screen.findByText("US$ 500")).toBeInTheDocument();
    expect(screen.getAllByText("Precio: a confirmar")).toHaveLength(3);
  });

  it("un plan con precio 0 se muestra como «Gratis», no como «a confirmar» ni como «US$ 0 al mes»", async () => {
    mockServer({
      "GET /auth/me": { status: 401, body: { error: { code: "UNAUTHORIZED", message: "x" } } },
      "GET /public/plan-prices": { body: { prices: { PRUEBA: 0, BASICO: 45_000, PROFESIONAL: null, EMPRESARIAL: null } } },
    });

    renderAt("/planes");

    expect(await screen.findByText("Gratis")).toBeInTheDocument();
    expect(screen.getByText("US$ 450")).toBeInTheDocument();
    expect(screen.queryByText("US$ 0")).not.toBeInTheDocument();
    expect(screen.getAllByText("Precio: a confirmar")).toHaveLength(2);
  });

  it("en Configuración, un plan gratis se dice «gratis» y uno sin precio, «por confirmar»", async () => {
    const settings = {
      "GET /auth/me": { body: { user: owner } },
      "GET /notifications": { body: { unread: 0, notifications: [] } },
      "GET /settings": { body: { settings: { name: "Créditos Uno", rtn: null, permitNumber: null, address: null, phone: null, aprCapBp: null, loanDefaults: null, riskLimits: null } } },
      "GET /plan": { body: { plan: { plan: "PRUEBA", planName: "Prueba", maxOpenLoans: 5, maxStaffUsers: 1, openLoans: 1, staffUsers: 1 } } },
      "GET /branding": { body: { branding: { color: null, hasLogo: false } } },
      "GET /api-keys": { body: { apiKeys: [] } },
      "GET /billing/notices": { body: { notices: [] } },
      "GET /billing/payment-accounts": { body: { accounts: [] } },
    };
    mockServer({ ...settings, "GET /billing": { body: { subscription: { plan: "PRUEBA", planName: "Prueba", monthlyPriceCents: 0, dueCents: 0, overdueCount: 0, invoices: [] } } } });
    renderAt("/configuracion");
    expect(await screen.findByText("Plan Prueba: gratis.")).toBeInTheDocument();

    vi.unstubAllGlobals();
    mockServer({ ...settings, "GET /billing": { body: { subscription: { plan: "PRUEBA", planName: "Prueba", monthlyPriceCents: null, dueCents: 0, overdueCount: 0, invoices: [] } } } });
    renderAt("/configuracion");
    expect(await screen.findByText("Plan Prueba: precio por confirmar.")).toBeInTheDocument();
  });
});
