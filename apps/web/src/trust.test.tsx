import type { MyIdentityView, RankingView, SessionUser } from "@app/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { describeAudit } from "./lib/audit-text";
import { loanDetail, mockServer, owner, renderAt } from "./test-utils";

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => vi.unstubAllGlobals());

const noSession = { "GET /auth/me": { status: 401, body: { error: { code: "UNAUTHORIZED", message: "x" } } } };
const noNotifications = { "GET /notifications": { body: { unread: 0, notifications: [] } } };

const applicant: SessionUser = { id: "u-juan", fullName: "Juan Pérez", role: "APPLICANT", email: null, phone: "99887766", permissions: ["marketplace:request"] };
const admin: SessionUser = { id: "u-admin", fullName: "Admin Plataforma", role: "PLATFORM_ADMIN", email: "admin@plataforma.test", phone: null, permissions: ["platform:manage"] };

const ranking: RankingView = {
  generatedAt: "2026-12-10T12:00:00Z",
  marketMedianAprBp: 9000,
  minimumCompleted: 5,
  weights: { history: 30, fairCost: 25, speed: 20, fulfillment: 15, rating: 10 },
  entries: [
    {
      position: 1,
      organizationId: "o1",
      name: "Créditos del Valle",
      slug: "valle",
      kind: "LENDER",
      department: "Copán",
      municipality: "Santa Rosa",
      verifiedSince: "2026-12-01",
      score: 82,
      parts: { history: 12.4, fairCost: 20, speed: 18, fulfillment: 15, rating: 9 },
      completedLoans: 22,
      clientsRange: "20 a 50 clientes",
      averageOfferAprBp: 7000,
      averageResponseHours: 1.5,
      averageRating: 4.6,
      ratingsCount: 9,
      badges: ["Más de 20 créditos pagados", "Responde en menos de 2 horas"],
    },
  ],
};

describe("red de confianza: el negocio", () => {
  it("al escribir un DNI con alerta avisa y envía el motivo para seguir", async () => {
    const server = mockServer({
      "GET /auth/me": { body: { user: owner } },
      "GET /borrowers": { body: { borrowers: [] } },
      "POST /alerts/check": { body: { check: { openAlerts: 1, disputed: 0, lastReportedOn: "2026-11-02" } } },
      "POST /borrowers": { status: 201, body: { borrower: { id: "b1" } } },
    });
    renderAt("/clientes");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Nuevo cliente" }));
    const dialog = screen.getByRole("dialog");
    await user.type(within(dialog).getByLabelText("Nombre completo"), "Carlos Reyes");
    await user.type(within(dialog).getByLabelText("DNI"), "0501198500077");

    expect(await within(dialog).findByText(/Este DNI tiene una alerta de incumplimiento/)).toBeInTheDocument();
    expect(server.last("POST", "/alerts/check")!.body).toEqual({ nationalId: "0501198500077" });
    await user.type(within(dialog).getByLabelText(/por qué sigues adelante/), "Trae fiador con casa propia");
    await user.click(within(dialog).getByRole("checkbox"));
    await user.click(within(dialog).getByRole("button", { name: "Guardar cliente" }));

    await waitFor(() => expect(server.last("POST", "/borrowers")).toBeDefined());
    expect(server.last("POST", "/borrowers")!.body).toMatchObject({ alertAcknowledgement: "Trae fiador con casa propia" });
  });

  it("sin alertas no muestra nada ni manda motivo", async () => {
    const server = mockServer({
      "GET /auth/me": { body: { user: owner } },
      "GET /borrowers": { body: { borrowers: [] } },
      "POST /alerts/check": { body: { check: { openAlerts: 0, disputed: 0, lastReportedOn: null } } },
      "POST /borrowers": { status: 201, body: { borrower: { id: "b1" } } },
    });
    renderAt("/clientes");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Nuevo cliente" }));
    const dialog = screen.getByRole("dialog");
    await user.type(within(dialog).getByLabelText("Nombre completo"), "Carlos Reyes");
    await user.type(within(dialog).getByLabelText("DNI"), "0501198500077");
    await waitFor(() => expect(server.last("POST", "/alerts/check")).toBeDefined());
    expect(within(dialog).queryByText(/alerta de incumplimiento/)).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole("checkbox"));
    await user.click(within(dialog).getByRole("button", { name: "Guardar cliente" }));

    await waitFor(() => expect(server.last("POST", "/borrowers")).toBeDefined());
    expect(server.last("POST", "/borrowers")!.body).not.toHaveProperty("alertAcknowledgement");
  });

  it("en un préstamo atrasado más de 90 días el dueño lo reporta con confirmación", async () => {
    const overdue = { ...loanDetail, status: "ACTIVE" as const, daysOverdue: 120 };
    const server = mockServer({
      "GET /auth/me": { body: { user: owner } },
      [`GET /loans/${overdue.id}`]: { body: { loan: overdue } },
      [`GET /loans/${overdue.id}/guarantor`]: { body: { guarantor: null } },
      [`GET /loans/${overdue.id}/signed-contracts`]: { body: { documents: [] } },
      [`GET /loans/${overdue.id}/contacts`]: { body: { contacts: [] } },
      [`GET /loans/${overdue.id}/alert`]: { body: { state: { alert: null, eligible: true, reason: null } } },
      [`POST /loans/${overdue.id}/alert`]: { status: 201, body: { alert: {} } },
    });
    renderAt(`/prestamos/${overdue.id}`);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Reportar incumplimiento" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Sí, reportar" }));

    await waitFor(() => expect(server.last("POST", `/loans/${overdue.id}/alert`)).toBeDefined());
    expect(server.last("POST", `/loans/${overdue.id}/alert`)!.body).toEqual({ confirm: true });
  });

  it("la bitácora cuenta en frases lo que pasó con las alertas", () => {
    expect(describeAudit("DEFAULT_ALERT_REPORTED", { amountDueCents: 250000, daysOverdue: 95, expiresOn: "2028-12-09" })).toMatch(/L 2,500\.00 \(95 días de atraso\)/);
    expect(describeAudit("DEFAULT_ALERT_ACKNOWLEDGED", { activeAlerts: 1, reason: "Trae fiador" })).toBe(
      "Se registró a una persona que tenía 1 alerta de incumplimiento en la red. Motivo para seguir: Trae fiador.",
    );
  });
});

