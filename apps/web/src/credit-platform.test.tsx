import type { ApplicantProfile, BusinessProfileView, LenderRequestView, MarketCostView, MyCreditRequestView, SessionUser } from "@app/contracts";
import { requestGaps } from "@app/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { shareBusinessLink, shareRequestLink, stepProblem } from "./components/credit-wizard";
import { mockServer, owner, renderAt } from "./test-utils";

/** B5: portada con calculadora, solicitud detallada, lo que ve el negocio y WhatsApp. */

beforeEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

const noNotifications = { "GET /notifications": { body: { unread: 0, notifications: [] } } };
const unauthenticated = { status: 401, body: { error: { code: "UNAUTHORIZED", message: "x" } } };

const applicant: SessionUser = { id: "u-ana", fullName: "Ana Paz", role: "APPLICANT", email: null, phone: "99887766", permissions: ["marketplace:request"] };

const estimate: MarketCostView = {
  sample: 5,
  totalToPay: { minCents: 1_080_000, medianCents: 1_120_000, maxCents: 1_200_000 },
  installment: { minCents: 180_000, medianCents: 186_667, maxCents: 200_000 },
  aprBp: { min: 2_600, median: 4_100, max: 7_200 },
};

const profile: ApplicantProfile = {
  purposeCategory: "HOME",
  employment: "EMPLOYEE",
  tenure: "OVER_3Y",
  incomeRange: "15K_30K",
  hasOtherDebts: true,
  otherDebtsMonthlyCents: 120_000,
  dependents: 2,
  canProvideGuarantor: false,
};

describe("portada: ¿cuánto te costaría?", () => {
  it("calcula con ofertas reales y lleva lo escrito al registro", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      "GET /auth/me": unauthenticated,
      "GET /public/market-cost": { body: { cost: estimate } },
      "GET /public/stats": { body: { stats: { verifiedBusinesses: 0, completedLoans: 0, receipts: 0, requestsAnswered: 0 } } },
      "GET /public/ranking": { body: { ranking: { entries: [], weights: {} } } },
    });

    renderAt("/");

    expect(await screen.findByRole("heading", { name: "¿Cuánto te costaría?" })).toBeInTheDocument();
    expect(await screen.findByText(/5 ofertas reales/)).toBeInTheDocument();
    expect(screen.getByText("L 10,800.00")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Necesito un artículo" }));
    expect(screen.getByRole("button", { name: "Necesito un artículo" })).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(server.last("GET", "/public/market-cost")!.query).toContain("kind=ITEM"));
    expect(server.last("GET", "/public/market-cost")!.query).toContain("amountCents=1000000");

    await user.click(screen.getByRole("button", { name: "Publicar mi solicitud" }));

    expect(await screen.findByRole("heading", { name: "Crear mi cuenta" })).toBeInTheDocument();
    expect(JSON.parse(sessionStorage.getItem("credismart.solicitud")!)).toMatchObject({ kind: "ITEM", installments: "6", paymentFrequency: "MONTHLY" });
  });

  it("con pocas ofertas reales no inventa un costo", async () => {
    mockServer({ "GET /auth/me": unauthenticated, "GET /public/market-cost": { body: { cost: { sample: 1, totalToPay: null, installment: null, aprBp: null } } } });

    renderAt("/");

    expect(await screen.findByText(/Todavía hay pocas ofertas reales para estimar el costo/)).toBeInTheDocument();
  });
});

describe("el asistente recoge lo de la portada", () => {
  it("empieza con el artículo, el monto y el plazo que la persona ya había escrito", async () => {
    sessionStorage.setItem("credismart.solicitud", JSON.stringify({ kind: "ITEM", amount: "18,000", installments: "12", paymentFrequency: "MONTHLY" }));
    mockServer({ "GET /auth/me": { body: { user: applicant } }, "GET /marketplace/requests/mine": { body: { requests: [] } }, ...noNotifications });

    renderAt("/mercado");

    expect(await screen.findByRole("radio", { name: "Un artículo a plazos" })).toBeChecked();
    expect(screen.getByLabelText("Precio aproximado")).toHaveValue("18,000");
    expect(screen.getByLabelText("¿En cuántas cuotas?")).toHaveValue("12");
  });

  it("cada paso dice qué falta", () => {
    const base = {
      kind: "MONEY" as const,
      itemDescription: "",
      amount: "15,000",
      installments: "6",
      paymentFrequency: "BIWEEKLY" as const,
      purposeCategory: "" as const,
      purpose: "",
      employment: "" as const,
      tenure: "" as const,
      incomeRange: "" as const,
      hasOtherDebts: "" as const,
      otherDebtsMonthly: "",
      dependents: "0",
      canProvideGuarantor: "" as const,
      department: "",
      municipality: "",
      consent: false,
    };
    expect(stepProblem(0, base)).toBeNull();
    expect(stepProblem(0, { ...base, amount: "100" })).toMatch(/desde L 500/);
    expect(stepProblem(0, { ...base, installments: "60" })).toMatch(/de 1 a 52/);
    expect(stepProblem(1, base)).toBe("Elige para qué es.");
    expect(stepProblem(2, { ...base, employment: "EMPLOYEE", tenure: "OVER_3Y", incomeRange: "8K_15K" })).toBe("Dinos si tienes otras deudas.");
    expect(stepProblem(3, { ...base, department: "Copán" })).toMatch(/acepta que un resumen/);
  });
});

