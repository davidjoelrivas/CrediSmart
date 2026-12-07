import type { CertificateView, PaymentNoticeView, SessionUser } from "@app/contracts";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { client, mockServer, owner, renderAt } from "./test-utils";

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => vi.unstubAllGlobals());

const noNotifications = { "GET /notifications": { body: { unread: 0, notifications: [] } } };
const noSession = { "GET /auth/me": { status: 401, body: { error: { code: "UNAUTHORIZED", message: "x" } } } };
const admin: SessionUser = { id: "u-admin", fullName: "Admin Plataforma", role: "PLATFORM_ADMIN", email: "admin@plataforma.test", phone: null, permissions: ["platform:manage"] };
const applicant: SessionUser = { id: "u-juan", fullName: "Juan Pérez", role: "APPLICANT", email: null, phone: "99887766", permissions: ["marketplace:request"] };
const enabledTwoFactor = { "GET /account/two-factor": { body: { twoFactor: { enabled: true, required: true, backupCodesLeft: 10 } } } };

const invoice = { id: "11111111-1111-4111-8111-111111111111", organizationId: "o-1", organizationName: "Créditos Uno", period: "2026-12", plan: "BASICO", planName: "Básico", amountCents: 50_000, status: "PENDING", overdue: false, issuedOn: "2026-12-05", dueOn: "2026-12-15", paidOn: null, paymentMethod: null, paymentReference: null, voidReason: null };
const notice = (over: Partial<PaymentNoticeView> = {}): PaymentNoticeView => ({
  id: "22222222-2222-4222-8222-222222222222",
  invoiceId: invoice.id,
  organizationId: "o-1",
  organizationName: "Créditos Uno",
  period: "2026-12",
  amountCents: 50_000,
  method: "TRANSFER",
  reference: "TRX-889900",
  paidOn: "2026-12-05",
  note: null,
  status: "PENDING",
  decidedOn: null,
  decisionNote: null,
  createdOn: "2026-12-05",
  hasVoucher: false,
  ...over,
});
const subscription = (invoices: object[] = [invoice]) => ({ body: { subscription: { plan: "BASICO", planName: "Básico", monthlyPriceCents: 50_000, dueCents: 50_000, overdueCount: 0, invoices } } });
const settingsMocks = {
  "GET /auth/me": { body: { user: owner } },
  ...noNotifications,
  "GET /settings": { body: { settings: { name: "Créditos Uno", rtn: null, permitNumber: null, address: null, phone: null, aprCapBp: null, loanDefaults: null, riskLimits: null } } },
  "GET /plan": { body: { plan: { plan: "BASICO", planName: "Básico", maxOpenLoans: 50, maxStaffUsers: 2, openLoans: 3, staffUsers: 1 } } },
  "GET /branding": { body: { branding: { color: null, hasLogo: false } } },
};

