import type { AccountView, LenderApplicationView, MarketMetricsView, ModerationRequestView, PlatformOrganizationView, SessionUser } from "@app/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockServer, owner, renderAt } from "./test-utils";

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => vi.unstubAllGlobals());

const admin: SessionUser = {
  id: "u-admin",
  fullName: "Admin Plataforma",
  role: "PLATFORM_ADMIN",
  email: "admin@plataforma.test",
  phone: null,
  permissions: ["platform:manage"],
};

const application: LenderApplicationView = {
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  businessName: "Créditos Hermanos Pérez",
  ownerName: "Carlos Pérez",
  email: "carlos@ejemplo.com",
  phone: "99887766",
  rtn: "08011985123456",
  permitNumber: "PM-2026-014",
  department: "Copán",
  municipality: "Santa Rita",
  portfolioSize: "1 a 10 préstamos",
  notes: null,
  status: "REQUESTED",
  createdOn: "2026-12-03",
  reviewedOn: null,
  reviewNote: null,
  organizationId: null,
  businessType: "LENDER",
};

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
  modules: { TEAM: true, ACCOUNTING: true, PRESCREENING: true, MARKETPLACE: true, CATALOG: true, PAYROLL: true, BRANDING: true, API: true },
};

describe("portada pública", () => {
  it("sin sesión muestra las dos puertas, y no manda al inicio de sesión", async () => {
    mockServer({ "GET /auth/me": { status: 401, body: { error: { code: "UNAUTHORIZED", message: "Inicia sesión" } } } });

    renderAt("/");

    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("Presta con orden. Cobra con pruebas.");
    expect(screen.getAllByRole("link", { name: /Soy prestamista/i }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("link", { name: /Necesito un crédito/i }).length).toBeGreaterThan(0);
    expect(screen.getByText(/no presta dinero/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/Contraseña/i)).not.toBeInTheDocument();
  });

  it("los planes dicen con honestidad que los límites se aplican pero el cobro todavía no es automático", async () => {
    mockServer({ "GET /auth/me": { status: 401, body: { error: { code: "UNAUTHORIZED", message: "x" } } } });

    renderAt("/planes");

    expect(await screen.findByRole("heading", { name: "Planes para prestamistas" })).toBeInTheDocument();
    expect(screen.getByText(/ya aplica los límites de cada plan/i)).toHaveTextContent(/el cobro todavía no es automático/i);
    for (const name of ["Prueba", "Básico", "Profesional", "Empresarial"]) {
      expect(screen.getByRole("heading", { name })).toBeInTheDocument();
    }
    expect(screen.getAllByText("Precio: a confirmar")).toHaveLength(4);
  });

  it("«Necesito un crédito» ofrece crear la cuenta y entrar, y dice que es un piloto", async () => {
    mockServer({ "GET /auth/me": { status: 401, body: { error: { code: "UNAUTHORIZED", message: "x" } } } });

    renderAt("/credito");

    expect(await screen.findByRole("link", { name: "Crear mi cuenta" })).toHaveAttribute("href", "/credito/registro");
    expect(screen.getByRole("link", { name: "Ya tengo cuenta" })).toHaveAttribute("href", "/login?negocio=plataforma");
    expect(screen.getByText(/en piloto con pocos prestamistas/i)).toBeInTheDocument();
    expect(screen.queryByText("Próximamente")).not.toBeInTheDocument();
  });
});

describe("solicitar acceso como prestamista", () => {
  it("envía los datos con el teléfono y el RTN sin letras y con su formato, y confirma sin prometer aprobación", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      "GET /auth/me": { status: 401, body: { error: { code: "UNAUTHORIZED", message: "x" } } },
      "POST /public/lender-applications": { status: 201, body: { id: "x" } },
    });

    renderAt("/prestamistas/solicitar");
    await user.type(await screen.findByLabelText("Nombre de tu negocio"), "Créditos Hermanos Pérez");
    await user.type(screen.getByLabelText("Tu nombre completo"), "Carlos Pérez");
    await user.type(screen.getByLabelText(/^Correo/), "carlos@ejemplo.com");
    await user.type(screen.getByLabelText(/^Teléfono/), "9988abc7766");
    await user.type(screen.getByLabelText(/^RTN/), "0801-1985-123456");
    await user.selectOptions(screen.getByLabelText("Departamento"), "Copán");
    await user.click(screen.getByRole("checkbox", { name: /Acepto las condiciones/i }));
    await user.click(screen.getByRole("button", { name: "Enviar solicitud" }));

    await screen.findByRole("heading", { name: "¡Recibimos tu solicitud!" });
    expect(screen.getByText(/Esto no es una aprobación/i)).toBeInTheDocument();
    expect(server.last("POST", "/public/lender-applications")!.body).toMatchObject({
      businessName: "Créditos Hermanos Pérez",
      email: "carlos@ejemplo.com",
      phone: "9988-7766",
      rtn: "0801-1985-123456",
      department: "Copán",
      acceptTerms: true,
      website: "",
    });
  });

  it("muestra el motivo si el servidor rechaza la solicitud", async () => {
    const user = userEvent.setup();
    mockServer({
      "GET /auth/me": { status: 401, body: { error: { code: "UNAUTHORIZED", message: "x" } } },
      "POST /public/lender-applications": { status: 409, body: { error: { code: "CONFLICT", message: "Ya recibimos una solicitud con ese correo." } } },
    });

    renderAt("/prestamistas/solicitar");
    await user.click(await screen.findByRole("button", { name: "Enviar solicitud" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Ya recibimos una solicitud con ese correo.");
  });
});

describe("panel de plataforma", () => {
  it("el administrador de plataforma entra directo a su panel y ve solo la opción de plataforma", async () => {
    mockServer({
      "GET /auth/me": { body: { user: admin } },
      "GET /platform/applications": { body: { applications: [application] } },
    });

    renderAt("/");

    expect(await screen.findByRole("heading", { name: "Plataforma" })).toBeInTheDocument();
    expect(await screen.findByText("Créditos Hermanos Pérez")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Préstamos" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Clientes" })).not.toBeInTheDocument();
  });

  it("verifica una solicitud y muestra la contraseña provisional una sola vez", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      "GET /auth/me": { body: { user: admin } },
      "GET /platform/applications": { body: { applications: [application] } },
      "POST /platform/applications/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/verify": {
        body: { lender: { organizationId: lender.id, slug: "creditos-hermanos-perez", ownerEmail: "carlos@ejemplo.com", temporaryPassword: "ClaveTemporal12" } },
      },
    });

    renderAt("/plataforma");
    await user.click(await screen.findByRole("button", { name: "Revisar" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("08011985123456")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Verificar y crear su espacio" }));

    const done = await screen.findByRole("dialog");
    expect(within(done).getByText("ClaveTemporal12")).toBeInTheDocument();
    expect(within(done).getByText(/una sola vez/i)).toBeInTheDocument();
    expect(within(done).getByText("/l/creditos-hermanos-perez")).toBeInTheDocument();
    expect(server.calls.filter((call) => call.method === "POST")).toHaveLength(1);
  });

  it("rechazar exige escribir el motivo", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      "GET /auth/me": { body: { user: admin } },
      "GET /platform/applications": { body: { applications: [application] } },
      "POST /platform/applications/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/reject": { body: { application: { ...application, status: "REJECTED" } } },
    });

    renderAt("/plataforma");
    await user.click(await screen.findByRole("button", { name: "Revisar" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Rechazar" }));
    await user.type(within(dialog).getByLabelText("Motivo del rechazo"), "No presentó su permiso municipal");
    await user.click(within(dialog).getByRole("button", { name: "Confirmar rechazo" }));

    await waitFor(() => expect(server.last("POST", "/platform/applications/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/reject")).toBeDefined());
    expect(server.last("POST", "/platform/applications/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/reject")!.body).toEqual({ note: "No presentó su permiso municipal" });
  });

  it("la lista de prestamistas trae conteos y permite suspender", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      "GET /auth/me": { body: { user: admin } },
      "GET /platform/applications": { body: { applications: [] } },
      "GET /platform/organizations": { body: { organizations: [lender] } },
      [`POST /platform/organizations/${lender.id}/suspend`]: { body: { ok: true } },
    });

    renderAt("/plataforma");
    await user.click(await screen.findByRole("tab", { name: "Prestamistas" }));

    expect(await screen.findByText("Crédito Inteligente")).toBeInTheDocument();
    expect(screen.getByText("Nunca los datos de sus clientes.", { exact: false })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Suspender" }));

    await waitFor(() => expect(server.last("POST", `/platform/organizations/${lender.id}/suspend`)).toBeDefined());
  });

  it("un dueño de prestamista no ve la opción de plataforma en su menú", async () => {
    mockServer({ "GET /auth/me": { body: { user: owner } }, "GET /dashboard": { status: 404, body: { error: { code: "NOT_FOUND", message: "x" } } } });

    renderAt("/");

    await screen.findByRole("link", { name: "Clientes" });
    expect(screen.queryByRole("link", { name: "Plataforma" })).not.toBeInTheDocument();
  });
});

