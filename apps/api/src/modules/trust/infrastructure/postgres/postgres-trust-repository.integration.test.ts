import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPool } from "../../../../shared/infrastructure/postgres/connection";
import { FieldCipher, generateKeyPair } from "../../../../shared/infrastructure/crypto/field-cipher";
import { runStatement, selectRows } from "../../../../shared/infrastructure/postgres/sql";
import { newUuidV7 } from "../../../../shared/infrastructure/postgres/uuid";
import { seedOrganization, testDatabaseConfig } from "../../../../testing/postgres/test-database";
import type { DefaultAlertRecord } from "../../application/ports";
import { CipherNationalIdProtector, PostgresTrustRepository } from "./postgres-trust-repository";

let pool: Pool;
let repository: PostgresTrustRepository;
let protector: CipherNationalIdProtector;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

beforeAll(() => {
  pool = createPool(testDatabaseConfig());
  const cipher = FieldCipher.fromEnv(generateKeyPair());
  repository = new PostgresTrustRepository(pool, cipher);
  protector = new CipherNationalIdProtector(cipher);
});

afterAll(async () => {
  await pool.end();
});

async function newUser(organizationId: string, role: string): Promise<string> {
  const id = newUuidV7();
  await runStatement(pool, "INSERT INTO users (id, organization_id, role, full_name, email, password_hash) VALUES ($1, $2, $3, 'Persona de prueba', $4, 'x')", [id, organizationId, role, `${id}@prueba.test`]);
  return id;
}

/** Un préstamo activo con dos cuotas: la primera vencida en junio y pagada a medias, la segunda sin pagar. */
async function activeLoan(organizationId: string, borrowerId: string): Promise<string> {
  const loanId = newUuidV7();
  await runStatement(
    pool,
    `INSERT INTO loans (id, organization_id, borrower_id, code, principal, rate_bp, rate_period, payment_frequency,
       installments_count, interest_method, start_date, apr_bp, status, approved_on, disbursed_on)
     VALUES ($1, $2, $3, $4, 100000, 500, 'MONTHLY', 'MONTHLY', 2, 'FLAT', '2026-05-01', 1000, 'ACTIVE', '2026-05-01', '2026-05-01')`,
    [loanId, organizationId, borrowerId, `X-${loanId.slice(-6)}`],
  );
  await runStatement(
    pool,
    `INSERT INTO installments (loan_id, number, organization_id, due_date, principal_due, interest_due, principal_paid)
     VALUES ($1, 1, $2, '2026-06-01', 50000, 5000, 20000), ($1, 2, $2, '2026-07-01', 50000, 5000, 0)`,
    [loanId, organizationId],
  );
  return loanId;
}

function alertOf(organizationId: string, loanId: string, borrowerId: string, reportedBy: string, nationalIdHash: string, overrides: Partial<DefaultAlertRecord> = {}): DefaultAlertRecord {
  return {
    id: newUuidV7(),
    nationalIdHash,
    organizationId,
    loanId,
    borrowerId,
    amountDueCents: 90_000,
    daysOverdue: 120,
    status: "ACTIVE",
    reportedBy,
    reportedAt: new Date(),
    expiresOn: "2028-12-01",
    closedAt: null,
    disputeReason: null,
    disputedAt: null,
    reviewNote: null,
    reviewedBy: null,
    ...overrides,
  };
}

