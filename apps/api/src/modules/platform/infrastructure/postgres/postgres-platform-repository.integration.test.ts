import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedOrganization, testDatabaseConfig } from "../../../../testing/postgres/test-database";
import { createPool } from "../../../../shared/infrastructure/postgres/connection";
import { runStatement, selectRows } from "../../../../shared/infrastructure/postgres/sql";
import { newUuidV7 } from "../../../../shared/infrastructure/postgres/uuid";
import { DuplicateUserError } from "../../../identity/application/ports";
import type { UserRecord } from "../../../identity/domain/user";
import type { LenderApplication } from "../../domain/lender-application";
import { PostgresPlatformRepository } from "./postgres-platform-repository";

let pool: Pool;
let repository: PostgresPlatformRepository;
let adminId: string;

beforeAll(async () => {
  pool = createPool(testDatabaseConfig());
  repository = new PostgresPlatformRepository(pool);
  const [platform] = await selectRows(pool, "SELECT id FROM organizations WHERE kind = 'PLATFORM'");
  adminId = newUuidV7();
  await runStatement(
    pool,
    "INSERT INTO users (id, organization_id, role, full_name, email, password_hash) VALUES ($1, $2, 'PLATFORM_ADMIN', 'Admin de prueba', $3, 'x')",
    [adminId, String(platform!.id), `admin-${adminId.slice(-8)}@prueba.test`],
  );
});

afterAll(async () => {
  await pool.end();
});

function applicationOf(overrides: Partial<LenderApplication> = {}): LenderApplication {
  const id = newUuidV7();
  return {
    id,
    businessType: "LENDER",
    businessName: `Negocio ${id.slice(-6)}`,
    ownerName: "Dueño de prueba",
    email: `dueno-${id.slice(-8)}@prueba.test`,
    phone: "99887766",
    rtn: "08011985123456",
    permitNumber: null,
    department: "Copán",
    municipality: "Santa Rita",
    portfolioSize: "1 a 10 préstamos",
    notes: null,
    status: "REQUESTED",
    createdOn: "2026-12-03",
    acceptedTermsAt: new Date("2026-12-03T12:00:00Z"),
    reviewedBy: null,
    reviewedOn: null,
    reviewNote: null,
    organizationId: null,
    ...overrides,
  };
}

function ownerOf(organizationId: string, email: string): UserRecord {
  return {
    id: newUuidV7(),
    organizationId,
    role: "OWNER",
    fullName: "Dueño de prueba",
    email,
    phone: null,
    borrowerId: null,
    status: "ACTIVE",
    passwordHash: "hash-de-prueba",
    failedLogins: 0,
    lockedUntil: null,
  };
}

describe("negocio plataforma (migración 0020)", () => {
  it("existe un único negocio de tipo PLATFORM y los demás son prestamistas", async () => {
    const rows = await selectRows(pool, "SELECT kind, slug, verification_status FROM organizations WHERE kind = 'PLATFORM'");

    expect(rows).toEqual([{ kind: "PLATFORM", slug: "plataforma", verification_status: "VERIFIED" }]);
    const seeded = await seedOrganization(pool);
    const [lender] = await selectRows(pool, "SELECT kind, verification_status FROM organizations WHERE id = $1", [seeded.organizationId]);
    expect(lender).toEqual({ kind: "LENDER", verification_status: "VERIFIED" });
  });

  it("acepta los roles nuevos y sigue exigiendo borrower_id solo a los clientes", async () => {
    const [platform] = await selectRows(pool, "SELECT id FROM organizations WHERE kind = 'PLATFORM'");
    await runStatement(pool, "INSERT INTO users (id, organization_id, role, full_name, phone, password_hash) VALUES ($1, $2, 'APPLICANT', 'Juan', '99000001', 'x') ON CONFLICT DO NOTHING", [newUuidV7(), String(platform!.id)]);

    await expect(
      runStatement(pool, "INSERT INTO users (id, organization_id, role, full_name, phone, password_hash) VALUES ($1, $2, 'CLIENT', 'Sin cliente', '99000002', 'x')", [newUuidV7(), String(platform!.id)]),
    ).rejects.toThrow();
  });
});

