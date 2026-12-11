import type { BusinessProfileView, ModulePricesView, PlatformOrganizationView, SessionUser } from "@app/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { monthlyTotal } from "./components/my-system";
import { describeAudit } from "./lib/audit-text";
import { mockServer, owner, renderAt } from "./test-utils";

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => vi.unstubAllGlobals());

const allOn = { TEAM: true, ACCOUNTING: true, PRESCREENING: true, MARKETPLACE: true, CATALOG: true, PAYROLL: true, BRANDING: true, API: true };

const business: BusinessProfileView = {
  name: "Inversiones Paz S. de R.L.",
  displayName: "Muebles Paz",
  businessType: "COMMERCE",
  slug: "muebles-paz",
  color: null,
  hasLogo: false,
  modules: { ...allOn, MARKETPLACE: false, PAYROLL: false },
};

const prices: ModulePricesView = { CORE: 1500, TEAM: 1000, ACCOUNTING: 800, PRESCREENING: 500, MARKETPLACE: 1000, CATALOG: 800, PAYROLL: 1500, BRANDING: 500, API: 1500 };

const withBusiness = (profile: BusinessProfileView, base: SessionUser = owner): SessionUser => ({ ...base, business: profile });
const unauthenticated = { status: 401, body: { error: { code: "UNAUTHORIZED", message: "x" } } };
const noDashboard = { status: 404, body: { error: { code: "NOT_FOUND", message: "x" } } };
const settings = {
  body: { settings: { name: "Inversiones Paz S. de R.L.", rtn: null, permitNumber: null, address: null, phone: null, aprCapBp: null, loanDefaults: null, riskLimits: null } },
};