describe("entrar por la dirección de un prestamista", () => {
  it("manda el prestamista al iniciar sesión y muestra a qué negocio entra el cliente", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      "GET /auth/me": { status: 401, body: { error: { code: "UNAUTHORIZED", message: "x" } } },
      "GET /public/apply/credito-inteligente": { body: { organizationName: "Crédito Inteligente", version: 1, questions: [] } },
      "POST /auth/login": { body: { user: { id: "u-client", fullName: "María", role: "CLIENT", email: null, phone: "99887766", permissions: ["portal:read"] } } },
      "GET /portal/loans": { body: { loans: [] } },
    });

    renderAt("/login?negocio=credito-inteligente");
    expect(await screen.findByText("Entras a Crédito Inteligente.")).toBeInTheDocument();
    await user.type(screen.getByLabelText("Correo o teléfono"), "99887766");
    await user.type(screen.getByLabelText("Contraseña"), "una-clave-larga-123");
    await user.click(screen.getByRole("button", { name: "Entrar" }));

    await waitFor(() => expect(server.last("POST", "/auth/login")).toBeDefined());
    expect(server.last("POST", "/auth/login")!.body).toEqual({ login: "99887766", password: "una-clave-larga-123", organization: "credito-inteligente" });
  });

  it("sin dirección de prestamista, el inicio de sesión no envía ningún negocio", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      "GET /auth/me": { status: 401, body: { error: { code: "UNAUTHORIZED", message: "x" } } },
      "POST /auth/login": { status: 401, body: { error: { code: "UNAUTHORIZED", message: "Credenciales incorrectas" } } },
    });

    renderAt("/login");
    await user.type(await screen.findByLabelText("Correo o teléfono"), "dueno@credismart.app");
    await user.type(screen.getByLabelText("Contraseña"), "una-clave-larga-123");
    await user.click(screen.getByRole("button", { name: "Entrar" }));

    await screen.findByRole("alert");
    expect(server.last("POST", "/auth/login")!.body).toEqual({ login: "dueno@credismart.app", password: "una-clave-larga-123" });
  });

  it("una dirección de prestamista que no existe avisa y deja intentar con el acceso normal", async () => {
    mockServer({
      "GET /auth/me": { status: 401, body: { error: { code: "UNAUTHORIZED", message: "x" } } },
      "GET /public/apply/nada": { status: 404, body: { error: { code: "NOT_FOUND", message: "x" } } },
    });

    renderAt("/login?negocio=nada");

    expect(await screen.findByText(/Esta dirección de prestamista no existe/i)).toBeInTheDocument();
  });
});