describe("solicitudes de acceso de prestamistas", () => {
  it("guarda y lee una solicitud con sus fechas", async () => {
    const application = applicationOf();
    await repository.saveApplication(application);

    const found = await repository.findApplication(application.id);

    expect(found).toMatchObject({ id: application.id, businessName: application.businessName, email: application.email, status: "REQUESTED", department: "Copán", rtn: "08011985123456" });
    expect(found!.createdOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(await repository.hasOpenApplicationForEmail(application.email.toUpperCase())).toBe(true);
    expect(await repository.hasOpenApplicationForEmail("otro@prueba.test")).toBe(false);
  });

  it("verifica de forma atómica: crea el negocio, la cuenta del dueño y marca la solicitud", async () => {
    const application = applicationOf();
    await repository.saveApplication(application);
    const organizationId = newUuidV7();
    const slug = `prueba-${organizationId.slice(-8)}`;

    await repository.verifyApplication({
      applicationId: application.id,
      reviewerId: adminId,
      today: "2026-12-03",
      organization: { id: organizationId, name: application.businessName, slug, rtn: application.rtn, permitNumber: null, phone: application.phone, department: "Copán", municipality: "Santa Rita", businessType: "COMMERCE" },
      owner: ownerOf(organizationId, application.email),
    });

    const [organization] = await selectRows(pool, "SELECT kind, verification_status, slug, department, business_type FROM organizations WHERE id = $1", [organizationId]);
    expect(organization).toEqual({ kind: "LENDER", verification_status: "VERIFIED", slug, department: "Copán", business_type: "COMMERCE" });
    const owners = await selectRows(pool, "SELECT role FROM users WHERE organization_id = $1", [organizationId]);
    expect(owners).toEqual([{ role: "OWNER" }]);
    expect(await repository.findApplication(application.id)).toMatchObject({ status: "VERIFIED", organizationId, reviewedBy: adminId, reviewedOn: "2026-12-03" });
    expect(await repository.slugExists(slug)).toBe(true);
  });

  it("si el correo ya tiene cuenta no queda NADA a medias: ni negocio ni solicitud cambiada", async () => {
    const taken = applicationOf();
    const takenOrganization = newUuidV7();
    await repository.saveApplication(taken);
    await repository.verifyApplication({
      applicationId: taken.id,
      reviewerId: adminId,
      today: "2026-12-03",
      organization: { id: takenOrganization, name: taken.businessName, slug: `p-${takenOrganization.slice(-8)}`, rtn: null, permitNumber: null, phone: null, department: "Copán", municipality: null, businessType: "LENDER" },
      owner: ownerOf(takenOrganization, taken.email),
    });

    const second = applicationOf({ email: taken.email });
    await repository.saveApplication(second);
    const organizationId = newUuidV7();

    await expect(
      repository.verifyApplication({
        applicationId: second.id,
        reviewerId: adminId,
        today: "2026-12-03",
        organization: { id: organizationId, name: second.businessName, slug: `p-${organizationId.slice(-8)}`, rtn: null, permitNumber: null, phone: null, department: "Copán", municipality: null, businessType: "LENDER" },
        owner: ownerOf(organizationId, taken.email),
      }),
    ).rejects.toBeInstanceOf(DuplicateUserError);

    expect(await selectRows(pool, "SELECT 1 FROM organizations WHERE id = $1", [organizationId])).toHaveLength(0);
    expect(await repository.findApplication(second.id)).toMatchObject({ status: "REQUESTED", organizationId: null });
  });

  it("rechaza con motivo y deja constancia", async () => {
    const application = applicationOf();
    await repository.saveApplication(application);

    await repository.rejectApplication({ applicationId: application.id, reviewerId: adminId, today: "2026-12-03", note: "Falta el permiso municipal" });

    expect(await repository.findApplication(application.id)).toMatchObject({ status: "REJECTED", reviewNote: "Falta el permiso municipal", reviewedBy: adminId });
    expect(await repository.hasOpenApplicationForEmail(application.email)).toBe(false);
  });

  it("la base impide una solicitud decidida sin quién la decidió, o verificada sin negocio", async () => {
    const application = applicationOf();
    await repository.saveApplication(application);

    await expect(runStatement(pool, "UPDATE lender_applications SET status = 'VERIFIED' WHERE id = $1", [application.id])).rejects.toThrow();
    await expect(runStatement(pool, "UPDATE lender_applications SET status = 'REJECTED', reviewed_by = $2, reviewed_on = '2026-12-03' WHERE id = $1", [application.id, adminId])).rejects.toThrow();
  });
});

describe("prestamistas y suspensión", () => {
  it("la lista trae conteos y NUNCA incluye el negocio plataforma", async () => {
    const seeded = await seedOrganization(pool);

    const organizations = await repository.listOrganizations();

    const mine = organizations.find((organization) => organization.id === seeded.organizationId);
    expect(mine).toMatchObject({ verificationStatus: "VERIFIED", borrowers: 1, activeLoans: 0 });
    expect(organizations.every((organization) => organization.slug !== "plataforma")).toBe(true);
  });

  it("suspender cambia el estado y se refleja en el chequeo de acceso", async () => {
    const seeded = await seedOrganization(pool);

    expect(await repository.isOrganizationActive(seeded.organizationId)).toBe(true);
    await repository.setVerificationStatus(seeded.organizationId, "SUSPENDED");
    expect(await repository.isOrganizationActive(seeded.organizationId)).toBe(false);
    expect(await repository.findOrganization(seeded.organizationId)).toMatchObject({ kind: "LENDER", verificationStatus: "SUSPENDED" });
    await repository.setVerificationStatus(seeded.organizationId, "VERIFIED");
    expect(await repository.isOrganizationActive(seeded.organizationId)).toBe(true);
  });

  it("un negocio que no existe no se considera activo", async () => {
    expect(await repository.isOrganizationActive(newUuidV7())).toBe(false);
  });
});
