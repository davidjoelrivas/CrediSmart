import type { DashboardView, LoanDetailView, PaymentLocationView, RouteStopView } from "@app/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { requestOf } from "./pages/SettingsPage";
import { collector, loanDetail, mockServer, owner, renderAt } from "./test-utils";

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => vi.unstubAllGlobals());

const stop = (overrides: Partial<RouteStopView>): RouteStopView => ({
  loanId: "11111111-1111-4111-8111-111111111111",
  loanCode: "PR-0001",
  borrowerId: "22222222-2222-4222-8222-222222222222",
  borrowerName: "María Fernanda López",
  phone: "99887766",
  address: "Barrio El Centro, San Nicolás",
  dueNowCents: 275_000,
  daysOverdue: 0,
  contactedToday: false,
  promisedOn: null,
  promisedAmountCents: null,
  reason: "DUE_TODAY",
  ...overrides,
});

describe("ruta del día", () => {
  it("muestra las paradas en orden con cómo contactar y por qué van ahí", async () => {
    mockServer({
      "GET /auth/me": { body: { user: collector } },
      "GET /route/today": {
        body: {
          stops: [
            stop({ loanId: "a1111111-1111-4111-8111-111111111111", borrowerName: "Ana Mejía", reason: "PROMISED_TODAY", promisedOn: "2026-12-01", promisedAmountCents: 100_000, daysOverdue: 3, loanCode: "PR-0002" }),
            stop({ loanId: "b1111111-1111-4111-8111-111111111111", borrowerName: "Carlos Reyes", reason: "OVERDUE", daysOverdue: 12, loanCode: "PR-0003", contactedToday: true, phone: null, address: null }),
            stop({}),
          ],
        },
      },
    });
    renderAt("/ruta");

    await screen.findByText("Ana Mejía");
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows).toHaveLength(3);
    expect(within(rows[0]!).getByText("Ana Mejía")).toBeInTheDocument();
    expect(within(rows[0]!).getByText("Prometió pagar hoy")).toBeInTheDocument();
    expect(within(rows[1]!).getByText("12 días de atraso")).toBeInTheDocument();
    expect(within(rows[1]!).getByText("Contactado hoy")).toBeInTheDocument();
    expect(within(rows[1]!).queryByText("Llamar")).not.toBeInTheDocument();
    expect(within(rows[2]!).getByRole("link", { name: "Llamar" })).toHaveAttribute("href", "tel:99887766");
    expect(within(rows[2]!).getByRole("link", { name: "WhatsApp" }).getAttribute("href")).toContain("wa.me/50499887766");
    expect(within(rows[2]!).getByRole("link", { name: "Barrio El Centro, San Nicolás" }).getAttribute("href")).toContain("google.com/maps/search");
  });

  it("sin nada por cobrar lo dice con claridad", async () => {
    mockServer({ "GET /auth/me": { body: { user: collector } }, "GET /route/today": { body: { stops: [] } } });
    renderAt("/ruta");

    expect(await screen.findByText("No hay nada por cobrar hoy")).toBeInTheDocument();
  });
});

describe("alertas del tablero y sus límites", () => {
  it("el tablero muestra cada alerta con su explicación y un enlace para cambiar los límites", async () => {
    const dashboard = {
      asOf: "2026-12-01",
      capital: { cashCents: 3_825_000, portfolioCents: 100_000_000, totalCents: 103_825_000 },
      income: { interestCents: 0, lateFeeCents: 0, netIncomeCents: 0, collectedThisMonthCents: 0 },
      loans: { active: 1, pendingSignature: 0, paidOff: 0, total: 1 },
      risk: { outstandingPrincipalCents: 100_000_000, overdueLoans: 0, overdueAmountCents: 0, par7Bp: 0, par30Bp: 0 },
      exposure: { largestBorrowerName: "Yorleni Sosa", largestBorrowerCents: 100_000_000, concentrationBp: 9500, liquidityDays: 3 },
      alerts: [
        { code: "CONCENTRATION", level: "WARNING", title: "Mucho dinero en una sola persona", detail: "Yorleni Sosa tiene el 95 % de tu capital y tu límite es 30 %." },
        { code: "LIQUIDITY", level: "WARNING", title: "Tu caja alcanza para pocos días", detail: "Tu caja cubre 3 días de desembolsos y tu mínimo es 7." },
      ],
      topOverdue: [],
      upcoming: [],
      recentPayments: [],
    } as unknown as DashboardView;
    mockServer({ "GET /auth/me": { body: { user: owner } }, "GET /dashboard": { body: dashboard } });
    renderAt("/");

    expect(await screen.findByText("Mucho dinero en una sola persona.")).toBeInTheDocument();
    expect(screen.getByText(/Yorleni Sosa tiene el 95 % de tu capital/)).toBeInTheDocument();
    expect(screen.getByText("Tu caja alcanza para pocos días.")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "Cambiar mis límites" })[0]).toHaveAttribute("href", "/configuracion");
  });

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

  it("los límites se convierten a puntos base y días, y vacíos quitan las alertas", () => {
    expect(requestOf({ ...base, maxConcentration: "30", minLiquidityDays: "7" })).toMatchObject({ riskLimits: { maxConcentrationBp: 3000, minLiquidityDays: 7 } });
    expect(requestOf({ ...base, maxConcentration: "25.5" })).toMatchObject({ riskLimits: { maxConcentrationBp: 2550, minLiquidityDays: null } });
    expect(requestOf({ ...base })).toMatchObject({ riskLimits: null });
  });

  it("rechaza límites que no tienen sentido", () => {
    for (const bad of [{ maxConcentration: "0" }, { maxConcentration: "150" }, { maxConcentration: "abc" }, { minLiquidityDays: "0" }, { minLiquidityDays: "1.5" }, { minLiquidityDays: "500" }]) {
      expect(typeof requestOf({ ...base, ...bad })).toBe("string");
    }
  });
});