describe("pagar la suscripción por transferencia", () => {
  it("el prestamista ve a dónde pagar y avisa su pago con la referencia", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      ...settingsMocks,
      "GET /billing": subscription(),
      "GET /billing/notices": { body: { notices: [] } },
      "GET /billing/payment-accounts": { body: { accounts: [{ id: "a-1", bankName: "Banco Atlántida", holderName: "CrediSmart S. de R. L.", accountNumber: "1234-5678", accountType: "CHECKING", active: true }] } },
      "POST /billing/invoices/11111111-1111-4111-8111-111111111111/notice": { status: 201, body: { notice: notice() } },
    });
    renderAt("/configuracion");

    expect(await screen.findByText("Banco Atlántida", { exact: false })).toBeInTheDocument();
    expect(screen.getByText(/CrediSmart S\. de R\. L\. · 1234-5678/)).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Ya pagué" }));
    const dialog = await screen.findByRole("dialog");
    const send = within(dialog).getByRole("button", { name: "Avisar mi pago" });
    expect(send).toBeDisabled();
    await user.type(within(dialog).getByLabelText("Número de la transferencia o del depósito"), "TRX-889900");
    await user.click(send);

    await waitFor(() => expect(server.last("POST", `/billing/invoices/${invoice.id}/notice`)?.body).toMatchObject({ method: "TRANSFER", reference: "TRX-889900" }));
    expect(server.last("POST", `/billing/invoices/${invoice.id}/notice`)?.body).not.toHaveProperty("voucher");
  });

  it("con un aviso por revisar no se ofrece avisar de nuevo, y uno rechazado muestra el motivo", async () => {
    mockServer({
      ...settingsMocks,
      "GET /billing": subscription(),
      "GET /billing/notices": { body: { notices: [notice()] } },
      "GET /billing/payment-accounts": { body: { accounts: [] } },
    });
    const first = renderAt("/configuracion");
    expect(await screen.findByText("Aviso por revisar")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Ya pagué" })).not.toBeInTheDocument();
    first.unmount();

    mockServer({
      ...settingsMocks,
      "GET /billing": subscription(),
      "GET /billing/notices": { body: { notices: [notice({ status: "REJECTED", decisionNote: "No aparece en el banco" })] } },
      "GET /billing/payment-accounts": { body: { accounts: [] } },
    });
    renderAt("/configuracion");
    expect(await screen.findByText("No aparece en el banco")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ya pagué" })).toBeInTheDocument();
  });

  const platformMocks = {
    "GET /auth/me": { body: { user: admin } },
    ...enabledTwoFactor,
    ...noNotifications,
    "GET /platform/applications": { body: { applications: [] } },
    "GET /platform/billing/summary": { body: { summary: { pendingCents: 50_000, overdueCents: 0, overdueCount: 0, paidThisMonthCents: 0 } } },
    "GET /platform/billing/prices": { body: { prices: { PRUEBA: null, BASICO: 50_000, PROFESIONAL: null, EMPRESARIAL: null } } },
    "GET /platform/billing/invoices": { body: { invoices: [invoice], page: { total: 1, limit: 25, offset: 0 } } },
    "GET /platform/payment-accounts": { body: { accounts: [] } },
  };

  it("la plataforma confirma un aviso y la lista se actualiza", async () => {
    const user = userEvent.setup();
    let pending = [notice({ hasVoucher: true })];
    const server = mockServer({
      ...platformMocks,
      "GET /platform/billing/notices": () => ({ body: { notices: pending, page: { total: pending.length, limit: 25, offset: 0 } } }),
      "POST /platform/billing/notices/22222222-2222-4222-8222-222222222222/confirm": () => {
        pending = [];
        return { body: { notice: notice({ status: "CONFIRMED" }) } };
      },
    });
    renderAt("/");
    await user.click(await screen.findByRole("tab", { name: "Facturación" }));

    const row = (await screen.findByText("TRX-889900")).closest("tr")!;
    expect(within(row).getByText("Créditos Uno")).toBeInTheDocument();
    expect(within(row).getByRole("link", { name: "Ver comprobante" })).toHaveAttribute("href", "/api/v1/platform/billing/notices/22222222-2222-4222-8222-222222222222/voucher");
    await user.click(within(row).getByRole("button", { name: "Confirmar pago" }));

    await waitFor(() => expect(server.last("POST", "/platform/billing/notices/22222222-2222-4222-8222-222222222222/confirm")).toBeDefined());
    expect(await screen.findByText("No hay avisos por revisar")).toBeInTheDocument();
  });

  it("para rechazar hay que escribir el motivo", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      ...platformMocks,
      "GET /platform/billing/notices": { body: { notices: [notice()], page: { total: 1, limit: 25, offset: 0 } } },
      "POST /platform/billing/notices/22222222-2222-4222-8222-222222222222/reject": { body: { notice: notice({ status: "REJECTED" }) } },
    });
    renderAt("/");
    await user.click(await screen.findByRole("tab", { name: "Facturación" }));
    await user.click(await screen.findByRole("button", { name: "Rechazar" }));

    const dialog = await screen.findByRole("dialog");
    const submit = within(dialog).getByRole("button", { name: "Rechazar aviso" });
    expect(submit).toBeDisabled();
    await user.type(within(dialog).getByLabelText("Motivo"), "No aparece en el banco");
    await user.click(submit);
    await waitFor(() => expect(server.last("POST", "/platform/billing/notices/22222222-2222-4222-8222-222222222222/reject")?.body).toEqual({ note: "No aparece en el banco" }));
  });
});