describe("PostgresTrustRepository (red de confianza)", () => {
  it("calcula del préstamo lo que necesita la alerta: saldo, cuota más antigua impaga y consentimiento", async () => {
    const { organizationId, borrowerId } = await seedOrganization(pool);
    await runStatement(pool, "UPDATE borrowers SET privacy_consent_at = now() WHERE id = $1", [borrowerId]);
    const loanId = await activeLoan(organizationId, borrowerId);

    const snapshot = await repository.loanSnapshot(organizationId, loanId);
    expect(snapshot).toMatchObject({ loanId, borrowerId, status: "ACTIVE", outstandingCents: 90_000, oldestUnpaidDueDate: "2026-06-01", privacyConsented: true });
    // Otro negocio no lo encuentra.
    expect(await repository.loanSnapshot((await seedOrganization(pool)).organizationId, loanId)).toBeNull();
  });

  it("guarda la alerta, la encuentra por la huella del DNI desde cualquier negocio y no permite dos abiertas del mismo préstamo", async () => {
    const { organizationId, borrowerId } = await seedOrganization(pool);
    const owner = await newUser(organizationId, "OWNER");
    const loanId = await activeLoan(organizationId, borrowerId);
    const hash = protector.hash(`0401-1990-${String(Math.floor(Math.random() * 1e5)).padStart(5, "0")}`);
    const alert = alertOf(organizationId, loanId, borrowerId, owner, hash);
    await repository.saveAlert(alert);

    expect((await repository.openAlertsByHash(hash)).map((item) => item.id)).toEqual([alert.id]);
    expect(await repository.openAlertOfLoan(organizationId, loanId)).toMatchObject({ id: alert.id, expiresOn: "2028-12-01" });
    await expect(repository.saveAlert(alertOf(organizationId, loanId, borrowerId, owner, hash))).rejects.toMatchObject({ code: "23505" });

    // Disputa y revisión.
    await repository.updateAlert({ ...alert, status: "DISPUTED", disputeReason: "Ya pagué", disputedAt: new Date() });
    expect((await repository.disputedAlerts()).find((item) => item.id === alert.id)).toMatchObject({ disputeReason: "Ya pagué", borrowerName: "Cliente de prueba" });
  });

  it("al barrer, resuelve las alertas de préstamos pagados y vence las viejas", async () => {
    const { organizationId, borrowerId } = await seedOrganization(pool);
    const owner = await newUser(organizationId, "OWNER");
    const paidLoan = await activeLoan(organizationId, borrowerId);
    const oldLoan = await activeLoan(organizationId, borrowerId);
    const hash = protector.hash("0401199912345");
    const paid = alertOf(organizationId, paidLoan, borrowerId, owner, hash);
    const old = alertOf(organizationId, oldLoan, borrowerId, owner, hash, { expiresOn: "2026-01-01" });
    await repository.saveAlert(paid);
    await repository.saveAlert(old);
    await runStatement(pool, "UPDATE installments SET principal_paid = principal_due, interest_paid = interest_due WHERE loan_id = $1", [paidLoan]);
    await runStatement(pool, "UPDATE loans SET status = 'PAID_OFF', closed_on = '2026-12-01' WHERE id = $1", [paidLoan]);

    expect(await repository.sweep("2026-12-10", new Date())).toBeGreaterThanOrEqual(2);
    expect((await repository.findAlert(paid.id))?.status).toBe("RESOLVED");
    expect((await repository.findAlert(old.id))?.status).toBe("EXPIRED");
  });

  it("un DNI es una sola identidad, las fotos se leen y se borran, y la revisión queda guardada", async () => {
    const [platform] = await selectRows(pool, "SELECT id FROM organizations WHERE kind = 'PLATFORM'");
    const first = await newUser(String(platform!.id), "APPLICANT");
    const second = await newUser(String(platform!.id), "APPLICANT");
    const nationalId = `0801199${String(Math.floor(Math.random() * 1e6)).padStart(6, "0")}`;
    const input = { nationalIdHash: protector.hash(nationalId), nationalIdEncrypted: protector.encrypt(nationalId), lastDigits: nationalId.slice(-4), documentPhoto: { bytes: PNG, contentType: "image/png" as const }, selfiePhoto: { bytes: PNG, contentType: "image/png" as const }, at: new Date() };
    await repository.saveIdentity({ userId: first, ...input });
    await expect(repository.saveIdentity({ userId: second, ...input })).rejects.toMatchObject({ code: "23505" });

    expect(await repository.identityByHash(input.nationalIdHash)).toMatchObject({ userId: first, status: "PENDING", lastDigits: nationalId.slice(-4) });
    expect((await repository.pendingIdentities()).some((identity) => identity.userId === first)).toBe(true);
    expect((await repository.identityPhoto(first, "selfie"))?.contentType).toBe("image/png");

    await repository.reviewIdentity({ userId: first, status: "VERIFIED", note: null, reviewerId: first, at: new Date() });
    expect((await repository.identityOfUser(first))?.status).toBe("VERIFIED");
    await repository.purgeIdentityPhotos(first);
    expect(await repository.identityPhoto(first, "document")).toBeNull();
    // La huella se conserva: el DNI sigue ocupado.
    expect((await repository.identityByHash(input.nationalIdHash))?.userId).toBe(first);
  });

  it("las filas del ranking traen a los negocios verificados con sus calificaciones, y respeta a quien pidió no aparecer", async () => {
    const { organizationId } = await seedOrganization(pool);
    const { organizationId: hidden } = await seedOrganization(pool);
    await runStatement(pool, "UPDATE organizations SET show_in_ranking = false WHERE id = $1", [hidden]);
    const rows = await repository.rankingRows();
    expect(rows.find((row) => row.organizationId === organizationId)).toMatchObject({ kind: "LENDER", completedLoans: 0, ratings: [] });
    expect(rows.find((row) => row.organizationId === hidden)).toBeUndefined();
    const stats = await repository.publicStats();
    expect(stats.verifiedBusinesses).toBeGreaterThan(0);
  });
});