describe("el sistema habla como el negocio", () => {
  it("una casa comercial ve «Ventas a plazos» en el menú y su nombre comercial arriba, con CrediSmart como tecnología", async () => {
    mockServer({ "GET /auth/me": { body: { user: withBusiness(business) } }, "GET /dashboard": noDashboard });

    renderAt("/");

    expect(await screen.findByRole("link", { name: "Ventas a plazos" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Préstamos" })).not.toBeInTheDocument();
    expect(screen.getAllByText("Muebles Paz").length).toBeGreaterThan(0);
    expect(screen.getByText("Con tecnología de CrediSmart")).toBeInTheDocument();
  });

  it("una empresa que presta a su gente ve «Colaboradores» y «Créditos»", async () => {
    mockServer({ "GET /auth/me": { body: { user: withBusiness({ ...business, businessType: "EMPLOYER", displayName: null }) } }, "GET /dashboard": noDashboard });

    renderAt("/");

    expect(await screen.findByRole("link", { name: "Colaboradores" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Créditos" })).toBeInTheDocument();
    expect(screen.getAllByText("Inversiones Paz S. de R.L.").length).toBeGreaterThan(0);
  });

  it("sin datos del negocio se queda con las palabras de un prestamista", async () => {
    mockServer({ "GET /auth/me": { body: { user: owner } }, "GET /dashboard": noDashboard });

    renderAt("/");

    expect(await screen.findByRole("link", { name: "Clientes" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Préstamos" })).toBeInTheDocument();
  });
});

describe("Mi sistema (dueño)", () => {
  it("muestra lo encendido y lo apagado con su precio, y pide un módulo apagado", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      "GET /auth/me": { body: { user: withBusiness(business) } },
      "GET /public/module-prices": { body: { prices } },
      "GET /settings": settings,
      "POST /business/modules/request": { body: { ok: true } },
    });

    renderAt("/configuracion");

    const card = (await screen.findByRole("heading", { name: "Mi sistema" })).closest("section, article, div.card") as HTMLElement;
    expect(within(card).getByText("Casa comercial (vende a plazos)")).toBeInTheDocument();
    const market = within(card).getByText("Mercado de solicitudes").closest("li")!;
    expect(within(market).getByText("Apagado")).toBeInTheDocument();
    // Encendidos: núcleo 15 + equipo 10 + contabilidad 8 + precalificación 5 + catálogo 8 + marca 5 + API 15 (la planilla, apagada).
    expect(await within(card).findByText("US$ 66 al mes")).toBeInTheDocument();
    expect(within(card).getAllByRole("button", { name: "Pedir" })).toHaveLength(2);

    await user.click(within(market).getByRole("button", { name: "Pedir" }));

    await waitFor(() => expect(server.last("POST", "/business/modules/request")!.body).toEqual({ module: "MARKETPLACE" }));
  });

  it("el nombre comercial se guarda y la sesión se vuelve a leer", async () => {
    const user = userEvent.setup();
    let me = withBusiness(business);
    const server = mockServer({
      "GET /auth/me": () => ({ body: { user: me } }),
      "GET /public/module-prices": { body: { prices } },
      "GET /settings": settings,
      "PUT /business/display-name": () => {
        me = withBusiness({ ...business, displayName: "Muebles Paz Copán" });
        return { body: { business: me.business } };
      },
    });

    renderAt("/configuracion");
    const input = await screen.findByLabelText("Nombre que ven tus clientes");
    await user.clear(input);
    await user.type(input, "Muebles Paz Copán");
    await user.click(screen.getByRole("button", { name: "Guardar nombre" }));

    await waitFor(() => expect(server.last("PUT", "/business/display-name")!.body).toEqual({ displayName: "Muebles Paz Copán" }));
    await waitFor(() => expect(screen.getAllByText("Muebles Paz Copán").length).toBeGreaterThan(0));
  });

  it("sin el módulo de marca propia no aparecen el nombre comercial ni la marca, y sin API no aparecen las claves", async () => {
    const permissions = owner.permissions.filter((permission) => permission !== "branding:manage" && permission !== "integrations:manage");
    mockServer({
      "GET /auth/me": { body: { user: withBusiness({ ...business, modules: { ...allOn, BRANDING: false, API: false } }, { ...owner, permissions }) } },
      "GET /public/module-prices": { body: { prices } },
      "GET /settings": settings,
    });

    renderAt("/configuracion");

    await screen.findByRole("heading", { name: "Mi sistema" });
    expect(screen.queryByLabelText("Nombre que ven tus clientes")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /Claves de API/i })).not.toBeInTheDocument();
  });
});

describe("Arma tu sistema (público)", () => {
  it("suma el núcleo y lo marcado, y se actualiza al marcar o desmarcar", async () => {
    const user = userEvent.setup();
    mockServer({ "GET /auth/me": unauthenticated, "GET /public/module-prices": { body: { prices } } });

    renderAt("/planes");

    expect(await screen.findByRole("heading", { name: "Arma tu sistema" })).toBeInTheDocument();
    // Núcleo 15 + equipo 10 + contabilidad 8, marcados de entrada.
    expect(await screen.findByText("US$ 33 al mes")).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: /Equipo y cobradores/ }));
    expect(screen.getByText("US$ 23 al mes")).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: /API de solo lectura/ }));
    expect(screen.getByText("US$ 38 al mes")).toBeInTheDocument();
  });

  it("si una parte no tiene precio dice «desde» y avisa que se confirma", async () => {
    mockServer({ "GET /auth/me": unauthenticated, "GET /public/module-prices": { body: { prices: { ...prices, ACCOUNTING: null } } } });

    renderAt("/planes");

    expect(await screen.findByText("Desde US$ 25 al mes")).toBeInTheDocument();
    expect(screen.getByText(/todavía no tienen precio publicado/i)).toBeInTheDocument();
  });

  it("la suma no inventa precios", () => {
    expect(monthlyTotal(undefined, [])).toEqual({ cents: 0, complete: false });
    expect(monthlyTotal(prices, [])).toEqual({ cents: 1500, complete: true });
    expect(monthlyTotal({ ...prices, API: null }, ["API", "TEAM"])).toEqual({ cents: 2500, complete: false });
  });
});

describe("solicitar acceso con el tipo de negocio", () => {
  it("envía el tipo elegido", async () => {
    const user = userEvent.setup();
    const server = mockServer({ "GET /auth/me": unauthenticated, "POST /public/lender-applications": { status: 201, body: { id: "x" } } });

    renderAt("/prestamistas/solicitar");
    await user.type(await screen.findByLabelText("Nombre de tu negocio"), "Muebles Paz");
    await user.selectOptions(screen.getByLabelText(/¿Qué tipo de negocio es\?/), "COMMERCE");
    await user.type(screen.getByLabelText("Tu nombre completo"), "Ana Paz");
    await user.type(screen.getByLabelText(/^Correo/), "ana@ejemplo.com");
    await user.type(screen.getByLabelText(/^Teléfono/), "99887766");
    await user.selectOptions(screen.getByLabelText("Departamento"), "Copán");
    await user.click(screen.getByRole("checkbox", { name: /Acepto las condiciones/i }));
    await user.click(screen.getByRole("button", { name: "Enviar solicitud" }));

    await waitFor(() => expect(server.last("POST", "/public/lender-applications")!.body).toMatchObject({ businessName: "Muebles Paz", businessType: "COMMERCE" }));
  });
});