describe("marca del negocio", () => {
  it("el dueño elige su color y lo guarda; también puede volver al de CrediSmart", async () => {
    const user = userEvent.setup();
    let color: string | null = null;
    const server = mockServer({
      ...settingsMocks,
      "GET /branding": () => ({ body: { branding: { color, hasLogo: false } } }),
      "PUT /branding/color": (call) => {
        color = (call.body as { color: string | null }).color;
        return { body: { branding: { color, hasLogo: false } } };
      },
      "GET /billing": subscription([]),
      "GET /billing/notices": { body: { notices: [] } },
      "GET /billing/payment-accounts": { body: { accounts: [] } },
    });
    renderAt("/configuracion");

    const card = (await screen.findByText("Marca de tu negocio")).closest(".card") as HTMLElement;
    const save = within(card).getByRole("button", { name: "Guardar color" });
    expect(save).toBeDisabled();
    fireEvent.change(within(card).getByLabelText("Color de tu negocio"), { target: { value: "#1a237e" } });
    await user.click(save);

    await waitFor(() => expect(server.last("PUT", "/branding/color")?.body).toEqual({ color: "#1a237e" }));
    await user.click(await within(card).findByRole("button", { name: "Usar el de CrediSmart" }));
    await waitFor(() => expect(server.last("PUT", "/branding/color")?.body).toEqual({ color: null }));
  });

  it("con logo lo muestra y deja quitarlo", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      ...settingsMocks,
      "GET /branding": { body: { branding: { color: "#1a237e", hasLogo: true } } },
      "DELETE /branding/logo": { body: { branding: { color: "#1a237e", hasLogo: false } } },
      "GET /billing": subscription([]),
      "GET /billing/notices": { body: { notices: [] } },
      "GET /billing/payment-accounts": { body: { accounts: [] } },
    });
    renderAt("/configuracion");
    expect(await screen.findByAltText("El logo de tu negocio")).toHaveAttribute("src", expect.stringContaining("/api/v1/branding/logo"));
    await user.click(screen.getByRole("button", { name: "Quitar el logo" }));
    await waitFor(() => expect(server.last("DELETE", "/branding/logo")).toBeDefined());
  });

  it("la entrada del prestamista muestra su logo y su color a los clientes", async () => {
    mockServer({
      ...noSession,
      "GET /public/apply/credito-uno": { body: { organizationName: "Créditos Uno", version: 1, questions: [] } },
      "GET /public/lenders/credito-uno/brand": { body: { brand: { name: "Créditos Uno", color: "#1a237e", hasLogo: true } } },
    });
    renderAt("/l/credito-uno");

    const logo = await screen.findByAltText("Logo de Créditos Uno");
    expect(logo).toHaveAttribute("src", "/api/v1/public/lenders/credito-uno/logo");
    expect((logo.closest("div[style]") as HTMLElement).style.getPropertyValue("--brand")).toBe("#1a237e");
    expect(screen.getByRole("heading", { name: "Créditos Uno" })).toBeInTheDocument();
  });

  it("sin marca, la entrada se ve como siempre; y el inicio de sesión de esa dirección usa su logo", async () => {
    mockServer({
      ...noSession,
      "GET /public/apply/credito-uno": { body: { organizationName: "Créditos Uno", version: 1, questions: [] } },
      "GET /public/lenders/credito-uno/brand": { body: { brand: { name: "Créditos Uno", color: null, hasLogo: false } } },
    });
    const first = renderAt("/l/credito-uno");
    expect(await screen.findByRole("heading", { name: "Créditos Uno" })).toBeInTheDocument();
    expect(screen.queryByAltText("Logo de Créditos Uno")).not.toBeInTheDocument();
    first.unmount();

    mockServer({
      ...noSession,
      "GET /public/apply/credito-uno": { body: { organizationName: "Créditos Uno", version: 1, questions: [] } },
      "GET /public/lenders/credito-uno/brand": { body: { brand: { name: "Créditos Uno", color: "#1a237e", hasLogo: true } } },
    });
    renderAt("/login?negocio=credito-uno");
    expect(await screen.findByAltText("Logo de Créditos Uno")).toBeInTheDocument();
  });
});

