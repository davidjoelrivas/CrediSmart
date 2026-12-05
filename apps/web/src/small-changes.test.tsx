import type { DashboardView, LendingCapacityView } from "@app/contracts";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeToggle } from "./components/theme-toggle";
import { describeAudit } from "./lib/audit-text";
import { applyTheme, chooseTheme, currentTheme, initTheme, storedTheme } from "./lib/theme";
import { collector, loanSummary, mockServer, owner, renderAt } from "./test-utils";

beforeEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
});
afterEach(() => vi.unstubAllGlobals());

const BORROWER_ID = loanSummary.borrowerId;
const borrower = { id: BORROWER_ID, fullName: "María Fernanda López", nationalIdMasked: "****-****-12345", phone: "99887766", address: null, status: "ACTIVE", privacyConsentOn: "2026-12-01", createdOn: "2026-12-01" };
const simulation = { schedule: [], totalInterestCents: 0, totalToPayCents: 0, aprBp: 17_281, aprCapBp: null, exceedsAprCap: false };

// ---------------------------------------------------------------------------------------------------------------
// Cambios 1 y 2: capital disponible al crear un préstamo
// ---------------------------------------------------------------------------------------------------------------
describe("capital disponible al crear un préstamo", () => {
  const server = (capacity: LendingCapacityView | null) =>
    mockServer({
      "GET /auth/me": { body: { user: owner } },
      "GET /borrowers": { body: { borrowers: [borrower] } },
      "POST /loans/simulate": { body: simulation },
      ...(capacity ? { "GET /loans/capacity": { body: { capacity } } } : {}),
    });

  async function fill(amount: string) {
    const user = userEvent.setup();
    await screen.findByRole("option", { name: /María Fernanda López/ });
    await user.selectOptions(screen.getByLabelText("Cliente"), BORROWER_ID);
    await user.type(screen.getByLabelText("Monto del préstamo"), amount);
    return user;
  }

  it("muestra cuánto se puede prestar y deja aprobar lo que cabe", async () => {
    server({ cashCents: 20_000_000, committedCents: 0, availableCents: 20_000_000 });
    renderAt("/prestamos/nuevo");

    await fill("10000");

    expect(await screen.findByText(/Disponible para prestar:/)).toHaveTextContent("L 200,000.00");
    await waitFor(() => expect(screen.getByRole("button", { name: "Aprobar préstamo" })).toBeEnabled());
  });

  it("con L 200,000 de capital, un millón se niega antes de enviarlo", async () => {
    server({ cashCents: 20_000_000, committedCents: 0, availableCents: 20_000_000 });
    renderAt("/prestamos/nuevo");

    await fill("1000000");

    expect(await screen.findByRole("alert")).toHaveTextContent("Este monto supera el capital disponible para prestar");
    expect(screen.getByRole("alert")).toHaveTextContent("L 200,000.00");
    expect(screen.getByRole("button", { name: "Aprobar préstamo" })).toBeDisabled();
  });

  it("lo ya prometido en préstamos pendientes se descuenta y se explica", async () => {
    server({ cashCents: 20_000_000, committedCents: 15_000_000, availableCents: 5_000_000 });
    renderAt("/prestamos/nuevo");

    await fill("60000");

    expect(await screen.findByRole("alert")).toHaveTextContent("hasta L 50,000.00");
    expect(screen.getByRole("button", { name: "Aprobar préstamo" })).toBeDisabled();
  });

  it("con el capital agotado no se aprueba ni un lempira y se ofrece registrar un aporte", async () => {
    server({ cashCents: 0, committedCents: 0, availableCents: 0 });
    renderAt("/prestamos/nuevo");

    await fill("1");

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("No hay capital disponible para prestar");
    expect(within(alert).getByRole("link", { name: "Registra un aporte de capital" })).toHaveAttribute("href", "/contabilidad");
    expect(screen.getByRole("button", { name: "Aprobar préstamo" })).toBeDisabled();
  });

  it("si la capacidad no se puede leer, no bloquea (el servidor sigue siendo quien decide)", async () => {
    server(null);
    renderAt("/prestamos/nuevo");

    await fill("1000");

    await waitFor(() => expect(screen.getByRole("button", { name: "Aprobar préstamo" })).toBeEnabled());
    expect(screen.queryByText(/Disponible para prestar/)).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Cambio 3: la bitácora se lee como frases
// ---------------------------------------------------------------------------------------------------------------
describe("bitácora explicada", () => {
  it("el aporte de capital se entiende, no sale como códigos", () => {
    const text = describeAudit("CAPITAL_CONTRIBUTED", { amountCents: 10_000_000, method: "CASH", date: "2026-11-30", note: null });

    expect(text).toBe("Se aportaron L 100,000.00 al capital, a la caja (efectivo), con fecha 30 nov 2026.");
    expect(text).not.toMatch(/method|date|amountCents|CASH|2026-11/);
  });

  it("cada acción habla en español con montos, nombres y fechas legibles", () => {
    expect(describeAudit("LOAN_APPROVED", { code: "PR-0001", principalCents: 1_000_000, aprCapOverrideReason: null, lateFeeType: "NONE" })).toBe("Se aprobó el préstamo PR-0001 por L 10,000.00.");
    expect(describeAudit("PAYMENT_REGISTERED", { loanCode: "PR-0001", amountCents: 275_000, method: "TRANSFER", receiptFolio: 7, loanPaidOff: true })).toBe(
      "Se registró un pago de L 2,750.00 del préstamo PR-0001, por transferencia, con el recibo n.º 7. Con este pago el préstamo quedó pagado por completo.",
    );
    expect(describeAudit("PAYMENT_REVERSED", { loanCode: "PR-0001", amountCents: 100_000, reversalId: "x" })).toContain("El pago original no se borra");
    expect(describeAudit("COLLECTION_CONTACT_LOGGED", { loanCode: "PR-0001", channel: "WHATSAPP", outcome: "PROMISED", promisedOn: "2026-12-24", promisedAmountCents: 275_000 })).toBe(
      "Se anotó un contacto de cobranza por WhatsApp sobre el préstamo PR-0001: prometió pagar. Prometió pagar L 2,750.00 el 24 dic 2026.",
    );
    expect(describeAudit("SETTINGS_UPDATED", { changed: "phone,riskLimits" })).toBe("Se cambió el teléfono, los límites de alerta del tablero en la configuración del negocio.");
    expect(describeAudit("SETTINGS_UPDATED", { changed: "nada" })).toBe("Se guardó la configuración del negocio sin cambios.");
    expect(describeAudit("LOAN_REQUEST_DECIDED", { decision: "REJECTED", amountCents: 800_000 })).toBe("Se rechazó el pedido de préstamo de L 8,000.00.");
    expect(describeAudit("FILE_UPLOADED", { kind: "ID_FRONT", sizeBytes: 153_600 })).toBe("Se subió un archivo: DNI (frente) (150 KB).");
  });

  it("una acción desconocida igual se muestra con nombres claros, sin códigos", () => {
    const text = describeAudit("ALGO_NUEVO", { amountCents: 12_345, date: "2026-12-01", method: "CASH", loanPaidOff: true, extra: "hola" });

    expect(text).toBe("Monto: L 123.45 · Fecha: 1 dic 2026 · Forma: efectivo · loanPaidOff: sí · extra: hola");
    expect(describeAudit("ALGO_NUEVO", {})).toBe("Sin más detalle.");
  });

  it("la pantalla de Bitácora muestra la frase, no los datos técnicos", async () => {
    mockServer({
      "GET /auth/me": { body: { user: owner } },
      "GET /audit": {
        body: {
          chainValid: true,
          brokenAtSequence: null,
          records: [{ on: "2026-11-30", action: "CAPITAL_CONTRIBUTED", entity: "organization", entityId: "e1", details: { amountCents: 10_000_000, method: "CASH", date: "2026-11-30", note: null } }],
        },
      },
    });
    renderAt("/bitacora");

    expect(await screen.findByText("Se aportaron L 100,000.00 al capital, a la caja (efectivo), con fecha 30 nov 2026.")).toBeInTheDocument();
    expect(screen.getByText("Aporte de capital")).toBeInTheDocument();
    expect(screen.queryByText(/method|amountCents/)).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Cambio 5: tablero ligero y contabilidad por secciones
// ---------------------------------------------------------------------------------------------------------------
const dashboard = {
  asOf: "2026-12-01",
  capital: { cashCents: 3_825_000, portfolioCents: 100_000_000, totalCents: 103_825_000 },
  income: { interestCents: 75_000, lateFeeCents: 0, netIncomeCents: 75_000, collectedThisMonthCents: 0 },
  loans: { active: 2, pendingSignature: 1, paidOff: 0, total: 3 },
  risk: { outstandingPrincipalCents: 101_250_000, overdueLoans: 0, overdueAmountCents: 0, par7Bp: 120, par30Bp: 0 },
  exposure: { largestBorrowerName: "Yorleni Sosa", largestBorrowerCents: 100_000_000, concentrationBp: 9517, liquidityDays: 3 },
  alerts: [],
  topOverdue: [],
  upcoming: [],
  recentPayments: [],
} as unknown as DashboardView;

describe("tablero ligero", () => {
  it("muestra lo esencial de un vistazo y deja el detalle explicado para Contabilidad", async () => {
    mockServer({ "GET /auth/me": { body: { user: owner } }, "GET /dashboard": { body: dashboard } });
    renderAt("/");

    expect(await screen.findByText("Capital total")).toBeInTheDocument();
    expect(screen.getByText("Intereses ganados")).toBeInTheDocument();
    expect(screen.getByText("Cobrado este mes")).toBeInTheDocument();
    expect(screen.getByText("Vencido por cobrar")).toBeInTheDocument();
    expect(screen.getByText("De un vistazo")).toBeInTheDocument();
    expect(screen.getByText(/Yorleni Sosa · L 1,000,000.00/)).toBeInTheDocument();
    expect(screen.getByText(/Tu caja cubre 3 días de desembolsos/)).toBeInTheDocument();
    // Lo largo y explicado ya no está en el tablero.
    expect(screen.queryByText("Salud de la cartera")).not.toBeInTheDocument();
    expect(screen.queryByText("Dónde está tu dinero")).not.toBeInTheDocument();
    expect(screen.queryByText(/Por debajo de 5 % se considera sana/)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ver el detalle en Contabilidad" })).toHaveAttribute("href", "/contabilidad");
  });

  it("el tablero recorta las listas a lo más importante", async () => {
    const many = Array.from({ length: 9 }, (_, index) => ({ loanId: `11111111-1111-4111-8111-11111111111${index}`, loanCode: `PR-000${index}`, borrowerName: `Cliente ${index}`, daysOverdue: 5, overdueCents: 1000 }));
    mockServer({ "GET /auth/me": { body: { user: owner } }, "GET /dashboard": { body: { ...dashboard, topOverdue: many } } });
    renderAt("/");

    await screen.findByText("Más atrasados");
    expect(screen.getAllByText(/^Cliente \d$/)).toHaveLength(5);
  });

  it("la Contabilidad trae una sección «Salud de la cartera» con el detalle explicado", async () => {
    const report = {
      from: null,
      to: "2026-12-01",
      balanced: true,
      trialBalance: [],
      incomeStatement: { interestCents: 0, lateFeeCents: 0, badDebtCents: 0, operatingCents: 0, netIncomeCents: 0 },
      balanceSheet: { cashCents: 0, bankCents: 0, portfolioCents: 0, totalAssetsCents: 0, capitalCents: 0, withdrawalsCents: 0, retainedEarningsCents: 0, totalEquityCents: 0 },
      journal: [],
    };
    mockServer({ "GET /auth/me": { body: { user: owner } }, "GET /accounting/report": { body: report }, "GET /dashboard": { body: dashboard } });
    renderAt("/contabilidad");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("tab", { name: "Salud de la cartera" }));

    expect(await screen.findByText("Dónde está tu dinero")).toBeInTheDocument();
    expect(screen.getByText("Capital en riesgo a más de 7 días")).toBeInTheDocument();
    expect(screen.getByText(/Por debajo de 5 % se considera sana/)).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Libro diario" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Balance de comprobación" })).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Cambio 6: menú que se adapta al teléfono
// ---------------------------------------------------------------------------------------------------------------
describe("menú adaptable", () => {
  it("en el teléfono el menú es un cajón que se abre con todas las pantallas y se cierra solo; la cuenta está arriba a la derecha", async () => {
    mockServer({ "GET /auth/me": { body: { user: owner } }, "GET /dashboard": { body: dashboard }, "GET /borrowers": { body: { borrowers: [] } } });
    renderAt("/");
    const user = userEvent.setup();
    const menu = await screen.findByRole("button", { name: "Abrir menú" });
    const drawer = document.getElementById("menu-principal")!;

    expect(drawer).not.toHaveClass("open");
    expect(menu).toHaveAttribute("aria-expanded", "false");
    await user.click(menu);
    expect(drawer).toHaveClass("open");
    expect(menu).toHaveAttribute("aria-expanded", "true");
    // El cajón trae las pantallas; la cuenta (contraseña y cierre de sesión) vive en el menú de arriba a la derecha.
    expect(within(drawer).getByRole("link", { name: "Configuración" })).toBeInTheDocument();
    expect(within(drawer).queryByRole("button", { name: "Cerrar sesión" })).not.toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(drawer).not.toHaveClass("open");

    await user.click(menu);
    await user.click(within(drawer).getByRole("link", { name: "Clientes" }));
    await waitFor(() => expect(drawer).not.toHaveClass("open"));
  });

  it("el menú de la cuenta muestra quién soy y trae cambiar la contraseña y cerrar sesión; se cierra con Escape", async () => {
    const server = mockServer({ "GET /auth/me": { body: { user: owner } }, "GET /dashboard": { body: dashboard }, "POST /auth/logout": { body: { ok: true } } });
    renderAt("/");
    const user = userEvent.setup();
    const account = await screen.findByRole("button", { name: `Cuenta de ${owner.fullName}` });

    expect(account).toHaveAttribute("aria-expanded", "false");
    await user.click(account);
    const panel = screen.getByRole("menu", { name: "Cuenta" });
    expect(within(panel).getByText(owner.fullName)).toBeInTheDocument();
    expect(within(panel).getByText("Dueño")).toBeInTheDocument();
    expect(within(panel).getByRole("menuitem", { name: "Cambiar contraseña" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu", { name: "Cuenta" })).not.toBeInTheDocument();

    await user.click(account);
    await user.click(screen.getByRole("menuitem", { name: "Cerrar sesión" }));
    await waitFor(() => expect(server.last("POST", "/auth/logout")).toBeDefined());
  });

  it("el botón cerrar y la capa oscura también cierran el cajón", async () => {
    mockServer({ "GET /auth/me": { body: { user: collector } }, "GET /borrowers": { body: { borrowers: [] } } });
    renderAt("/clientes");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Abrir menú" }));
    const drawer = document.getElementById("menu-principal")!;
    await user.click(screen.getByRole("button", { name: "Cerrar menú" }));
    expect(drawer).not.toHaveClass("open");

    await user.click(screen.getByRole("button", { name: "Abrir menú" }));
    await user.click(document.querySelector(".scrim") as HTMLElement);
    expect(drawer).not.toHaveClass("open");
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Cambio 7: modo claro y oscuro
// ---------------------------------------------------------------------------------------------------------------
describe("modo claro y oscuro", () => {
  it("el botón alterna el modo, lo aplica al documento y lo recuerda", async () => {
    window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;
    render(<ThemeToggle />);
    const user = userEvent.setup();

    expect(currentTheme()).toBe("light");
    await user.click(screen.getByRole("button", { name: "Cambiar a modo oscuro" }));
    expect(document.documentElement).toHaveAttribute("data-theme", "dark");
    expect(storedTheme()).toBe("dark");

    await user.click(screen.getByRole("button", { name: "Cambiar a modo claro" }));
    expect(document.documentElement).toHaveAttribute("data-theme", "light");
    expect(storedTheme()).toBe("light");
  });

  it("al arrancar aplica lo que la persona eligió, y sin elección deja mandar al dispositivo", () => {
    initTheme();
    expect(document.documentElement).not.toHaveAttribute("data-theme");

    chooseTheme("dark");
    document.documentElement.removeAttribute("data-theme");
    initTheme();
    expect(document.documentElement).toHaveAttribute("data-theme", "dark");

    applyTheme(null);
    expect(document.documentElement).not.toHaveAttribute("data-theme");
  });

  it("si el navegador bloquea el almacenamiento, igual cambia de modo y no falla", () => {
    const original = Object.getOwnPropertyDescriptor(window, "localStorage")!;
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get: () => {
        throw new Error("bloqueado");
      },
    });
    try {
      expect(storedTheme()).toBeNull();
      expect(() => chooseTheme("dark")).not.toThrow();
      expect(document.documentElement).toHaveAttribute("data-theme", "dark");
    } finally {
      Object.defineProperty(window, "localStorage", original);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Cambio 4: solo datos numéricos y con su longitud exacta
// ---------------------------------------------------------------------------------------------------------------
describe("campos numéricos en pantalla", () => {
  it("el nuevo cliente no admite letras en el DNI ni en el teléfono, ni más cifras de las que son", async () => {
    mockServer({ "GET /auth/me": { body: { user: owner } }, "GET /borrowers": { body: { borrowers: [] } } });
    renderAt("/clientes");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Nuevo cliente" }));
    const dni = screen.getByLabelText("DNI");
    const phone = screen.getByLabelText("Teléfono");
    await user.type(dni, "abc 08011990123459999 xyz");
    await user.type(phone, "llamar 9988776655443322");

    expect(dni).toHaveValue("0801-1990-12345");
    expect(phone).toHaveValue("9988-7766");
  });

  it("un monto en letras no entra en el préstamo, y los decimales se limitan a dos", async () => {
    mockServer({ "GET /auth/me": { body: { user: owner } }, "GET /borrowers": { body: { borrowers: [borrower] } }, "POST /loans/simulate": { body: simulation } });
    renderAt("/prestamos/nuevo");
    const user = userEvent.setup();

    const amount = await screen.findByLabelText("Monto del préstamo");
    await user.type(amount, "ocho mil");
    expect(amount).toHaveValue("");
    await user.type(amount, "8,000.567");
    expect(amount).toHaveValue("8,000.56");
  });

  it("las cuotas y la tasa solo admiten números", async () => {
    mockServer({ "GET /auth/me": { body: { user: owner } }, "GET /borrowers": { body: { borrowers: [borrower] } }, "POST /loans/simulate": { body: simulation } });
    renderAt("/prestamos/nuevo");
    const user = userEvent.setup();

    const installments = await screen.findByLabelText("Número de cuotas");
    await user.clear(installments);
    await user.type(installments, "doce 12345");
    expect(installments).toHaveValue("123");
    const rate = screen.getByLabelText("Tasa de interés");
    await user.clear(rate);
    await user.type(rate, "cinco 5,555");
    expect(rate).toHaveValue("5.55");
  });
});

// Evita que una prueba deje el reloj de la prueba detenido.
void act;