describe("cuentas: soporte de la plataforma", () => {
  const juan: AccountView = { id: "11111111-1111-4111-8111-111111111111", fullName: "Juan Pérez", role: "APPLICANT", organizationName: "CrediSmart (plataforma)", email: null, phone: "99887766", status: "ACTIVE" };
  const dueno: AccountView = { id: "22222222-2222-4222-8222-222222222222", fullName: "Carlos Pérez", role: "OWNER", organizationName: "Créditos Hermanos Pérez", email: "carlos@ejemplo.com", phone: null, status: "ACTIVE" };

  async function abrirCuentas(user: ReturnType<typeof userEvent.setup>, extra: Parameters<typeof mockServer>[0] = {}) {
    const server = mockServer({
      "GET /auth/me": { body: { user: admin } },
      "GET /platform/applications": { body: { applications: [] } },
      "GET /platform/accounts": { body: { accounts: [juan, dueno] } },
      ...extra,
    });
    renderAt("/");
    await user.click(await screen.findByRole("tab", { name: "Cuentas" }));
    await user.type(screen.getByLabelText("Nombre, teléfono, correo o negocio"), "pérez");
    await user.click(screen.getByRole("button", { name: "Buscar" }));
    await screen.findByText("Juan Pérez");
    return server;
  }

  it("busca cuentas y muestra contacto, tipo y negocio, sin ninguna cartera", async () => {
    const user = userEvent.setup();
    const server = await abrirCuentas(user);

    expect(screen.getByText("Solicitante")).toBeInTheDocument();
    expect(screen.getByText("Dueño de prestamista")).toBeInTheDocument();
    expect(screen.getByText("carlos@ejemplo.com")).toBeInTheDocument();
    expect(server.calls.some((call) => call.path === "/platform/accounts")).toBe(true);
  });

  it("restablece una contraseña y la muestra una sola vez para copiarla", async () => {
    const user = userEvent.setup();
    const server = await abrirCuentas(user, {
      "POST /platform/accounts/11111111-1111-4111-8111-111111111111/reset-password": { body: { reset: { userId: juan.id, fullName: "Juan Pérez", temporaryPassword: "Prov-Abc123xyz" } } },
    });

    await user.click(within(screen.getByText("Juan Pérez").closest("tr")!).getByRole("button", { name: "Restablecer contraseña" }));

    expect(await screen.findByText("Prov-Abc123xyz")).toBeInTheDocument();
    expect(screen.getByText(/una sola vez/i)).toBeInTheDocument();
    expect(server.last("POST", `/platform/accounts/${juan.id}/reset-password`)).toBeDefined();
  });

  it("suspende solo a solicitantes: el dueño no tiene ese botón", async () => {
    const user = userEvent.setup();
    const server = await abrirCuentas(user, { [`POST /platform/accounts/${juan.id}/suspend`]: { body: { ok: true } } });

    expect(within(screen.getByText("Carlos Pérez").closest("tr")!).queryByRole("button", { name: "Suspender" })).not.toBeInTheDocument();
    await user.click(within(screen.getByText("Juan Pérez").closest("tr")!).getByRole("button", { name: "Suspender" }));

    await waitFor(() => expect(server.last("POST", `/platform/accounts/${juan.id}/suspend`)).toBeDefined());
  });
});

