import type { CreditOfferView, LenderRequestView, MyCreditRequestView, SessionUser } from "@app/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockServer, owner, renderAt } from "./test-utils";

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => vi.unstubAllGlobals());

const noSession = { "GET /auth/me": { status: 401, body: { error: { code: "UNAUTHORIZED", message: "x" } } } };
const noNotifications = { "GET /notifications": { body: { unread: 0, notifications: [] } } };

const applicant: SessionUser = {
  id: "u-juan",
  fullName: "Juan Pérez",
  role: "APPLICANT",
  email: null,
  phone: "99887766",
  permissions: ["marketplace:request"],
};

const lenderOwner: SessionUser = { ...owner, permissions: [...owner.permissions, "marketplace:offer"] };

function offer(over: Partial<CreditOfferView> = {}): CreditOfferView {
  return {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
    requestId: "rrrrrrrr-rrrr-4rrr-8rrr-rrrrrrrrrrr1",
    lenderName: "Crédito Inteligente",
    lenderDepartment: "Copán",
    lenderMunicipality: "Santa Rita",
    lenderVerifiedSince: "2026-10-01",
    rateBp: 500,
    ratePeriod: "MONTHLY",
    interestMethod: "FLAT",
    installments: 6,
    paymentFrequency: "BIWEEKLY",
    aprBp: 9000,
    firstInstallmentCents: 270_000,
    totalToPayCents: 1_620_000,
    requirements: "DNI y recibo de agua",
    status: "SENT",
    createdOn: "2026-12-04",
    revisedOn: null,
    ...over,
  };
}

function myRequest(over: Partial<MyCreditRequestView> = {}): MyCreditRequestView {
  return {
    id: "rrrrrrrr-rrrr-4rrr-8rrr-rrrrrrrrrrr1",
    kind: "MONEY",
    itemDescription: null,
    profile: null,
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
  };
}

