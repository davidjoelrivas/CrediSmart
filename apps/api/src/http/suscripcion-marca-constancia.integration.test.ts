import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PostgresNoticeRepository } from "../modules/billing/infrastructure/postgres/postgres-notice-repository";
import { PostgresCertificateRepository } from "../modules/certificates/infrastructure/postgres/postgres-certificate-repository";
import { PostgresBrandingRepository } from "../modules/organizations/infrastructure/postgres/postgres-branding-repository";
import { createPool } from "../shared/infrastructure/postgres/connection";
import { runStatement, selectRows } from "../shared/infrastructure/postgres/sql";
import { newUuidV7 } from "../shared/infrastructure/postgres/uuid";
import { testDatabaseConfig } from "../testing/postgres/test-database";

let pool: Pool;
let organizationId: string;
let userId: string;
let invoiceId: string;

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const NOW = new Date("2026-12-06T15:00:00Z");

beforeAll(async () => {
  pool = createPool(testDatabaseConfig());
  organizationId = newUuidV7();
  userId = newUuidV7();
  invoiceId = newUuidV7();
  await runStatement(pool, "INSERT INTO organizations (id, name) VALUES ($1, $2)", [organizationId, "Prestamista de prueba"]);
  await runStatement(pool, "INSERT INTO users (id, organization_id, role, full_name, email, password_hash) VALUES ($1, $2, 'OWNER', 'Dueña', $3, 'x')", [userId, organizationId, `d-${userId}@prueba.test`]);
  await runStatement(pool, "INSERT INTO subscription_invoices (id, organization_id, period, plan, amount, issued_on, due_on) VALUES ($1, $2, '2026-12', 'BASICO', 50000, '2026-12-05', '2026-12-15')", [invoiceId, organizationId]);
});

afterAll(async () => {
  await pool.end();
});

describe("avisos de pago de la suscripción (migración 0029)", () => {
  const notice = (id: string, extra: object = {}) => ({
    id,
    organizationId,
    invoiceId,
    reportedBy: userId,
    amountCents: 50_000,
    method: "TRANSFER" as const,
    reference: "TRX-1",
    paidOn: "2026-12-06",
    note: null,
    status: "PENDING" as const,
    decidedBy: null,
    decidedOn: null,
    decisionNote: null,
    createdOn: "2026-12-06",
    ...extra,
  });

  it("guarda el aviso con su comprobante, impide un segundo pendiente y se puede avisar otra vez tras rechazarlo", async () => {
    const repository = new PostgresNoticeRepository(pool);
    const first = newUuidV7();
    expect(await repository.save(notice(first), { filename: "comprobante.png", contentType: "image/png", content: PNG })).toBe(true);
    expect(await repository.save(notice(newUuidV7(), { reference: "TRX-2" }), null)).toBe(false);

    const found = (await repository.find(first))!;
    expect(found).toMatchObject({ organizationName: "Prestamista de prueba", period: "2026-12", amountCents: 50_000, status: "PENDING", hasVoucher: true });
    expect((await repository.voucher(first))?.content.equals(PNG)).toBe(true);

    expect(await repository.decide(first, { status: "REJECTED", decidedBy: userId, decidedOn: "2026-12-06", note: "No aparece" })).toBe(true);
    expect(await repository.decide(first, { status: "CONFIRMED", decidedBy: userId, decidedOn: "2026-12-06", note: null })).toBe(false);
    const second = newUuidV7();
    expect(await repository.save(notice(second, { reference: "TRX-3" }), null)).toBe(true);
    expect(await repository.voucher(second)).toBeNull();

    const pending = await repository.list({ organizationId, status: "PENDING" }, 10, 0);
    expect(pending.total).toBe(1);
    expect((await repository.list({ organizationId }, 10, 0)).total).toBe(2);
    expect(await repository.ownerUserIds(organizationId)).toEqual([userId]);
  });

  it("la base no admite un aviso rechazado sin motivo ni uno resuelto sin quién lo resolvió", async () => {
    const id = newUuidV7();
    const other = newUuidV7();
    await runStatement(pool, "INSERT INTO subscription_invoices (id, organization_id, period, plan, amount, issued_on, due_on) VALUES ($1, $2, '2026-11', 'BASICO', 50000, '2026-11-05', '2026-11-15')", [other, organizationId]);
    await expect(
      runStatement(pool, "INSERT INTO subscription_payment_notices (id, organization_id, invoice_id, reported_by, amount, method, reference, paid_on, status, decided_by, decided_on) VALUES ($1, $2, $3, $4, 100, 'TRANSFER', 'x', '2026-11-06', 'REJECTED', $4, '2026-11-07')", [id, organizationId, other, userId]),
    ).rejects.toThrow(/ck_notices_rejection|violates/i);
    await expect(
      runStatement(pool, "INSERT INTO subscription_payment_notices (id, organization_id, invoice_id, reported_by, amount, method, reference, paid_on, status) VALUES ($1, $2, $3, $4, 100, 'TRANSFER', 'x', '2026-11-06', 'CONFIRMED')", [newUuidV7(), organizationId, other, userId]),
    ).rejects.toThrow(/ck_notices_decision|violates/i);
  });
});