const admin: SessionUser = { id: "u-admin", fullName: "Admin", role: "PLATFORM_ADMIN", email: "admin@plataforma.test", phone: null, permissions: ["platform:manage"] };

const lender: PlatformOrganizationView = {
  id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  name: "Crédito Inteligente",
  slug: "credito-inteligente",
  verificationStatus: "VERIFIED",
  department: "Copán",
  municipality: "San Nicolás",
  createdOn: "2026-10-01",
  staffUsers: 3,
  borrowers: 10,
  activeLoans: 6,
  plan: null,
  billingModel: "PLAN",
  businessType: "LENDER",
  modules: allOn,
};

describe("plataforma: módulos, tipo y precios", () => {
  it("cambia el tipo de negocio y apaga un módulo de un prestamista", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      "GET /auth/me": { body: { user: admin } },
      "GET /platform/applications": { body: { applications: [] } },
      "GET /platform/organizations": { body: { organizations: [lender] } },
      [`PUT /platform/organizations/${lender.id}/business-type`]: { body: { ok: true } },
      [`PUT /platform/organizations/${lender.id}/modules`]: { body: { modules: { ...allOn, MARKETPLACE: false } } },
    });

    renderAt("/");
    await user.click(await screen.findByRole("tab", { name: "Prestamistas" }));
    expect(await screen.findByText(/8 de 8 módulos/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Módulos de Crédito Inteligente" }));

    const dialog = await screen.findByRole("dialog", { name: "Sistema de Crédito Inteligente" });
    await user.selectOptions(within(dialog).getByLabelText("Tipo de negocio"), "COMMERCE");
    await user.click(within(dialog).getByRole("checkbox", { name: /Mercado de solicitudes/ }));
    await user.click(within(dialog).getByRole("button", { name: "Guardar" }));

    await waitFor(() => expect(server.last("PUT", `/platform/organizations/${lender.id}/modules`)!.body).toEqual({ enabled: ["TEAM", "ACCOUNTING", "PRESCREENING", "CATALOG", "PAYROLL", "BRANDING", "API"] }));
    expect(server.last("PUT", `/platform/organizations/${lender.id}/business-type`)!.body).toEqual({ businessType: "COMMERCE" });
  });

  it("cambia el cobro a «por módulos», lo previsualiza con los precios y solo lo envía si cambió", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      "GET /auth/me": { body: { user: admin } },
      "GET /platform/applications": { body: { applications: [] } },
      "GET /platform/organizations": { body: { organizations: [lender] } },
      "GET /public/module-prices": { body: { prices: { ...prices, TEAM: 1_000 } } },
      [`PUT /platform/organizations/${lender.id}/billing-model`]: { body: { ok: true } },
      [`PUT /platform/organizations/${lender.id}/modules`]: { body: { modules: allOn } },
    });

    renderAt("/");
    await user.click(await screen.findByRole("tab", { name: "Prestamistas" }));
    await user.click(await screen.findByRole("button", { name: "Módulos de Crédito Inteligente" }));
    const dialog = await screen.findByRole("dialog", { name: "Sistema de Crédito Inteligente" });
    expect(within(dialog).getByText(/Se le cobra el precio de su plan/)).toBeInTheDocument();

    await user.selectOptions(within(dialog).getByLabelText("Cómo se le cobra la suscripción"), "MODULES");
    expect(await within(dialog).findByText(/pagaría US\$ 91 al mes/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Guardar" }));

    await waitFor(() => expect(server.last("PUT", `/platform/organizations/${lender.id}/billing-model`)!.body).toEqual({ billingModel: "MODULES" }));
  });

  it("sin cambiar el tipo no lo vuelve a enviar", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      "GET /auth/me": { body: { user: admin } },
      "GET /platform/applications": { body: { applications: [] } },
      "GET /platform/organizations": { body: { organizations: [lender] } },
      [`PUT /platform/organizations/${lender.id}/modules`]: { body: { modules: allOn } },
    });

    renderAt("/");
    await user.click(await screen.findByRole("tab", { name: "Prestamistas" }));
    await user.click(await screen.findByRole("button", { name: "Módulos de Crédito Inteligente" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Guardar" }));

    await waitFor(() => expect(server.last("PUT", `/platform/organizations/${lender.id}/modules`)).toBeDefined());
    expect(server.last("PUT", `/platform/organizations/${lender.id}/business-type`)).toBeUndefined();
    expect(server.last("PUT", `/platform/organizations/${lender.id}/billing-model`)).toBeUndefined();
  });

  it("fija el precio de un módulo en centavos, lo deja «a confirmar» si se vacía y no acepta letras", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      "GET /auth/me": { body: { user: admin } },
      "GET /platform/applications": { body: { applications: [] } },
      "GET /platform/billing/summary": { body: { summary: { pendingCents: 0, overdueCents: 0, overdueCount: 0, paidThisMonthCents: 0 } } },
      "GET /platform/billing/prices": { body: { prices: { PRUEBA: null, BASICO: null, PROFESIONAL: null, EMPRESARIAL: null } } },
      "GET /platform/billing/invoices": { body: { invoices: [], page: { total: 0, limit: 25, offset: 0 } } },
      "GET /public/module-prices": { body: { prices: { ...prices, API: null } } },
      "PUT /platform/module-prices/CORE": { body: { prices } },
      "PUT /platform/module-prices/TEAM": { body: { prices } },
    });

    renderAt("/");
    await user.click(await screen.findByRole("tab", { name: "Facturación" }));
    const core = await screen.findByLabelText(/^Núcleo/);
    expect(core).toHaveValue("15.00");
    expect(screen.getByLabelText(/^API de solo lectura/)).toHaveValue("");

    await user.clear(core);
    await user.type(core, "12.50");
    await user.click(within(core.closest(".row") as HTMLElement).getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(server.last("PUT", "/platform/module-prices/CORE")!.body).toEqual({ priceCents: 1250 }));

    const team = screen.getByLabelText(/^Equipo y cobradores/);
    await user.clear(team);
    await user.type(team, "diez");
    expect(within(team.closest(".row") as HTMLElement).getByRole("button", { name: "Guardar" })).toBeDisabled();
    await user.clear(team);
    await user.click(within(team.closest(".row") as HTMLElement).getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(server.last("PUT", "/platform/module-prices/TEAM")!.body).toEqual({ priceCents: null }));
  });
});