describe("crear cuenta de solicitante", () => {
  it("envía el teléfono sin letras y con su formato, y confirma con el paso para entrar", async () => {
    const user = userEvent.setup();
    const server = mockServer({ ...noSession, "POST /public/applicants": { status: 201, body: { ok: true } } });

    renderAt("/credito/registro");
    await user.type(await screen.findByLabelText("Tu nombre completo"), "Juan Pérez");
    await user.type(screen.getByLabelText(/^Teléfono/), "9988abc7766");
    await user.type(screen.getByLabelText(/^Contraseña/), "una-clave-larga-1");
    await user.click(screen.getByRole("checkbox", { name: /Acepto las condiciones/i }));
    await user.click(screen.getByRole("button", { name: "Crear cuenta" }));

    expect(await screen.findByRole("heading", { name: "¡Tu cuenta está lista!" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Entrar" })).toHaveAttribute("href", "/login?negocio=plataforma");
    expect(server.last("POST", "/public/applicants")!.body).toMatchObject({ fullName: "Juan Pérez", phone: "9988-7766", acceptTerms: true, website: "" });
  });

  it("muestra el motivo si el servidor lo rechaza", async () => {
    const user = userEvent.setup();
    mockServer({ ...noSession, "POST /public/applicants": { status: 409, body: { error: { code: "CONFLICT", message: "Ese teléfono ya tiene una cuenta." } } } });

    renderAt("/credito/registro");
    await user.click(await screen.findByRole("button", { name: "Crear cuenta" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Ese teléfono ya tiene una cuenta.");
  });
});

describe("inicio de sesión de solicitante", () => {
  it("con ?negocio=plataforma dice que entra como solicitante y envía esa organización", async () => {
    const user = userEvent.setup();
    const server = mockServer({ ...noSession, "POST /auth/login": { body: { user: applicant } }, "GET /marketplace/requests/mine": { body: { requests: [] } }, ...noNotifications });

    renderAt("/login?negocio=plataforma");
    expect(await screen.findByText("Entras como solicitante de crédito.")).toBeInTheDocument();
    await user.type(screen.getByLabelText(/Correo o teléfono/), "99887766");
    await user.type(screen.getByLabelText(/Contraseña/), "una-clave-larga-1");
    await user.click(screen.getByRole("button", { name: /Entrar/i }));

    await screen.findByRole("heading", { name: "Mi solicitud de crédito" });
    expect(server.last("POST", "/auth/login")!.body).toMatchObject({ login: "99887766", organization: "plataforma" });
    expect(server.calls.some((call) => call.path === "/public/apply/plataforma")).toBe(false);
  });
});

describe("quien pide crédito", () => {
  it("sin solicitud abierta publica una en 4 pasos: monto en centavos, su situación, departamento y consentimiento", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      "GET /auth/me": { body: { user: applicant } },
      "GET /marketplace/requests/mine": { body: { requests: [] } },
      "POST /marketplace/requests": { status: 201, body: { id: "x", notifiedBusinesses: 2 } },
      ...noNotifications,
    });

    renderAt("/mercado");
    await user.type(await screen.findByLabelText("¿Cuánto necesitas?"), "15000");
    await user.click(screen.getByRole("button", { name: "Siguiente" }));
    await user.click(await screen.findByRole("radio", { name: "Mi negocio" }));
    await user.click(screen.getByRole("button", { name: "Siguiente" }));
    await user.click(await screen.findByRole("radio", { name: "Tengo un negocio" }));
    await user.click(screen.getByRole("radio", { name: "Más de 3 años" }));
    await user.click(screen.getByRole("radio", { name: "De L 8,000 a L 15,000" }));
    await user.click(within(screen.getByRole("group", { name: "¿Tienes otras deudas?" })).getByRole("radio", { name: "No" }));
    await user.click(within(screen.getByRole("group", { name: "¿Puedes presentar un fiador?" })).getByRole("radio", { name: "Sí" }));
    await user.click(screen.getByRole("button", { name: "Siguiente" }));
    await user.selectOptions(await screen.findByLabelText("Departamento donde vives"), "Copán");
    await user.click(screen.getByRole("checkbox", { name: /Acepto que un resumen/i }));
    await user.click(screen.getByRole("button", { name: "Publicar mi solicitud" }));

    await waitFor(() =>
      expect(server.last("POST", "/marketplace/requests")!.body).toMatchObject({
        kind: "MONEY",
        amountCents: 1_500_000,
        installments: 6,
        department: "Copán",
        consent: true,
        profile: { purposeCategory: "BUSINESS", employment: "BUSINESS_OWNER", tenure: "OVER_3Y", incomeRange: "8K_15K", hasOtherDebts: false, otherDebtsMonthlyCents: null, dependents: 0, canProvideGuarantor: true },
      }),
    );
    expect(await screen.findByText(/Le avisamos a 2 prestamistas de tu zona/)).toBeInTheDocument();
  });

  it("el asistente no deja seguir sin lo necesario y explica qué falta", async () => {
    const user = userEvent.setup();
    const server = mockServer({ "GET /auth/me": { body: { user: applicant } }, "GET /marketplace/requests/mine": { body: { requests: [] } }, ...noNotifications });

    renderAt("/mercado");
    await user.click(await screen.findByRole("radio", { name: "Un artículo a plazos" }));
    await user.type(screen.getByLabelText("Precio aproximado"), "18000");
    await user.click(screen.getByRole("button", { name: "Siguiente" }));

    expect(screen.getByText("Escribe qué artículo necesitas.")).toHaveAttribute("role", "alert");
    expect(screen.getByRole("heading", { name: /Paso 1 de 4/ })).toBeInTheDocument();
    await user.type(screen.getByLabelText("¿Qué artículo?"), "Refrigeradora");
    await user.click(screen.getByRole("button", { name: "Siguiente" }));
    expect(await screen.findByRole("heading", { name: /Paso 2 de 4/ })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Siguiente" }));
    expect(screen.getByText("Elige para qué es.")).toHaveAttribute("role", "alert");
    expect(server.last("POST", "/marketplace/requests")).toBeUndefined();
  });

  it("ve las ofertas ordenadas con su costo real y elige una entregando DNI y dirección", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      "GET /auth/me": { body: { user: applicant } },
      "GET /marketplace/requests/mine": { body: { requests: [myRequest({ offers: [offer(), offer({ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2", lenderName: "Préstamos Copán", aprBp: 12000 })] })] } },
      "POST /marketplace/offers/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1/accept": { body: { ok: true } },
      ...noNotifications,
    });

    renderAt("/mercado");
    const cards = (await screen.findAllByRole("listitem")).filter((item) => item.classList.contains("offer"));
    expect(cards).toHaveLength(2);
    expect(within(cards[0]!).getByText("Crédito Inteligente")).toBeInTheDocument();
    expect(within(cards[0]!).getByText("La más baja")).toBeInTheDocument();
    expect(within(cards[1]!).queryByText("La más baja")).not.toBeInTheDocument();
    await user.click(within(cards[0]!).getByRole("button", { name: "Elegir esta oferta" }));
    await user.type(screen.getByLabelText(/^Tu DNI/), "0801199012345");
    await user.type(screen.getByLabelText("Tu dirección"), "Barrio Centro, Santa Rita");
    await user.click(screen.getByRole("checkbox", { name: /Acepto entregarle mis datos/i }));
    await user.click(screen.getByRole("button", { name: "Entregar mis datos y elegir" }));

    expect(server.last("POST", "/marketplace/offers/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1/accept")!.body).toMatchObject({ nationalId: "0801-1990-12345", address: "Barrio Centro, Santa Rita", consentShare: true });
  });

  it("cuando ya eligió, dice con quién siguió", async () => {
    mockServer({
      "GET /auth/me": { body: { user: applicant } },
      "GET /marketplace/requests/mine": { body: { requests: [myRequest({ status: "ACCEPTED", acceptedLenderName: "Crédito Inteligente", offers: [offer({ status: "ACCEPTED" })] })] } },
      ...noNotifications,
    });

    renderAt("/mercado");

    expect(await screen.findByText(/Elegiste a/)).toHaveTextContent("Crédito Inteligente");
    expect(screen.getByRole("heading", { name: /Paso 1 de 4/ })).toBeInTheDocument();
  });
});

describe("el prestamista", () => {
  const zone: LenderRequestView = {
    id: "rrrrrrrr-rrrr-4rrr-8rrr-rrrrrrrrrrr1",
    kind: "MONEY",
    itemDescription: null,
    profile: null,
    certificate: null,
    amountCents: 1_500_000,
    installments: 6,
    paymentFrequency: "BIWEEKLY",
    purpose: "Capital de trabajo",
    department: "Copán",
    municipality: null,
    createdOn: "2026-12-04",
    expiresOn: "2026-12-11",
    offersCount: 1,
    myOffer: null,
  };

  it("ve las solicitudes de su zona sin datos personales y envía una oferta con la tasa en puntos base", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      "GET /auth/me": { body: { user: lenderOwner } },
      "GET /marketplace/lender/requests": { body: { requests: [zone] } },
      "POST /marketplace/lender/requests/rrrrrrrr-rrrr-4rrr-8rrr-rrrrrrrrrrr1/offers": { status: 201, body: { offer: offer() } },
      ...noNotifications,
    });

    renderAt("/mercado");
    expect(await screen.findByText("Capital de trabajo")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Hacer una oferta" }));
    const rate = screen.getByLabelText("Tasa de interés (%)");
    await user.clear(rate);
    await user.type(rate, "4.5");
    await user.click(screen.getByRole("button", { name: "Enviar oferta" }));

    expect(server.last("POST", "/marketplace/lender/requests/rrrrrrrr-rrrr-4rrr-8rrr-rrrrrrrrrrr1/offers")!.body).toMatchObject({ rateBp: 450, ratePeriod: "MONTHLY", interestMethod: "FLAT", installments: 6, paymentFrequency: "BIWEEKLY" });
  });

  it("si ya ofertó, ve su tasa efectiva y puede retirarla", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      "GET /auth/me": { body: { user: lenderOwner } },
      "GET /marketplace/lender/requests": { body: { requests: [{ ...zone, myOffer: offer() }] } },
      "POST /marketplace/lender/offers/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1/withdraw": { body: { ok: true } },
      ...noNotifications,
    });

    renderAt("/mercado");
    expect(await screen.findByText(/TEA 90/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Retirar oferta" }));

    expect(server.last("POST", "/marketplace/lender/offers/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1/withdraw")).toBeDefined();
  });

  it("la campana muestra los avisos sin leer y al tocar uno lo marca como leído", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      "GET /auth/me": { body: { user: lenderOwner } },
      "GET /marketplace/lender/requests": { body: { requests: [] } },
      "GET /notifications": { body: { unread: 1, notifications: [{ id: "nnnnnnnn-nnnn-4nnn-8nnn-nnnnnnnnnnn1", kind: "NEW_REQUEST", title: "Nueva solicitud en Copán", body: null, link: "/mercado", read: false, createdAt: "2026-12-04T10:00:00Z" }] } },
      "POST /notifications/read": { body: { ok: true } },
    });

    renderAt("/mercado");
    await user.click((await screen.findAllByRole("button", { name: /Avisos: 1 sin leer/ }))[0]!);
    await user.click(await screen.findByRole("button", { name: /Nueva solicitud en Copán/ }));

    expect(server.last("POST", "/notifications/read")!.body).toEqual({ ids: ["nnnnnnnn-nnnn-4nnn-8nnn-nnnnnnnnnnn1"] });
  });
});

describe("mis datos del solicitante", () => {
  it("descarga la copia de sus datos", async () => {
    const user = userEvent.setup();
    const created: Blob[] = [];
    vi.stubGlobal("URL", { ...URL, createObjectURL: (blob: Blob) => (created.push(blob), "blob:copia"), revokeObjectURL: () => undefined });
    const server = mockServer({
      "GET /auth/me": { body: { user: applicant } },
      "GET /marketplace/requests/mine": { body: { requests: [] } },
      "GET /marketplace/account/export": { body: { generatedAt: "2026-12-05T10:00:00Z", profile: { id: "u-juan", fullName: "Juan Pérez", phone: "99887766", email: null }, requests: [], notifications: [] } },
      ...noNotifications,
    });

    renderAt("/mercado");
    await user.click(await screen.findByRole("button", { name: "Descargar mis datos" }));

    await screen.findByText("Copia descargada.");
    expect(server.last("GET", "/marketplace/account/export")).toBeDefined();
    expect(created).toHaveLength(1);
    expect(JSON.parse(await created[0]!.text()).profile.fullName).toBe("Juan Pérez");
  });

  it("para eliminar la cuenta pide la contraseña, la envía y cierra la sesión", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      "GET /auth/me": { body: { user: applicant } },
      "GET /marketplace/requests/mine": { body: { requests: [] } },
      "POST /marketplace/account/delete": { body: { ok: true } },
      "POST /auth/logout": { body: { ok: true } },
      ...noNotifications,
    });

    renderAt("/mercado");
    await user.click(await screen.findByRole("button", { name: "Eliminar mi cuenta" }));
    expect(screen.getAllByRole("button", { name: "Eliminar mi cuenta" }).at(-1)).toBeDisabled();
    await user.type(screen.getByLabelText("Escribe tu contraseña para confirmar"), "una-clave-larga-1");
    await user.click(screen.getAllByRole("button", { name: "Eliminar mi cuenta" }).at(-1)!);

    expect(await screen.findByRole("heading", { name: "Inicia sesión" })).toBeInTheDocument();
    expect(screen.getByText("Tu cuenta fue eliminada.")).toBeInTheDocument();
    expect(server.last("POST", "/marketplace/account/delete")!.body).toEqual({ password: "una-clave-larga-1" });
  });

  it("si la contraseña es incorrecta muestra el motivo y no cierra la sesión", async () => {
    const user = userEvent.setup();
    mockServer({
      "GET /auth/me": { body: { user: applicant } },
      "GET /marketplace/requests/mine": { body: { requests: [] } },
      "POST /marketplace/account/delete": { status: 422, body: { error: { code: "VALIDATION", message: "La contraseña no es correcta" } } },
      ...noNotifications,
    });

    renderAt("/mercado");
    await user.click(await screen.findByRole("button", { name: "Eliminar mi cuenta" }));
    await user.type(screen.getByLabelText("Escribe tu contraseña para confirmar"), "mala-contraseña");
    await user.click(screen.getAllByRole("button", { name: "Eliminar mi cuenta" }).at(-1)!);

    expect(await screen.findByText("La contraseña no es correcta")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Mi solicitud de crédito" })).toBeInTheDocument();
  });
});

describe("perfil del prestamista, ofertas corregidas y seguimiento", () => {
  it("cada oferta dice la zona del prestamista, desde cuándo está en CrediSmart y si la corrigió", async () => {
    mockServer({
      "GET /auth/me": { body: { user: applicant } },
      "GET /marketplace/requests/mine": { body: { requests: [myRequest({ offers: [offer({ revisedOn: "2026-12-05" })] })] } },
      ...noNotifications,
    });

    renderAt("/mercado");

    expect(await screen.findByText(/Santa Rita, Copán · en CrediSmart desde 1 oct 2026/)).toBeInTheDocument();
    expect(screen.getByText("Corregida el 5 dic 2026")).toBeInTheDocument();
  });

  it("después de elegir, muestra que el prestamista aprobó el pedido", async () => {
    mockServer({
      "GET /auth/me": { body: { user: applicant } },
      "GET /marketplace/requests/mine": {
        body: { requests: [myRequest({ status: "ACCEPTED", acceptedLenderName: "Crédito Inteligente", offers: [offer({ status: "ACCEPTED" })], handoff: { status: "APPROVED", decidedOn: "2026-12-06", note: null } })] },
      },
      ...noNotifications,
    });

    renderAt("/mercado");

    expect(await screen.findByText(/aprobó tu pedido/)).toHaveTextContent("Crédito Inteligente aprobó tu pedido: te contactará para firmar el contrato y entregarte el dinero (6 dic 2026).");
  });

  it("si lo rechazó, muestra el motivo y que puede publicar otra solicitud", async () => {
    mockServer({
      "GET /auth/me": { body: { user: applicant } },
      "GET /marketplace/requests/mine": {
        body: {
          requests: [
            myRequest({ status: "ACCEPTED", acceptedLenderName: "Crédito Inteligente", offers: [offer({ status: "ACCEPTED" })], handoff: { status: "REJECTED", decidedOn: "2026-12-06", note: "No pudimos confirmar tus referencias" } }),
          ],
        },
      },
      ...noNotifications,
    });

    renderAt("/mercado");

    expect(await screen.findByText(/no aprobó tu pedido/)).toHaveTextContent("Motivo: «No pudimos confirmar tus referencias». Puedes publicar una solicitud nueva.");
  });

  it("el prestamista corrige su oferta: la ventana empieza con sus condiciones y envía la corrección", async () => {
    const user = userEvent.setup();
    const zone: LenderRequestView = {
      id: "rrrrrrrr-rrrr-4rrr-8rrr-rrrrrrrrrrr1",
      kind: "MONEY",
      itemDescription: null,
      profile: null,
      certificate: null,
      amountCents: 1_500_000,
      installments: 6,
      paymentFrequency: "BIWEEKLY",
      purpose: "Capital de trabajo",
      department: "Copán",
      municipality: null,
      createdOn: "2026-12-04",
      expiresOn: "2026-12-11",
      offersCount: 1,
      myOffer: offer(),
    };
    const server = mockServer({
      "GET /auth/me": { body: { user: lenderOwner } },
      "GET /marketplace/lender/requests": { body: { requests: [zone] } },
      "POST /marketplace/lender/offers/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1/revise": { body: { offer: offer({ rateBp: 400 }) } },
      ...noNotifications,
    });

    renderAt("/mercado");
    await user.click(await screen.findByRole("button", { name: "Corregir oferta" }));
    const rate = screen.getByLabelText("Tasa de interés (%)");
    expect(rate).toHaveValue("5");
    await user.clear(rate);
    await user.type(rate, "4");
    await user.click(screen.getByRole("button", { name: "Guardar corrección" }));

    await screen.findByText("Oferta corregida. La persona recibió un aviso.");
    expect(server.last("POST", "/marketplace/lender/offers/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1/revise")!.body).toMatchObject({ rateBp: 400, interestMethod: "FLAT", requirements: "DNI y recibo de agua" });
  });
});