describe("marca del prestamista (migración 0030)", () => {
  it("guarda el color y el logo, los lee y los quita", async () => {
    const repository = new PostgresBrandingRepository(pool);
    expect(await repository.get(newUuidV7())).toBeNull();
    expect(await repository.get(organizationId)).toEqual({ name: "Prestamista de prueba", displayName: null, color: null, logo: null });

    await repository.saveColor(organizationId, "#1a237e");
    await repository.saveLogo(organizationId, { contentType: "image/png", content: PNG });
    const brand = (await repository.get(organizationId))!;
    expect(brand.color).toBe("#1a237e");
    expect(brand.logo?.contentType).toBe("image/png");
    expect(brand.logo?.content.equals(PNG)).toBe(true);

    await repository.saveLogo(organizationId, null);
    await repository.saveColor(organizationId, null);
    expect(await repository.get(organizationId)).toEqual({ name: "Prestamista de prueba", displayName: null, color: null, logo: null });
  });

  it("la base rechaza un color mal escrito, un logo de otro tipo y un logo enorme", async () => {
    await expect(runStatement(pool, "UPDATE organizations SET brand_color = '#FFF' WHERE id = $1", [organizationId])).rejects.toThrow(/ck_organizations_brand_color|violates/i);
    await expect(runStatement(pool, "UPDATE organizations SET brand_color = '#AABBCC' WHERE id = $1", [organizationId])).rejects.toThrow(/ck_organizations_brand_color|violates/i);
    await expect(runStatement(pool, "UPDATE organizations SET logo = $2, logo_content_type = 'image/gif' WHERE id = $1", [organizationId, PNG])).rejects.toThrow(/ck_organizations_logo|violates/i);
    await expect(runStatement(pool, "UPDATE organizations SET logo = $2, logo_content_type = 'image/png' WHERE id = $1", [organizationId, Buffer.alloc(262_145)])).rejects.toThrow(/ck_organizations_logo|violates/i);
    await expect(runStatement(pool, "UPDATE organizations SET logo = $2 WHERE id = $1", [organizationId, PNG])).rejects.toThrow(/ck_organizations_logo|violates/i);
  });
});

describe("constancia de pagos (migración 0031)", () => {
  let borrowerId: string;
  let requestId: string;

  beforeAll(async () => {
    borrowerId = newUuidV7();
    requestId = newUuidV7();
    await runStatement(pool, "INSERT INTO borrowers (id, organization_id, full_name, national_id_enc, national_id_hash, status) VALUES ($1, $2, 'María López', $3, $4, 'ACTIVE')", [borrowerId, organizationId, Buffer.from("x"), newUuidV7().replace(/-/g, "").repeat(2)]);
    const [platform] = await selectRows(pool, "SELECT id FROM organizations WHERE kind = 'PLATFORM'");
    const applicant = newUuidV7();
    await runStatement(pool, "INSERT INTO users (id, organization_id, role, full_name, phone, password_hash) VALUES ($1, $2, 'APPLICANT', 'Juan', $3, 'x')", [applicant, platform!.id, String(40_000_000 + Math.floor(Math.random() * 50_000_000))]);
    await runStatement(
      pool,
      "INSERT INTO credit_requests (id, applicant_user_id, amount, installments, payment_frequency, department, consent_at, consent_version, expires_at) VALUES ($1, $2, 100000, 6, 'BIWEEKLY', 'Copán', now(), 'v1', now() + interval '7 days')",
      [requestId, applicant],
    );
  });

  const certificate = (code: string) => ({
    id: newUuidV7(),
    organizationId,
    borrowerId,
    issuedBy: userId,
    code,
    borrowerLabel: "María L.",
    stats: { dueInstallments: 4, paidOnTime: 3, paidLate: 1, unpaidOverdue: 0, worstDaysLate: 5, paidOffLoans: 1, writtenOffLoans: 0 },
    issuedOn: "2026-12-06",
    expiresOn: "2027-03-06",
    revokedAt: null,
  });

  it("guarda la constancia con sus hechos, la encuentra por su código y la anula una sola vez", async () => {
    const repository = new PostgresCertificateRepository(pool);
    const saved = certificate("ABCDEFGH2345");
    await repository.save(saved);
    expect(await repository.findByCode("ABCDEFGH2345")).toEqual(saved);
    expect(await repository.findByCode("ZZZZZZZZZZZZ")).toBeNull();
    await expect(repository.save({ ...certificate("ABCDEFGH2345") })).rejects.toThrow(/uq_payment_certificates_code|duplicate/i);

    expect(await repository.revoke(saved.id, userId, NOW)).toBe(true);
    expect(await repository.revoke(saved.id, userId, NOW)).toBe(false);
    expect((await repository.findById(saved.id))?.revokedAt?.toISOString()).toBe(NOW.toISOString());
    expect((await repository.listByBorrower(organizationId, borrowerId)).map((item) => item.code)).toContain("ABCDEFGH2345");
  });

  it("se adjunta a una solicitud del mercado (una por solicitud), se reemplaza y se quita", async () => {
    const repository = new PostgresCertificateRepository(pool);
    const first = certificate("BCDEFGHJ3456");
    const second = certificate("CDEFGHJK4567");
    await repository.save(first);
    await repository.save(second);

    expect((await repository.forRequests([requestId])).size).toBe(0);
    await repository.attach(requestId, first.id, NOW);
    await repository.attach(requestId, second.id, NOW);
    const attached = await repository.forRequests([requestId, newUuidV7()]);
    expect([...attached.keys()]).toEqual([requestId]);
    expect(attached.get(requestId)?.code).toBe("CDEFGHJK4567");
    expect((await repository.forRequests([])).size).toBe(0);

    await repository.detach(requestId);
    expect((await repository.forRequests([requestId])).size).toBe(0);
  });
});
