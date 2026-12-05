import { Money } from "@app/domain";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMemoryServices } from "../testing/memory-services";
import { buildApp } from "./app";
import { SESSION_COOKIE } from "./security";

const PLATFORM_ORG = "01900000-0000-7000-8000-0000000000a1";
const PASSWORD = "una-clave-larga-123";

let system: ReturnType<typeof createMemoryServices>;
let app: FastifyInstance;

interface Lender {
  organizationId: string;
  email: string;
  password: string;
  ownerId: string;
  session: string;
}
let uno: Lender;
let dos: Lender;
let cortes: Lender;

const send = (session: string | null, method: "GET" | "POST", url: string, payload?: unknown): Promise<LightMyRequestResponse> =>
  app.inject({ method, url, payload: payload as object, cookies: session ? { [SESSION_COOKIE]: session } : undefined });

async function sessionOf(login: string, password: string, organization?: string): Promise<string> {
  const response = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { login, password, organization } });
  expect(response.statusCode, response.body).toBe(200);
  return response.cookies.find((cookie) => cookie.name === SESSION_COOKIE)!.value;
}

async function createLender(name: string, email: string, department: string, withCapital: boolean): Promise<Lender> {
  const created = await app.inject({
    method: "POST",
    url: "/api/v1/public/lender-applications",
    payload: { businessName: name, ownerName: "Dueño", email, phone: "99000000", department, acceptTerms: true },
  });
  const admin = await sessionOf("admin@plataforma.test", PASSWORD);
  const verified = await send(admin, "POST", `/api/v1/platform/applications/${created.json().id}/verify`);
  const lender = verified.json().lender as { organizationId: string; temporaryPassword: string };
  const session = await sessionOf(email, lender.temporaryPassword);
  const me = (await send(session, "GET", "/api/v1/auth/me")).json().user;
  if (withCapital) {
    await system.services.recordCapitalMovement.execute({ organizationId: lender.organizationId, actorId: me.id }, { type: "CONTRIBUTION", amount: Money.fromLempiras("200000"), method: "CASH" });
  }
  return { organizationId: lender.organizationId, email, password: lender.temporaryPassword, ownerId: me.id, session };
}

async function registerApplicant(phone = "99887766", name = "Juan Pérez") {
  const response = await app.inject({ method: "POST", url: "/api/v1/public/applicants", payload: { fullName: name, phone, password: PASSWORD, acceptTerms: true } });
  expect(response.statusCode, response.body).toBe(201);
  const session = await sessionOf(phone, PASSWORD, "plataforma");
  return { session, id: response.json().id as string };
}

const requestBody = { amountCents: 1_500_000, installments: 6, paymentFrequency: "BIWEEKLY", purpose: "Capital para mi pulpería", department: "Copán", municipality: "Santa Rita", consent: true };
const offerBody = { rateBp: 500, ratePeriod: "MONTHLY", interestMethod: "FLAT", installments: 6, paymentFrequency: "BIWEEKLY", requirements: "DNI y recibo de agua" };

beforeEach(async () => {
  system = createMemoryServices({ today: "2026-12-05", requireFunds: true });
  app = await buildApp(system.services, { loginRateLimitPerMinute: 1000, globalRateLimitPerMinute: 10_000 });
  await system.services.createUser.execute({ organizationId: PLATFORM_ORG, role: "PLATFORM_ADMIN", fullName: "Admin", email: "admin@plataforma.test", password: PASSWORD });
  uno = await createLender("Créditos Uno", "uno@ejemplo.com", "Copán", true);
  dos = await createLender("Créditos Dos", "dos@ejemplo.com", "Copán", true);
  cortes = await createLender("Créditos Cortés", "cortes@ejemplo.com", "Cortés", true);
});

afterEach(async () => {
  await app.close();
});

async function publish(session: string, overrides: object = {}) {
  const response = await send(session, "POST", "/api/v1/marketplace/requests", { ...requestBody, ...overrides });
  expect(response.statusCode, response.body).toBe(201);
  return response.json().id as string;
}