describe("ubicación al cobrar", () => {
  const loan = loanDetail as LoanDetailView;
  const payment = { ...loan.payments[0], id: "99999999-9999-4999-8999-999999999999" } as LoanDetailView["payments"][number];
  const paid = { status: 201, body: { paymentId: "p1", replayed: false, receipt: { folio: 1, verificationCode: "ABC" }, loanStatus: "ACTIVE" } };

  function setGeolocation(impl: ((ok: (position: object) => void, fail: () => void) => void) | undefined) {
    Object.defineProperty(globalThis.navigator, "geolocation", { configurable: true, value: impl ? { getCurrentPosition: impl } : undefined });
  }

  async function openPaymentModal() {
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Registrar pago" }));
    return { user, dialog: await screen.findByRole("dialog") };
  }

  it("por defecto no pide ni envía ubicación; solo si se marca la casilla", async () => {
    const asked = vi.fn((ok: (position: object) => void) => ok({ coords: { latitude: 14.5123456789, longitude: -88.9, accuracy: 18.4 } }));
    setGeolocation(asked);
    const server = mockServer({ "GET /auth/me": { body: { user: collector } }, [`GET /loans/${loan.id}`]: { body: { loan } }, "POST /payments": paid });
    renderAt(`/prestamos/${loan.id}`);

    const { user, dialog } = await openPaymentModal();
    expect(within(dialog).getByRole("checkbox", { name: /Guardar mi ubicación/ })).not.toBeChecked();
    await user.click(within(dialog).getByRole("button", { name: "Registrar pago" }));

    await waitFor(() => expect(server.last("POST", "/payments")).toBeDefined());
    expect(server.last("POST", "/payments")!.body).not.toHaveProperty("location");
    expect(asked).not.toHaveBeenCalled();
  });

  it("con la casilla marcada envía la ubicación", async () => {
    setGeolocation((ok) => ok({ coords: { latitude: 14.5123456, longitude: -88.9, accuracy: 18.4 } }));
    const server = mockServer({ "GET /auth/me": { body: { user: collector } }, [`GET /loans/${loan.id}`]: { body: { loan } }, "POST /payments": paid });
    renderAt(`/prestamos/${loan.id}`);

    const { user, dialog } = await openPaymentModal();
    await user.click(within(dialog).getByRole("checkbox", { name: /Guardar mi ubicación/ }));
    await user.click(within(dialog).getByRole("button", { name: "Registrar pago" }));

    await waitFor(() => expect(server.last("POST", "/payments")).toBeDefined());
    expect((server.last("POST", "/payments")!.body as { location: object }).location).toEqual({ latitude: 14.5123456, longitude: -88.9, accuracyM: 18 });
  });

  it("si el teléfono niega la ubicación, el cobro se registra sin ella y avisa", async () => {
    setGeolocation((_ok, fail) => fail());
    const server = mockServer({ "GET /auth/me": { body: { user: collector } }, [`GET /loans/${loan.id}`]: { body: { loan } }, "POST /payments": paid });
    renderAt(`/prestamos/${loan.id}`);

    const { user, dialog } = await openPaymentModal();
    await user.click(within(dialog).getByRole("checkbox", { name: /Guardar mi ubicación/ }));
    await user.click(within(dialog).getByRole("button", { name: "Registrar pago" }));

    await waitFor(() => expect(server.last("POST", "/payments")).toBeDefined());
    expect(server.last("POST", "/payments")!.body).not.toHaveProperty("location");
    expect(await screen.findByText(/No se pudo leer tu ubicación/)).toBeInTheDocument();
  });

  it("solo el dueño ve dónde se cobró cada pago", async () => {
    const location: PaymentLocationView = { paymentId: payment.id, latitude: 14.5123, longitude: -88.9, accuracyM: 18, receivedOn: payment.receivedOn };
    const server = mockServer({
      "GET /auth/me": { body: { user: owner } },
      [`GET /loans/${loan.id}`]: { body: { loan: { ...loan, payments: [payment] } } },
      [`GET /loans/${loan.id}/locations`]: { body: { locations: [location] } },
    });
    renderAt(`/prestamos/${loan.id}`);

    const link = await screen.findByRole("link", { name: "Ver dónde se cobró" });
    expect(link.getAttribute("href")).toContain("maps?q=14.5123,-88.9");
    expect(server.last("GET", `/loans/${loan.id}/locations`)).toBeDefined();
  });

  it("el cobrador no consulta ni ve las ubicaciones", async () => {
    const server = mockServer({ "GET /auth/me": { body: { user: collector } }, [`GET /loans/${loan.id}`]: { body: { loan: { ...loan, payments: [payment] } } } });
    renderAt(`/prestamos/${loan.id}`);

    await screen.findByRole("button", { name: "Registrar pago" });
    expect(server.last("GET", `/loans/${loan.id}/locations`)).toBeUndefined();
    expect(screen.queryByRole("link", { name: "Ver dónde se cobró" })).not.toBeInTheDocument();
  });
});