describe("plataforma: mercado y planes", () => {
  const metrics: MarketMetricsView = {
    generatedAt: "2026-12-05T18:00:00Z",
    lenders: { verified: 3, suspended: 0, pendingApplications: 1, byPlan: [{ plan: null, count: 1 }, { plan: "PRUEBA", count: 2 }] },
    applicants: { active: 4 },
    requests: { total: 4, open: 1, accepted: 2, expired: 1, cancelled: 0, last30Days: 4, withOffers: 3 },
    offers: { total: 6, averageAprBp: 9800, acceptedAverageAprBp: 9036, averageHoursToFirstOffer: 2.5 },
    handoffs: { pending: 1, approved: 1, rejected: 0 },
    departments: [
      { department: "Olancho", openRequests: 1, verifiedLenders: 0 },
      { department: "Copán", openRequests: 0, verifiedLenders: 3 },
    ],
  };
  const pending: ModerationRequestView = {
    id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    applicantName: "Juan Pérez",
    amountCents: 1_500_000,
    installments: 6,
    paymentFrequency: "BIWEEKLY",
    purpose: "Mi DNI es 0801199012345",
    department: "Olancho",
    municipality: null,
    status: "OPEN",
    createdOn: "2026-12-05",
    expiresOn: "2026-12-12",
    offersCount: 0,
  };

  it("muestra las métricas del mercado y avisa dónde hay demanda sin prestamistas", async () => {
    const user = userEvent.setup();
    mockServer({
      "GET /auth/me": { body: { user: admin } },
      "GET /platform/applications": { body: { applications: [] } },
      "GET /platform/market/metrics": { body: { metrics } },
      "GET /platform/market/requests": { body: { requests: [pending] } },
    });

    renderAt("/");
    await user.click(await screen.findByRole("tab", { name: "Mercado" }));

    expect(await screen.findByText("Solicitudes con al menos una oferta")).toBeInTheDocument();
    expect(screen.getByText("75 %")).toBeInTheDocument();
    expect(screen.getByText("67 %")).toBeInTheDocument();
    expect(screen.getByText("2.5 h")).toBeInTheDocument();
    expect(screen.getByText("Sin prestamistas: nadie responde")).toBeInTheDocument();
    expect(screen.getByText(/Piloto \(sin límites\) 1 · Prueba 2/)).toBeInTheDocument();
  });

  it("cierra una solicitud con un motivo que la persona leerá", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      "GET /auth/me": { body: { user: admin } },
      "GET /platform/applications": { body: { applications: [] } },
      "GET /platform/market/metrics": { body: { metrics } },
      "GET /platform/market/requests": { body: { requests: [pending] } },
      [`POST /platform/market/requests/${pending.id}/close`]: { body: { ok: true } },
    });

    renderAt("/");
    await user.click(await screen.findByRole("tab", { name: "Mercado" }));
    await user.click(await screen.findByRole("button", { name: "Cerrar" }));
    const confirm = screen.getByRole("button", { name: "Cerrar solicitud" });
    expect(confirm).toBeDisabled();
    await user.type(screen.getByLabelText("Motivo (la persona lo leerá)"), "Escribiste tu DNI: publica de nuevo sin datos personales.");
    await user.click(confirm);

    await screen.findByText("Solicitud cerrada. La persona recibió el motivo.");
    expect(server.last("POST", `/platform/market/requests/${pending.id}/close`)!.body).toEqual({ reason: "Escribiste tu DNI: publica de nuevo sin datos personales." });
  });

  it("cambia el plan de un prestamista desde la lista", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      "GET /auth/me": { body: { user: admin } },
      "GET /platform/applications": { body: { applications: [] } },
      "GET /platform/organizations": { body: { organizations: [lender] } },
      [`POST /platform/organizations/${lender.id}/plan`]: { body: { ok: true } },
    });

    renderAt("/");
    await user.click(await screen.findByRole("tab", { name: "Prestamistas" }));
    const select = await screen.findByLabelText("Plan de Crédito Inteligente");
    expect(select).toHaveValue("");
    await user.selectOptions(select, "BASICO");

    await waitFor(() => expect(server.last("POST", `/platform/organizations/${lender.id}/plan`)!.body).toEqual({ plan: "BASICO" }));
  });
});

describe("tu plan (dueño del prestamista)", () => {
  it("en Configuración ve su plan, los límites y cuánto usa, y lo que está lleno se marca", async () => {
    mockServer({
      "GET /auth/me": { body: { user: owner } },
      "GET /settings": {
        body: { settings: { name: "Créditos Uno", rtn: null, permitNumber: null, address: null, phone: null, aprCapBp: null, loanDefaults: null, riskLimits: null } },
      },
      "GET /plan": { body: { plan: { plan: "PRUEBA", planName: "Prueba", maxOpenLoans: 5, maxStaffUsers: 1, openLoans: 3, staffUsers: 1 } } },
    });

    renderAt("/configuracion");

    expect(await screen.findByRole("heading", { name: "Tu plan: Prueba" })).toBeInTheDocument();
    expect(screen.getByText("3 de 5 préstamos abiertos (por firmar o activos)")).not.toHaveClass("full");
    expect(screen.getByText("1 de 1 usuario del equipo")).toHaveClass("full");
  });
});