const myRequest: MyCreditRequestView = {
  id: "rrrrrrrr-rrrr-4rrr-8rrr-rrrrrrrrrrr1",
  kind: "ITEM",
  itemDescription: "Refrigeradora de 14 pies",
  profile,
  certificate: null,
  amountCents: 1_800_000,
  installments: 12,
  paymentFrequency: "MONTHLY",
  purpose: null,
  department: "Copán",
  municipality: null,
  status: "OPEN",
  createdOn: "2026-12-10",
  expiresOn: "2026-12-17",
  offers: [],
  acceptedLenderName: null,
  handoff: null,
};

describe("quien pide: su solicitud de un artículo", () => {
  it("dice qué artículo es y se puede compartir por WhatsApp", async () => {
    mockServer({ "GET /auth/me": { body: { user: applicant } }, "GET /marketplace/requests/mine": { body: { requests: [myRequest] } }, ...noNotifications });

    renderAt("/mercado");

    expect(await screen.findByRole("heading", { name: /Refrigeradora de 14 pies a plazos: L 18,000.00 en 12 cuotas mensuales/ })).toBeInTheDocument();
    const share = screen.getByRole("link", { name: "Compartir por WhatsApp" });
    expect(share.getAttribute("href")).toContain("https://wa.me/?text=");
    expect(decodeURIComponent(share.getAttribute("href")!)).toContain("«Refrigeradora de 14 pies» a plazos");
  });
});

const zone: LenderRequestView = {
  id: "rrrrrrrr-rrrr-4rrr-8rrr-rrrrrrrrrrr1",
  kind: "ITEM",
  itemDescription: "Refrigeradora de 14 pies",
  profile,
  certificate: null,
  amountCents: 1_800_000,
  installments: 12,
  paymentFrequency: "MONTHLY",
  purpose: "Para la casa",
  department: "Copán",
  municipality: null,
  createdOn: "2026-12-10",
  expiresOn: "2026-12-17",
  offersCount: 0,
  myOffer: null,
  applicantIdentity: "VERIFIED",
};

const commerce: SessionUser = {
  ...owner,
  permissions: [...owner.permissions, "marketplace:offer"],
  business: {
    name: "Comercial La Económica",
    displayName: null,
    businessType: "COMMERCE",
    slug: "la-economica",
    color: null,
    hasLogo: false,
    modules: { TEAM: true, ACCOUNTING: true, PRESCREENING: true, MARKETPLACE: true, CATALOG: true, PAYROLL: true, BRANDING: true, API: true },
  } satisfies BusinessProfileView,
};

describe("la casa comercial ve la solicitud", () => {
  it("con el artículo, para qué, su situación por rangos y lo que le falta, sin nombre ni teléfono", async () => {
    const user = userEvent.setup();
    mockServer({
      "GET /auth/me": { body: { user: commerce } },
      "GET /marketplace/lender/requests": { body: { requests: [zone], page: { total: 1, limit: 25, offset: 0 } } },
      ...noNotifications,
    });

    renderAt("/mercado");

    const row = (await screen.findByText("Refrigeradora de 14 pies")).closest("tr") as HTMLElement;
    expect(within(row).getAllByText("Vivienda o mejoras")[0]!.tagName).toBe("STRONG");
    expect(within(row).getByText(/Le falta: sin constancia de pagos · sin fiador/)).toBeInTheDocument();
    await user.click(within(row).getByText("Ver su situación"));
    expect(within(row).getByText("De L 15,000 a L 30,000")).toBeInTheDocument();
    expect(within(row).getByText("Sí, L 1,200.00 al mes")).toBeInTheDocument();
    expect(row).not.toHaveTextContent("Ana Paz");
  });
});

describe("compartir el enlace del negocio", () => {
  it("en Configuración, con la dirección propia y el mensaje listo para WhatsApp", async () => {
    mockServer({
      "GET /auth/me": { body: { user: commerce } },
      "GET /settings": { body: { settings: { name: "Comercial La Económica", rtn: null, permitNumber: null, address: null, phone: null, aprCapBp: null, loanDefaults: null, riskLimits: null } } },
      ...noNotifications,
    });

    renderAt("/configuracion");

    const card = (await screen.findByRole("heading", { name: "Tu enlace para clientes" })).closest(".card") as HTMLElement;
    expect(within(card).getByText(/\/l\/la-economica$/)).toBeInTheDocument();
    const href = decodeURIComponent(within(card).getByRole("link", { name: "Compartir por WhatsApp" }).getAttribute("href")!);
    expect(href).toContain("Comercial La Económica ya está en CrediSmart: pide tu venta a plazos");
  });
});

describe("las piezas", () => {
  it("lo que le falta a una solicitud", () => {
    expect(requestGaps({ identityVerified: true, hasCertificate: true, hasProfile: true, canProvideGuarantor: true })).toEqual([]);
    expect(requestGaps({ identityVerified: false, hasCertificate: false, hasProfile: false, canProvideGuarantor: false })).toEqual([
      "Identidad sin verificar",
      "Sin constancia de pagos",
      "Sin datos de su situación",
    ]);
  });

  it("los mensajes de WhatsApp llevan lo necesario y nada personal", () => {
    const request = decodeURIComponent(shareRequestLink({ kind: "MONEY", itemDescription: null, amountCents: 1_500_000, installments: 6, paymentFrequency: "BIWEEKLY", department: "Copán" }));
    expect(request).toContain("un crédito de L 15,000.00 en 6 cuotas quincenales, en Copán");
    expect(request).toContain("/prestamistas");
    const business = decodeURIComponent(shareBusinessLink({ businessName: "Juan Créditos", slug: "juan-creditos", loans: "Préstamo" }));
    expect(business).toContain("/l/juan-creditos");
  });
});