describe("red de confianza: quien pide crédito", () => {
  const base = {
    ...noNotifications,
    "GET /auth/me": { body: { user: applicant } },
    "GET /marketplace/requests/mine": { body: { requests: [] } },
  };

  it("sin identidad le pide DNI, fotos y consentimiento", async () => {
    const identity: MyIdentityView = { status: null, nationalIdMasked: null, submittedOn: null, reviewNote: null, alerts: [], blocked: false };
    mockServer({ ...base, "GET /marketplace/identity": { body: { identity } } });
    renderAt("/mercado");

    expect(await screen.findByText("Mi identidad")).toBeInTheDocument();
    expect(screen.getByLabelText("Foto del DNI (frente)")).toBeInTheDocument();
    expect(screen.getByLabelText("Selfie sosteniendo tu DNI")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Enviar mi identidad" })).toBeDisabled();
  });

  it("ve sus alertas, quién la reportó, y puede disputarla", async () => {
    const identity: MyIdentityView = {
      status: "VERIFIED",
      nationalIdMasked: "•••• 0077",
      submittedOn: "2026-12-01",
      reviewNote: null,
      blocked: true,
      alerts: [{ id: "al1", organizationName: "Créditos del Valle", amountDueCents: 300000, status: "ACTIVE", reportedOn: "2026-12-02", expiresOn: "2028-12-01", disputeReason: null, reviewNote: null }],
    };
    const server = mockServer({ ...base, "GET /marketplace/identity": { body: { identity } }, "POST /marketplace/alerts/al1/dispute": { body: { ok: true } } });
    renderAt("/mercado");
    const user = userEvent.setup();

    expect(await screen.findByText(/no puedes publicar solicitudes/)).toBeInTheDocument();
    expect(screen.getByText(/Créditos del Valle/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "No corresponde" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText(/Por qué no corresponde/), "Ya pagué todo, tengo los recibos");
    await user.click(within(dialog).getByRole("button", { name: "Enviar disputa" }));

    await waitFor(() => expect(server.last("POST", "/marketplace/alerts/al1/dispute")).toBeDefined());
    expect(server.last("POST", "/marketplace/alerts/al1/dispute")!.body).toEqual({ reason: "Ya pagué todo, tengo los recibos" });
  });
});

describe("ranking público", () => {
  it("muestra el índice, los sellos y de dónde sale el puntaje", async () => {
    mockServer({ ...noSession, "GET /public/ranking": { body: { ranking } } });
    renderAt("/ranking");

    expect(await screen.findByText("1. Créditos del Valle")).toBeInTheDocument();
    expect(screen.getByText("Índice de Confianza 82/100")).toBeInTheDocument();
    expect(screen.getByText("Responde en menos de 2 horas")).toBeInTheDocument();
    expect(screen.getByText(/Costo real al año típico del mercado hoy: 90/)).toBeInTheDocument();
    expect(screen.getByText("Historial: 12.4 de 30")).toBeInTheDocument();
  });

  it("filtra por departamento", async () => {
    const server = mockServer({ ...noSession, "GET /public/ranking": { body: { ranking: { ...ranking, entries: [] } } } });
    renderAt("/ranking");
    const user = userEvent.setup();

    expect(await screen.findByText("Todavía no hay negocios en el ranking")).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Filtrar por departamento"), "Copán");
    await waitFor(() => expect(server.last("GET", "/public/ranking")!.query).toContain("department=Cop"));
  });
});

describe("plataforma: confianza", () => {
  it("revisa identidades y no deja rechazar sin nota", async () => {
    const server = mockServer({
      "GET /auth/me": { body: { user: admin } },
      ...noNotifications,
      "GET /platform/lender-applications": { body: { applications: [] } },
      "GET /platform/identities": { body: { identities: [{ userId: "u-juan", fullName: "Juan Pérez", phone: "99887766", nationalIdMasked: "•••• 0077", submittedOn: "2026-12-09", openAlerts: 1 }] } },
      "GET /platform/alerts/disputed": { body: { alerts: [] } },
      "POST /platform/identities/u-juan/review": { body: { ok: true } },
    });
    renderAt("/plataforma");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("tab", { name: "Confianza" }));
    expect(await screen.findByText(/Juan Pérez · DNI •••• 0077/)).toBeInTheDocument();
    expect(screen.getByText(/Ese DNI tiene 1 alerta/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Rechazar" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Verificar" }));

    await waitFor(() => expect(server.last("POST", "/platform/identities/u-juan/review")).toBeDefined());
    expect(server.last("POST", "/platform/identities/u-juan/review")!.body).toEqual({ decision: "VERIFIED" });
  });
});
