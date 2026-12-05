import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPool } from "../../../../shared/infrastructure/postgres/connection";
import { runStatement, selectRows } from "../../../../shared/infrastructure/postgres/sql";
import { newUuidV7 } from "../../../../shared/infrastructure/postgres/uuid";
import { seedOrganization, testDatabaseConfig } from "../../../../testing/postgres/test-database";
import type { CreditOffer, CreditRequest } from "../../domain/credit-request";
import { PostgresMarketplaceRepository } from "./postgres-marketplace-repository";

let pool: Pool;
let repository: PostgresMarketplaceRepository;
const DEPARTMENT = "Valle";

beforeAll(() => {
  pool = createPool(testDatabaseConfig());
  repository = new PostgresMarketplaceRepository(pool);
});

afterAll(async () => {
  await pool.end();
});

async function newUser(organizationId: string, role: string, phone: string | null = null): Promise<string> {
  const id = newUuidV7();
  await runStatement(pool, "INSERT INTO users (id, organization_id, role, full_name, email, phone, password_hash) VALUES ($1, $2, $3, 'Persona de prueba', $4, $5, 'x')", [id, organizationId, role, `${id}@prueba.test`, phone]);
  return id;
}

async function newLender(department = DEPARTMENT, status = "VERIFIED") {
  const { organizationId, borrowerId } = await seedOrganization(pool);
  await runStatement(pool, "UPDATE organizations SET department = $2, verification_status = $3 WHERE id = $1", [organizationId, department, status]);
  return { organizationId, borrowerId, ownerId: await newUser(organizationId, "OWNER") };
}

/** El pedido que se crea en el negocio del prestamista al aceptar su oferta (lo hace quien pidió el crédito). */
async function newLoanRequest(lender: { organizationId: string; borrowerId: string }, requestedBy: string): Promise<string> {
  const id = newUuidV7();
  await runStatement(pool, "INSERT INTO loan_requests (id, organization_id, borrower_id, requested_by, amount, installments, payment_frequency) VALUES ($1, $2, $3, $4, 1500000, 6, 'BIWEEKLY')", [
    id,
    lender.organizationId,
    lender.borrowerId,
    requestedBy,
  ]);
  return id;
}

async function newApplicant(): Promise<string> {
  const [platform] = await selectRows(pool, "SELECT id FROM organizations WHERE kind = 'PLATFORM'");
  return newUser(String(platform!.id), "APPLICANT", `9${String(Math.floor(Math.random() * 1e7)).padStart(7, "0")}`);
}

function requestOf(applicantUserId: string, overrides: Partial<CreditRequest> = {}): CreditRequest {
  const now = new Date();
  return {
    id: newUuidV7(),
    applicantUserId,
    amountCents: 1_500_000,
    installments: 6,
    paymentFrequency: "BIWEEKLY",
    purpose: "Prueba",
    department: DEPARTMENT,
    municipality: null,
    status: "OPEN",
    consentAt: now,
    consentVersion: "2026-12-borrador",
    createdAt: now,
    expiresAt: new Date(now.getTime() + 7 * 86_400_000),
    acceptedOfferId: null,
    acceptedOn: null,
    handoffLoanRequestId: null,
    ...overrides,
  };
}

function offerOf(requestId: string, lenderOrganizationId: string, offeredBy: string): CreditOffer {
  return {
    id: newUuidV7(),
    requestId,
    lenderOrganizationId,
    offeredBy,
    rateBp: 500,
    ratePeriod: "MONTHLY",
    interestMethod: "FLAT",
    installments: 6,
    paymentFrequency: "BIWEEKLY",
    aprBp: 9000,
    firstInstallmentCents: 270_000,
    totalToPayCents: 1_620_000,
    requirements: null,
    status: "SENT",
    createdAt: new Date(),
    revisedAt: null,
  };
}