const certificate = (over: Partial<CertificateView> = {}): CertificateView => ({
  id: "33333333-3333-4333-8333-333333333333",
  code: "ABCDEFGH2345",
  borrowerId: "22222222-2222-4222-8222-222222222222",
  borrowerLabel: "María L.",
  lenderName: "Créditos Uno",
  issuedOn: "2026-12-05",
  expiresOn: "2027-03-05",
  status: "VALID",
  stats: { dueInstallments: 4, paidOnTime: 3, paidLate: 1, unpaidOverdue: 0, worstDaysLate: 5, paidOffLoans: 1, writtenOffLoans: 0 },
  ...over,
});
const BORROWER = "22222222-2222-4222-8222-222222222222";

describe("constancia de pagos", () => {
  it("el prestamista emite la constancia de un cliente y la anula", async () => {
    const user = userEvent.setup();
    let list: CertificateView[] = [];
    const server = mockServer({
      "GET /auth/me": { body: { user: owner } },
      ...noNotifications,
      [`GET /borrowers/${BORROWER}`]: { body: { borrower: { id: BORROWER, fullName: "María López", nationalIdMasked: "****-****-12345", phone: "99887766", address: null, status: "ACTIVE", privacyConsentOn: "2026-11-27", createdOn: "2026-11-27", collectorId: null } } },
      "GET /loans": { body: { loans: [] } },
      "GET /users": { body: { users: [] } },
      [`GET /borrowers/${BORROWER}/certificates`]: () => ({ body: { certificates: list } }),
      [`POST /borrowers/${BORROWER}/certificates`]: () => {
        list = [certificate()];
        return { status: 201, body: { certificate: list[0] } };
      },
      "POST /certificates/33333333-3333-4333-8333-333333333333/revoke": () => {
        list = [certificate({ status: "REVOKED" })];
        return { body: { certificate: list[0] } };
      },
    });
    renderAt(`/clientes/${BORROWER}`);

    expect(await screen.findByText("Todavía no has emitido ninguna")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Emitir constancia" }));
    expect(await screen.findByText("ABCDEFGH2345")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ver e imprimir" })).toHaveAttribute("href", "/constancia/ABCDEFGH2345");

    await user.click(screen.getByRole("button", { name: "Anular" }));
    await waitFor(() => expect(server.last("POST", "/certificates/33333333-3333-4333-8333-333333333333/revoke")).toBeDefined());
    expect(await screen.findByText("Anulada")).toBeInTheDocument();
  });

  it("el cliente ve su constancia en el portal y la anula", async () => {
    const user = userEvent.setup();
    let status: CertificateView["status"] = "VALID";
    const server = mockServer({
      "GET /auth/me": { body: { user: client } },
      ...noNotifications,
      "GET /portal/loans": { body: { loans: [] } },
      "GET /portal/loan-requests": { body: { requests: [] } },
      "GET /portal/certificates": () => ({ body: { certificates: [certificate({ status })] } }),
      "POST /portal/certificates/33333333-3333-4333-8333-333333333333/revoke": () => {
        status = "REVOKED";
        return { body: { certificate: certificate({ status }) } };
      },
    });
    renderAt("/portal");

    expect(await screen.findByText("Mis constancias de pagos")).toBeInTheDocument();
    expect(screen.getByText("ABCDEFGH2345")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Anular" }));
    await waitFor(() => expect(server.last("POST", "/portal/certificates/33333333-3333-4333-8333-333333333333/revoke")).toBeDefined());
    expect(await screen.findByText("Anulada")).toBeInTheDocument();
  });

  it("cualquiera comprueba el código en una página pública, sin ver datos personales", async () => {
    mockServer({
      ...noSession,
      "GET /public/certificates/ABCDEFGH2345": { body: { certificate: { valid: true, status: "VALID", borrowerLabel: "María L.", lenderName: "Créditos Uno", issuedOn: "2026-12-05", expiresOn: "2027-03-05", stats: certificate().stats } } },
    });
    renderAt("/constancia/ABCDEFGH2345");

    expect(await screen.findByRole("heading", { name: "María L." })).toBeInTheDocument();
    expect(screen.getByText("Constancia vigente")).toBeInTheDocument();
    expect(screen.getByText("Cuotas que ya vencieron")).toBeInTheDocument();
    expect(screen.getByText(/no es una calificación ni una recomendación/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Imprimir" })).toBeInTheDocument();
  });

  it("una constancia anulada o un código que no existe se avisan con claridad", async () => {
    mockServer({
      ...noSession,
      "GET /public/certificates/ABCDEFGH2345": { body: { certificate: { valid: false, status: "REVOKED", borrowerLabel: "María L.", lenderName: "Créditos Uno", issuedOn: "2026-12-05", expiresOn: "2027-03-05", stats: certificate().stats } } },
      "GET /public/certificates/NOEXISTE1234": { status: 404, body: { error: { code: "NOT_FOUND", message: "x" } } },
    });
    const first = renderAt("/constancia/ABCDEFGH2345");
    expect(await screen.findByText("Constancia anulada")).toBeInTheDocument();
    expect(screen.getByText(/no la aceptes como prueba de pagos/)).toBeInTheDocument();
    first.unmount();

    renderAt("/constancia/NOEXISTE1234");
    expect(await screen.findByRole("heading", { name: "No encontramos esa constancia" })).toBeInTheDocument();
  });

  const request = (over: object = {}) => ({
    id: "rrrrrrrr-rrrr-4rrr-8rrr-rrrrrrrrrrr1",
    certificate: null,
    amountCents: 1_500_000,
    installments: 6,
    paymentFrequency: "BIWEEKLY",
    purpose: "Capital de trabajo",
    department: "Copán",
    municipality: null,
    status: "OPEN",
    createdOn: "2026-12-04",
    expiresOn: "2026-12-11",
    offers: [],
    acceptedLenderName: null,
    handoff: null,
    ...over,
  });

  it("el solicitante adjunta el código de su constancia y puede quitarla", async () => {
    const user = userEvent.setup();
    let attached: object | null = null;
    const server = mockServer({
      "GET /auth/me": { body: { user: applicant } },
      ...noNotifications,
      "GET /marketplace/requests/mine": () => ({ body: { requests: [request({ certificate: attached })] } }),
      "PUT /marketplace/requests/rrrrrrrr-rrrr-4rrr-8rrr-rrrrrrrrrrr1/certificate": () => {
        attached = { lenderName: "Créditos Uno", issuedOn: "2026-12-05", expiresOn: "2027-03-05", stats: certificate().stats };
        return { body: { certificate: attached } };
      },
      "DELETE /marketplace/requests/rrrrrrrr-rrrr-4rrr-8rrr-rrrrrrrrrrr1/certificate": () => {
        attached = null;
        return { body: { ok: true } };
      },
    });
    renderAt("/mercado");

    const attach = await screen.findByRole("button", { name: "Adjuntar" });
    expect(attach).toBeDisabled();
    await user.type(screen.getByLabelText("¿Tienes una constancia de pagos?"), "abcd efgh 2345");
    await user.click(attach);
    await waitFor(() => expect(server.last("PUT", "/marketplace/requests/rrrrrrrr-rrrr-4rrr-8rrr-rrrrrrrrrrr1/certificate")?.body).toEqual({ code: "abcd efgh 2345" }));
    expect(await screen.findByText(/Constancia de pagos de Créditos Uno/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Quitar mi constancia" }));
    await waitFor(() => expect(server.last("DELETE", "/marketplace/requests/rrrrrrrr-rrrr-4rrr-8rrr-rrrrrrrrrrr1/certificate")).toBeDefined());
    expect(await screen.findByLabelText("¿Tienes una constancia de pagos?")).toBeInTheDocument();
  });
});