describe("bitácora: frases del sistema por módulos", () => {
  it("dice qué módulos se encendieron y apagaron con su nombre", () => {
    expect(describeAudit("LENDER_MODULES_CHANGED", { on: "API", off: "MARKETPLACE, TEAM" })).toBe(
      "La plataforma cambió los módulos del negocio: se activó «API de solo lectura» y se apagaron «Mercado de solicitudes», «Equipo y cobradores».",
    );
    expect(describeAudit("MODULE_REQUESTED", { module: "ACCOUNTING" })).toBe("El negocio pidió activar el módulo «Contabilidad y conciliación».");
    expect(describeAudit("LENDER_BUSINESS_TYPE_CHANGED", { from: "LENDER", to: "EMPLOYER" })).toBe(
      "La plataforma cambió el tipo de negocio de «Prestamista o financiera» a «Empresa que presta a sus colaboradores».",
    );
    expect(describeAudit("LENDER_BILLING_MODEL_CHANGED", { from: "PLAN", to: "MODULES" })).toBe(
      "La plataforma cambió el cobro de la suscripción de «Por plan (paquete)» a «Por módulos (núcleo y los que tenga encendidos)».",
    );
    expect(describeAudit("MODULE_PRICE_CHANGED", { module: "CORE", priceCents: 1500 })).toBe("El precio del módulo «Núcleo» quedó en US$ 15 al mes.");
    expect(describeAudit("MODULE_PRICE_CHANGED", { module: "API", priceCents: null })).toBe("El precio del módulo «API de solo lectura» quedó «a confirmar».");
    expect(describeAudit("BUSINESS_NAME_CHANGED", { displayName: "Muebles Paz" })).toBe("Se cambió el nombre que ven los clientes a «Muebles Paz».");
  });
});