describe("solicitudes y ofertas (migración 0022)", () => {
  it("guarda una solicitud y solo permite una abierta por persona; al cancelar se puede publicar otra", async () => {
    const applicant = await newApplicant();
    const request = requestOf(applicant);
    await repository.saveRequest(request);

    expect(await repository.findRequest(request.id)).toMatchObject({ amountCents: 1_500_000, department: DEPARTMENT, status: "OPEN", consentVersion: "2026-12-borrador" });
    await expect(repository.saveRequest(requestOf(applicant))).rejects.toThrow();
    await repository.cancelRequest(request.id);
    await expect(repository.saveRequest(requestOf(applicant))).resolves.toBeUndefined();
    expect((await repository.requestsOfApplicant(applicant)).map((item) => item.status).sort()).toEqual(["CANCELLED", "OPEN"]);
  });

  it("solo hay una oferta por prestamista en cada solicitud", async () => {
    const lender = await newLender();
    const request = requestOf(await newApplicant());
    await repository.saveRequest(request);
    await repository.saveOffer(offerOf(request.id, lender.organizationId, lender.ownerId));

    await expect(repository.saveOffer(offerOf(request.id, lender.organizationId, lender.ownerId))).rejects.toThrow();
    expect(await repository.offerOfLender(request.id, lender.organizationId)).toMatchObject({ aprBp: 9000, status: "SENT" });
  });

  it("aceptar una oferta es atómico: la elegida queda aceptada, las demás rechazadas y una segunda aceptación falla sin cambiar nada", async () => {
    const [one, two] = [await newLender(), await newLender()];
    const applicant = await newApplicant();
    const request = requestOf(applicant);
    await repository.saveRequest(request);
    const first = offerOf(request.id, one.organizationId, one.ownerId);
    const second = offerOf(request.id, two.organizationId, two.ownerId);
    await repository.saveOffer(first);
    await repository.saveOffer(second);

    const handoff = await newLoanRequest(one, applicant);
    await repository.acceptOffer({ requestId: request.id, offerId: first.id, today: "2026-12-05", handoffLoanRequestId: handoff });

    expect(await repository.findRequest(request.id)).toMatchObject({ status: "ACCEPTED", acceptedOfferId: first.id, acceptedOn: "2026-12-05", handoffLoanRequestId: handoff });
    expect((await repository.findOffer(first.id))!.status).toBe("ACCEPTED");
    expect((await repository.findOffer(second.id))!.status).toBe("DECLINED");
    await expect(repository.acceptOffer({ requestId: request.id, offerId: second.id, today: "2026-12-06", handoffLoanRequestId: await newLoanRequest(two, applicant) })).rejects.toThrow();
    expect(await repository.findRequest(request.id)).toMatchObject({ acceptedOfferId: first.id });
    expect((await repository.findOffer(second.id))!.status).toBe("DECLINED");
  });

  it("el seguimiento lee el estado del pedido en el negocio del prestamista, y la base no deja un pedido en una solicitud abierta", async () => {
    const lender = await newLender();
    const applicant = await newApplicant();
    const handoff = await newLoanRequest(lender, applicant);

    expect(await repository.handoffStatus(lender.organizationId, handoff)).toEqual({ status: "PENDING", decidedOn: null, note: null });
    await runStatement(pool, "UPDATE loan_requests SET status = 'REJECTED', decided_by = $2, decided_on = '2026-12-06', decision_note = 'Sin referencias' WHERE id = $1", [handoff, lender.ownerId]);
    expect(await repository.handoffStatus(lender.organizationId, handoff)).toEqual({ status: "REJECTED", decidedOn: "2026-12-06", note: "Sin referencias" });
    // Desde otro negocio, ese pedido «no existe».
    expect(await repository.handoffStatus((await newLender()).organizationId, handoff)).toBeNull();

    const open = requestOf(applicant, { department: "Lempira" });
    await repository.saveRequest(open);
    await expect(runStatement(pool, "UPDATE credit_requests SET handoff_loan_request_id = $2 WHERE id = $1", [open.id, handoff])).rejects.toThrow();
  });

  it("corregir una oferta cambia sus condiciones y guarda la fecha; una retirada se puede volver a enviar", async () => {
    const lender = await newLender();
    const request = requestOf(await newApplicant());
    await repository.saveRequest(request);
    const offer = offerOf(request.id, lender.organizationId, lender.ownerId);
    await repository.saveOffer(offer);
    const at = new Date();

    await repository.reviseOffer({ ...offer, rateBp: 400, aprBp: 7000, totalToPayCents: 1_600_000, revisedAt: at });
    expect(await repository.findOffer(offer.id)).toMatchObject({ rateBp: 400, aprBp: 7000, totalToPayCents: 1_600_000, status: "SENT" });
    expect((await repository.findOffer(offer.id))!.revisedAt!.getTime()).toBe(at.getTime());

    await repository.setOfferStatus(offer.id, "WITHDRAWN");
    await repository.reviseOffer({ ...offer, rateBp: 450, revisedAt: new Date() });
    expect(await repository.findOffer(offer.id)).toMatchObject({ rateBp: 450, status: "SENT" });

    // Una oferta ya rechazada o aceptada no se toca.
    await repository.setOfferStatus(offer.id, "DECLINED");
    await repository.reviseOffer({ ...offer, rateBp: 999, revisedAt: new Date() });
    expect(await repository.findOffer(offer.id)).toMatchObject({ rateBp: 450, status: "DECLINED" });
  });

  it("las listas leen ofertas y prestamistas en lote", async () => {
    const [one, two] = [await newLender(), await newLender()];
    const [first, second] = [requestOf(await newApplicant()), requestOf(await newApplicant())];
    await repository.saveRequest(first);
    await repository.saveRequest(second);
    await repository.saveOffer(offerOf(first.id, one.organizationId, one.ownerId));
    await repository.saveOffer(offerOf(second.id, two.organizationId, two.ownerId));

    const offers = await repository.offersOfRequests([first.id, second.id]);
    const lenders = await repository.lenderInfos([one.organizationId, two.organizationId, one.organizationId]);

    expect(offers.map((offer) => offer.requestId).sort()).toEqual([first.id, second.id].sort());
    expect(await repository.offersOfRequests([])).toEqual([]);
    expect([...lenders.keys()].sort()).toEqual([one.organizationId, two.organizationId].sort());
    expect(lenders.get(one.organizationId)!.verifiedSince).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("la base impide una solicitud «aceptada» sin oferta elegida", async () => {
    const request = requestOf(await newApplicant());
    await repository.saveRequest(request);

    await expect(runStatement(pool, "UPDATE credit_requests SET status = 'ACCEPTED' WHERE id = $1", [request.id])).rejects.toThrow();
  });

  it("las solicitudes vencidas se marcan como caducadas y no salen en la zona", async () => {
    const request = requestOf(await newApplicant(), { department: "Gracias a Dios", expiresAt: new Date(Date.now() - 1000) });
    await repository.saveRequest(request);

    expect((await repository.openRequestsInDepartment("Gracias a Dios", new Date())).map((item) => item.id)).not.toContain(request.id);
    await repository.expireOverdue(new Date());
    expect((await repository.findRequest(request.id))!.status).toBe("EXPIRED");
  });
});

describe("prestamistas de una zona", () => {
  it("incluye solo prestamistas verificados de ese departamento, con los dueños que reciben los avisos", async () => {
    const department = "Ocotepeque";
    const active = await newLender(department);
    const suspended = await newLender(department, "SUSPENDED");
    const elsewhere = await newLender("Atlántida");

    const found = await repository.lendersInDepartment(department);

    expect(found.map((lender) => lender.organizationId)).toContain(active.organizationId);
    expect(found.map((lender) => lender.organizationId)).not.toContain(suspended.organizationId);
    expect(found.map((lender) => lender.organizationId)).not.toContain(elsewhere.organizationId);
    expect(found.find((lender) => lender.organizationId === active.organizationId)!.ownerUserIds).toEqual([active.ownerId]);
    expect(await repository.lenderInfo(suspended.organizationId)).toMatchObject({ active: false, department });
    expect(await repository.lenderInfo(active.organizationId)).toMatchObject({ active: true });
  });

  it("el negocio plataforma no es un prestamista", async () => {
    const [platform] = await selectRows(pool, "SELECT id FROM organizations WHERE kind = 'PLATFORM'");

    expect(await repository.lenderInfo(String(platform!.id))).toBeNull();
  });
});

describe("avisos", () => {
  it("cada persona ve los suyos, se cuentan los no leídos y se marcan por id o todos", async () => {
    const [first, second] = [await newApplicant(), await newApplicant()];
    await repository.addNotifications(
      [
        { userId: first, kind: "A", title: "Uno" },
        { userId: first, kind: "B", title: "Dos", body: "texto", link: "/mercado" },
        { userId: second, kind: "A", title: "De otra persona" },
      ],
      new Date(),
    );

    const mine = await repository.notificationsOf(first, 30);
    expect(mine).toHaveLength(2);
    expect(await repository.unreadCount(first)).toBe(2);

    await repository.markRead(first, [mine[0]!.id], new Date());
    expect(await repository.unreadCount(first)).toBe(1);
    await repository.markRead(first, [mine[1]!.id].concat(newUuidV7()), new Date());
    await repository.markRead(first, undefined, new Date());
    expect(await repository.unreadCount(first)).toBe(0);
    expect(await repository.unreadCount(second)).toBe(1);
  });
});