describe("cuenta de solicitante", () => {
  it("se crea sin sesión y entra por la dirección «plataforma»", async () => {
    const { session } = await registerApplicant();

    const me = (await send(session, "GET", "/api/v1/auth/me")).json().user;
    expect(me).toMatchObject({ role: "APPLICANT", fullName: "Juan Pérez" });
    expect(me.permissions).toEqual(["marketplace:request"]);
  });

  it("exige aceptar las condiciones, rechaza un teléfono repetido y el campo trampa no crea nada", async () => {
    const base = { fullName: "Juan Pérez", phone: "99887766", password: PASSWORD, acceptTerms: true };

    expect((await app.inject({ method: "POST", url: "/api/v1/public/applicants", payload: { ...base, acceptTerms: false } })).statusCode).toBe(422);
    expect((await app.inject({ method: "POST", url: "/api/v1/public/applicants", payload: { ...base, password: "corta" } })).statusCode).toBe(400);
    expect((await app.inject({ method: "POST", url: "/api/v1/public/applicants", payload: base })).statusCode).toBe(201);
    const repeated = await app.inject({ method: "POST", url: "/api/v1/public/applicants", payload: base });
    expect(repeated.statusCode).toBe(409);
    const trap = await app.inject({ method: "POST", url: "/api/v1/public/applicants", payload: { ...base, phone: "99111111", website: "http://spam" } });
    expect(trap.statusCode).toBe(201);
    expect(system.users.records.size).toBeGreaterThan(0);
    expect([...system.users.records.values()].some((user) => user.phone === "99111111")).toBe(false);
  });

  it("el solicitante NO tiene acceso a nada de un prestamista", async () => {
    const { session } = await registerApplicant();

    for (const url of ["/api/v1/borrowers", "/api/v1/loans", "/api/v1/dashboard", "/api/v1/marketplace/lender/requests", "/api/v1/platform/applications"]) {
      expect((await send(session, "GET", url)).statusCode, url).toBe(403);
    }
  });
});

describe("publicar una solicitud", () => {
  it("avisa a los prestamistas verificados de su departamento y a nadie más", async () => {
    const { session } = await registerApplicant();

    await publish(session);

    for (const lender of [uno, dos]) {
      const bell = (await send(lender.session, "GET", "/api/v1/notifications")).json();
      expect(bell.unread).toBe(1);
      expect(bell.notifications[0]).toMatchObject({ kind: "NEW_REQUEST", link: "/mercado", read: false });
      expect(bell.notifications[0].title).toContain("L 15,000.00");
    }
    expect((await send(cortes.session, "GET", "/api/v1/notifications")).json().unread).toBe(0);
  });

  it("valida el consentimiento, el monto y que solo haya una solicitud abierta", async () => {
    const { session } = await registerApplicant();

    expect((await send(session, "POST", "/api/v1/marketplace/requests", { ...requestBody, consent: false })).statusCode).toBe(422);
    expect((await send(session, "POST", "/api/v1/marketplace/requests", { ...requestBody, amountCents: 100 })).statusCode).toBe(422);
    expect((await send(session, "POST", "/api/v1/marketplace/requests", { ...requestBody, department: "Narnia" })).statusCode).toBe(400);
    await publish(session);
    const second = await send(session, "POST", "/api/v1/marketplace/requests", requestBody);
    expect(second.statusCode).toBe(409);
    expect(second.json().error.message).toContain("solicitud abierta");
  });

  it("un prestamista ve la solicitud de su zona con datos mínimos: nunca el nombre ni el teléfono", async () => {
    const { session } = await registerApplicant("99887766", "Juan Pérez");
    await publish(session);

    const seen = await send(uno.session, "GET", "/api/v1/marketplace/lender/requests");

    const requests = seen.json().requests;
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ amountCents: 1_500_000, installments: 6, department: "Copán", municipality: "Santa Rita", offersCount: 0, myOffer: null });
    expect(seen.body).not.toContain("Juan");
    expect(seen.body).not.toContain("99887766");
    expect((await send(cortes.session, "GET", "/api/v1/marketplace/lender/requests")).json().requests).toHaveLength(0);
  });
});

describe("ofertas", () => {
  it("el sistema calcula la TEA y el total; el solicitante las ve ordenadas de la más barata a la más cara", async () => {
    const { session } = await registerApplicant();
    const requestId = await publish(session);

    const cheap = await send(uno.session, "POST", `/api/v1/marketplace/lender/requests/${requestId}/offers`, { ...offerBody, rateBp: 300 });
    const dear = await send(dos.session, "POST", `/api/v1/marketplace/lender/requests/${requestId}/offers`, { ...offerBody, rateBp: 800 });

    expect(cheap.statusCode, cheap.body).toBe(201);
    expect(dear.statusCode).toBe(201);
    const mine = (await send(session, "GET", "/api/v1/marketplace/requests/mine")).json().requests[0];
    expect(mine.status).toBe("OPEN");
    expect(mine.offers.map((offer: { lenderName: string }) => offer.lenderName)).toEqual(["Créditos Uno", "Créditos Dos"]);
    expect(mine.offers[0].aprBp).toBeLessThan(mine.offers[1].aprBp);
    expect(mine.offers[0].totalToPayCents).toBeGreaterThan(1_500_000);
    expect(mine.offers[0].firstInstallmentCents).toBeGreaterThan(0);
    // El prestamista no puede inventar la tasa efectiva: el sistema la calcula.
    const forged = await send(uno.session, "POST", `/api/v1/marketplace/lender/requests/${await publishFor("99000002")}/offers`, { ...offerBody, aprBp: 1 });
    expect(forged.statusCode).toBe(201);
    expect(forged.json().offer.aprBp).toBeGreaterThan(1000);
    const bell = (await send(session, "GET", "/api/v1/notifications")).json();
    expect(bell.notifications.filter((item: { kind: string }) => item.kind === "NEW_OFFER")).toHaveLength(2);
  });

  async function publishFor(phone: string): Promise<string> {
    const other = await registerApplicant(phone, "Otra Persona");
    return publish(other.session);
  }

  it("una oferta por prestamista, solo en su zona y con datos válidos", async () => {
    const { session } = await registerApplicant();
    const requestId = await publish(session);
    const url = `/api/v1/marketplace/lender/requests/${requestId}/offers`;

    expect((await send(uno.session, "POST", url, offerBody)).statusCode).toBe(201);
    expect((await send(uno.session, "POST", url, offerBody)).statusCode).toBe(409);
    expect((await send(cortes.session, "POST", url, offerBody)).statusCode).toBe(404);
    expect((await send(dos.session, "POST", url, { ...offerBody, rateBp: 0 })).statusCode).toBe(400);
    expect((await send(dos.session, "POST", url, { ...offerBody, installments: 99 })).statusCode).toBe(400);
  });

  it("respeta el tope legal que el prestamista configuró", async () => {
    const { session } = await registerApplicant();
    const requestId = await publish(session);
    await system.services.updateSettings.execute(
      { organizationId: uno.organizationId, actorId: uno.ownerId },
      { name: "Créditos Uno", aprCapBp: 6000 },
    );

    const response = await send(uno.session, "POST", `/api/v1/marketplace/lender/requests/${requestId}/offers`, { ...offerBody, rateBp: 1500 });

    expect(response.statusCode).toBe(422);
    expect(response.json().error.message).toContain("tope legal");
  });

  it("retirar una oferta la quita de la vista del solicitante; se puede volver a enviar y queda marcada como corregida", async () => {
    const { session } = await registerApplicant();
    const requestId = await publish(session);
    const offer = (await send(uno.session, "POST", `/api/v1/marketplace/lender/requests/${requestId}/offers`, offerBody)).json().offer;

    expect((await send(dos.session, "POST", `/api/v1/marketplace/lender/offers/${offer.id}/withdraw`)).statusCode).toBe(404);
    expect((await send(uno.session, "POST", `/api/v1/marketplace/lender/offers/${offer.id}/withdraw`)).statusCode).toBe(200);

    expect((await send(session, "GET", "/api/v1/marketplace/requests/mine")).json().requests[0].offers).toHaveLength(0);
    const again = await send(uno.session, "POST", `/api/v1/marketplace/lender/requests/${requestId}/offers`, { ...offerBody, rateBp: 400 });
    expect(again.statusCode, again.body).toBe(201);
    expect(again.json().offer).toMatchObject({ id: offer.id, rateBp: 400, status: "SENT" });
    expect(again.json().offer.revisedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect((await send(session, "GET", "/api/v1/marketplace/requests/mine")).json().requests[0].offers).toHaveLength(1);
    // Mientras está enviada, una segunda oferta se rechaza: se corrige la que ya existe.
    const twice = await send(uno.session, "POST", `/api/v1/marketplace/lender/requests/${requestId}/offers`, offerBody);
    expect(twice.statusCode).toBe(409);
    expect(twice.json().error.message).toContain("Corregir oferta");
  });

  it("los demás roles del prestamista no ofertan: solo el dueño", async () => {
    const collector = await system.services.createUser.execute({ organizationId: uno.organizationId, role: "COLLECTOR", fullName: "Cobrador", email: "cobrador@uno.test", password: PASSWORD });
    const session = await sessionOf("cobrador@uno.test", PASSWORD);

    expect(collector.role).toBe("COLLECTOR");
    expect((await send(session, "GET", "/api/v1/marketplace/lender/requests")).statusCode).toBe(403);
  });
});

describe("aceptar una oferta", () => {
  async function withTwoOffers() {
    const applicant = await registerApplicant();
    const requestId = await publish(applicant.session);
    const first = (await send(uno.session, "POST", `/api/v1/marketplace/lender/requests/${requestId}/offers`, offerBody)).json().offer;
    const second = (await send(dos.session, "POST", `/api/v1/marketplace/lender/requests/${requestId}/offers`, { ...offerBody, rateBp: 900 })).json().offer;
    return { applicant, requestId, first, second };
  }
  const accept = (session: string, offerId: string, body: object = {}) =>
    send(session, "POST", `/api/v1/marketplace/offers/${offerId}/accept`, { nationalId: "0801-1990-12345", address: "Barrio El Centro, Santa Rita", consentShare: true, ...body });

  it("entrega los datos SOLO al prestamista elegido y crea su cliente y su pedido allí", async () => {
    const { applicant, first } = await withTwoOffers();

    const response = await accept(applicant.session, first.id);

    expect(response.statusCode, response.body).toBe(200);
    expect(response.json().lenderName).toBe("Créditos Uno");
    const clients = (await send(uno.session, "GET", "/api/v1/borrowers?q=Juan")).json().borrowers;
    expect(clients).toHaveLength(1);
    expect(clients[0]).toMatchObject({ fullName: "Juan Pérez", phone: "99887766" });
    const orders = (await send(uno.session, "GET", "/api/v1/loan-requests")).json().requests;
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({ amountCents: 1_500_000, installments: 6, status: "PENDING" });
    expect(orders[0].purpose).toContain("Mercado de ofertas");
    // El otro prestamista no recibe nada.
    expect((await send(dos.session, "GET", "/api/v1/borrowers?q=Juan")).json().borrowers).toHaveLength(0);
    expect((await send(dos.session, "GET", "/api/v1/loan-requests")).json().requests).toHaveLength(0);
  });

  it("cierra la solicitud: la elegida queda aceptada, las demás rechazadas y el prestamista recibe su aviso", async () => {
    const { applicant, first, second } = await withTwoOffers();

    await accept(applicant.session, first.id);

    const mine = (await send(applicant.session, "GET", "/api/v1/marketplace/requests/mine")).json().requests[0];
    expect(mine).toMatchObject({ status: "ACCEPTED", acceptedLenderName: "Créditos Uno" });
    expect(mine.offers.find((offer: { id: string }) => offer.id === first.id).status).toBe("ACCEPTED");
    expect(mine.offers.find((offer: { id: string }) => offer.id === second.id).status).toBe("DECLINED");
    const bell = (await send(uno.session, "GET", "/api/v1/notifications")).json().notifications;
    expect(bell.some((item: { kind: string }) => item.kind === "OFFER_ACCEPTED")).toBe(true);
    expect((await send(dos.session, "GET", "/api/v1/marketplace/lender/requests")).json().requests).toHaveLength(0);
    expect((await accept(applicant.session, second.id)).statusCode).toBe(409);
  });

  it("exige aceptar entregar los datos y un DNI válido, y no entrega nada si falla", async () => {
    const { applicant, first } = await withTwoOffers();

    expect((await accept(applicant.session, first.id, { consentShare: false })).statusCode).toBe(422);
    expect((await accept(applicant.session, first.id, { nationalId: "123" })).statusCode).toBeGreaterThanOrEqual(400);
    expect((await send(uno.session, "GET", "/api/v1/borrowers?q=Juan")).json().borrowers).toHaveLength(0);
    expect((await send(applicant.session, "GET", "/api/v1/marketplace/requests/mine")).json().requests[0].status).toBe("OPEN");
  });

  it("nadie más puede aceptar las ofertas de otra persona", async () => {
    const { first } = await withTwoOffers();
    const stranger = await registerApplicant("99000009", "Otra Persona");

    expect((await accept(stranger.session, first.id)).statusCode).toBe(404);
    expect((await accept(uno.session, first.id)).statusCode).toBe(403);
  });

  it("si el prestamista ya no tiene capital para ese monto, no entrega los datos y pide elegir otra oferta", async () => {
    const applicant = await registerApplicant();
    const poor = await createLender("Créditos Sin Capital", "poor@ejemplo.com", "Copán", false);
    const requestId = await publish(applicant.session);
    const offer = (await send(poor.session, "POST", `/api/v1/marketplace/lender/requests/${requestId}/offers`, offerBody)).json().offer;

    const response = await accept(applicant.session, offer.id);

    expect(response.statusCode).toBe(409);
    expect(response.json().error.message).toContain("Elige otra oferta");
    expect(response.body).not.toContain("capital");
    expect((await send(poor.session, "GET", "/api/v1/borrowers?q=Juan")).json().borrowers).toHaveLength(0);
  });

  it("un prestamista suspendido deja de poder atender", async () => {
    const { applicant, first } = await withTwoOffers();
    const admin = await sessionOf("admin@plataforma.test", PASSWORD);
    await send(admin, "POST", `/api/v1/platform/organizations/${uno.organizationId}/suspend`);

    const response = await accept(applicant.session, first.id);

    expect(response.statusCode).toBe(409);
    expect(response.json().error.message).toContain("ya no está disponible");
  });
});

describe("cancelar y caducar", () => {
  it("cancelar deja sin efecto las ofertas pendientes y solo lo puede hacer su dueño", async () => {
    const { session } = await registerApplicant();
    const requestId = await publish(session);
    const offer = (await send(uno.session, "POST", `/api/v1/marketplace/lender/requests/${requestId}/offers`, offerBody)).json().offer;
    const stranger = await registerApplicant("99000009", "Otra Persona");

    expect((await send(stranger.session, "POST", `/api/v1/marketplace/requests/${requestId}/cancel`)).statusCode).toBe(404);
    expect((await send(session, "POST", `/api/v1/marketplace/requests/${requestId}/cancel`)).statusCode).toBe(200);

    expect((await send(session, "GET", "/api/v1/marketplace/requests/mine")).json().requests[0].status).toBe("CANCELLED");
    expect((await send(dos.session, "POST", `/api/v1/marketplace/lender/requests/${requestId}/offers`, offerBody)).statusCode).toBe(404);
    expect(offer.id).toBeDefined();
    // Después de cancelar puede publicar otra.
    expect((await send(session, "POST", "/api/v1/marketplace/requests", requestBody)).statusCode).toBe(201);
  });

  it("a los 7 días la solicitud caduca: desaparece para los prestamistas y ya no se puede ofertar", async () => {
    const { session } = await registerApplicant();
    const requestId = await publish(session);
    system.instants.advanceHours(24 * 8);
    // Las sesiones duran 12 horas: después de 8 días hay que volver a entrar.
    const lender = await sessionOf(uno.email, uno.password);
    const person = await sessionOf("99887766", PASSWORD, "plataforma");

    expect((await send(lender, "GET", "/api/v1/marketplace/lender/requests")).json().requests).toHaveLength(0);
    expect((await send(lender, "POST", `/api/v1/marketplace/lender/requests/${requestId}/offers`, offerBody)).statusCode).toBe(404);
    expect((await send(person, "GET", "/api/v1/marketplace/requests/mine")).json().requests[0].status).toBe("EXPIRED");
  });
});

describe("avisos (la campana)", () => {
  it("cada persona ve solo los suyos y puede marcarlos como leídos", async () => {
    const { session } = await registerApplicant();
    await publish(session);
    const before = (await send(uno.session, "GET", "/api/v1/notifications")).json();

    expect(before.unread).toBe(1);
    expect((await send(session, "GET", "/api/v1/notifications")).json().unread).toBe(0);
    expect((await send(uno.session, "POST", "/api/v1/notifications/read", { ids: [before.notifications[0].id] })).statusCode).toBe(200);
    expect((await send(uno.session, "GET", "/api/v1/notifications")).json().unread).toBe(0);
    // Marcar los avisos de otra persona no cambia nada.
    const dosBell = (await send(dos.session, "GET", "/api/v1/notifications")).json();
    await send(uno.session, "POST", "/api/v1/notifications/read", { ids: [dosBell.notifications[0].id] });
    expect((await send(dos.session, "GET", "/api/v1/notifications")).json().unread).toBe(1);
    expect((await send(null, "GET", "/api/v1/notifications")).statusCode).toBe(401);
  });
});

describe("corregir una oferta", () => {
  async function withOffer() {
    const applicant = await registerApplicant();
    const requestId = await publish(applicant.session);
    const offer = (await send(uno.session, "POST", `/api/v1/marketplace/lender/requests/${requestId}/offers`, offerBody)).json().offer;
    return { applicant, requestId, offer };
  }

  it("el prestamista corrige su oferta: el sistema recalcula todo, la marca como corregida y avisa a la persona", async () => {
    const { applicant, offer } = await withOffer();

    const revised = await send(uno.session, "POST", `/api/v1/marketplace/lender/offers/${offer.id}/revise`, { ...offerBody, rateBp: 300, interestMethod: "DECLINING" });

    expect(revised.statusCode, revised.body).toBe(200);
    expect(revised.json().offer).toMatchObject({ id: offer.id, rateBp: 300, interestMethod: "DECLINING", status: "SENT" });
    expect(revised.json().offer.aprBp).toBeLessThan(offer.aprBp);
    expect(revised.json().offer.totalToPayCents).toBeLessThan(offer.totalToPayCents);
    const mine = (await send(applicant.session, "GET", "/api/v1/marketplace/requests/mine")).json().requests[0];
    expect(mine.offers[0]).toMatchObject({ rateBp: 300 });
    expect(mine.offers[0].revisedOn).not.toBeNull();
    const bell = (await send(applicant.session, "GET", "/api/v1/notifications")).json();
    expect(bell.notifications[0]).toMatchObject({ kind: "OFFER_REVISED", title: "Créditos Uno corrigió su oferta" });
  });

  it("solo el prestamista dueño de la oferta la corrige, y respeta su tope de tasa", async () => {
    const { offer } = await withOffer();
    await system.services.updateSettings.execute({ organizationId: uno.organizationId, actorId: uno.ownerId }, { name: "Créditos Uno", aprCapBp: 6000 });

    expect((await send(dos.session, "POST", `/api/v1/marketplace/lender/offers/${offer.id}/revise`, offerBody)).statusCode).toBe(404);
    const tooHigh = await send(uno.session, "POST", `/api/v1/marketplace/lender/offers/${offer.id}/revise`, { ...offerBody, rateBp: 1500 });
    expect(tooHigh.statusCode).toBe(422);
    expect(tooHigh.json().error.message).toContain("tope legal");
  });

  it("no se corrige una oferta cuando la solicitud ya se cerró", async () => {
    const { applicant, requestId, offer } = await withOffer();
    await send(applicant.session, "POST", `/api/v1/marketplace/requests/${requestId}/cancel`);

    const response = await send(uno.session, "POST", `/api/v1/marketplace/lender/offers/${offer.id}/revise`, { ...offerBody, rateBp: 300 });

    expect(response.statusCode).toBe(409);
  });
});

describe("perfil del prestamista y seguimiento del pedido", () => {
  async function accepted() {
    const applicant = await registerApplicant();
    const requestId = await publish(applicant.session);
    const offer = (await send(uno.session, "POST", `/api/v1/marketplace/lender/requests/${requestId}/offers`, offerBody)).json().offer;
    const response = await send(applicant.session, "POST", `/api/v1/marketplace/offers/${offer.id}/accept`, { nationalId: "0801-1990-12345", address: "Barrio El Centro", consentShare: true });
    expect(response.statusCode, response.body).toBe(200);
    return applicant;
  }

  const mine = async (session: string) => (await send(session, "GET", "/api/v1/marketplace/requests/mine")).json().requests[0];

  it("cada oferta muestra la zona del prestamista y desde cuándo está verificado", async () => {
    const applicant = await registerApplicant();
    const requestId = await publish(applicant.session);
    await send(uno.session, "POST", `/api/v1/marketplace/lender/requests/${requestId}/offers`, offerBody);

    const offer = (await mine(applicant.session)).offers[0];

    expect(offer).toMatchObject({ lenderName: "Créditos Uno", lenderDepartment: "Copán" });
    expect(offer.lenderVerifiedSince).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(offer.revisedOn).toBeNull();
  });

  it("después de elegir, la persona ve su pedido en revisión, y luego aprobado", async () => {
    const applicant = await accepted();
    expect((await mine(applicant.session)).handoff).toEqual({ status: "PENDING", decidedOn: null, note: null });

    const order = (await send(uno.session, "GET", "/api/v1/loan-requests")).json().requests[0];
    const decided = await send(uno.session, "POST", `/api/v1/loan-requests/${order.id}/decision`, { decision: "APPROVE" });
    expect(decided.statusCode, decided.body).toBe(200);

    expect((await mine(applicant.session)).handoff).toMatchObject({ status: "APPROVED", decidedOn: "2026-12-05" });
  });

  it("si el prestamista lo rechaza, la persona ve el motivo", async () => {
    const applicant = await accepted();
    const order = (await send(uno.session, "GET", "/api/v1/loan-requests")).json().requests[0];

    await send(uno.session, "POST", `/api/v1/loan-requests/${order.id}/decision`, { decision: "REJECT", note: "No pudimos confirmar tus referencias" });

    expect((await mine(applicant.session)).handoff).toEqual({ status: "REJECTED", decidedOn: "2026-12-05", note: "No pudimos confirmar tus referencias" });
  });

  it("una solicitud que no se aceptó no tiene seguimiento", async () => {
    const applicant = await registerApplicant();
    await publish(applicant.session);

    expect((await mine(applicant.session)).handoff).toBeNull();
  });
});
