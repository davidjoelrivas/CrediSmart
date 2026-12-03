import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPool } from "../../../../shared/infrastructure/postgres/connection";
import { runStatement, selectRows } from "../../../../shared/infrastructure/postgres/sql";
import { newUuidV7 } from "../../../../shared/infrastructure/postgres/uuid";
import { seedOrganization, testDatabaseConfig } from "../../../../testing/postgres/test-database";
import { PostgresUserRepository } from "../../../identity/infrastructure/postgres/postgres-identity-repositories";
import { PostgresMarketplaceRepository } from "../../../marketplace/infrastructure/postgres/postgres-marketplace-repository";
import { PostgresPlatformRepository } from "./postgres-platform-repository";

let pool: Pool;
let platform: PostgresPlatformRepository;
let users: PostgresUserRepository;

beforeAll(() => {
  pool = createPool(testDatabaseConfig());
  platform = new PostgresPlatformRepository(pool);
  users = new PostgresUserRepository(pool);
});

afterAll(async () => {
  await pool.end();
});

const unique = () => newUuidV7().slice(-12);

async function newUser(organizationId: string, role: string, fullName: string, options: { phone?: string | null; email?: string | null } = {}): Promise<string> {
  const id = newUuidV7();
  await runStatement(pool, "INSERT INTO users (id, organization_id, role, full_name, email, phone, password_hash) VALUES ($1, $2, $3, $4, $5, $6, 'x')", [
    id,
    organizationId,
    role,
    fullName,
    options.email === undefined ? `${id}@prueba.test` : options.email,
    options.phone ?? null,
  ]);
  return id;
}

async function platformOrganizationId(): Promise<string> {
  const [row] = await selectRows(pool, "SELECT id FROM organizations WHERE kind = 'PLATFORM'");
  return String(row!.id);
}

describe("buscar cuentas para el soporte de la plataforma", () => {
  it("encuentra solicitantes y dueños por nombre, correo, teléfono y nombre del negocio, y nunca al personal ni a otros administradores", async () => {
    const tag = `Zeta${unique()}`;
    const platformId = await platformOrganizationId();
    const { organizationId } = await seedOrganization(pool);
    await runStatement(pool, "UPDATE organizations SET name = $2 WHERE id = $1", [organizationId, `Negocio ${tag}`]);
    const phone = `9${String(Math.floor(Math.random() * 1e7)).padStart(7, "0")}`;
    const applicant = await newUser(platformId, "APPLICANT", `Solicitante ${tag}`, { phone, email: null });
    const owner = await newUser(organizationId, "OWNER", `Dueño ${tag}`);
    await newUser(organizationId, "COLLECTOR", `Cobrador ${tag}`);
    await newUser(platformId, "PLATFORM_ADMIN", `Admin ${tag}`);

    const byName = await platform.searchAccounts(tag, 25);
    const byPhone = await platform.searchAccounts(phone.slice(0, 4) + "-" + phone.slice(4), 25);
    const byBusiness = await platform.searchAccounts(`Negocio ${tag}`, 25);

    expect(byName.map((account) => account.id).sort()).toEqual([applicant, owner].sort());
    expect(byName.find((account) => account.id === applicant)).toMatchObject({ role: "APPLICANT", organizationName: "CrediSmart (plataforma)", phone, status: "ACTIVE" });
    expect(byPhone.map((account) => account.id)).toContain(applicant);
    expect(byBusiness.map((account) => account.id)).toContain(owner);
    expect(byName.some((account) => account.fullName.startsWith("Cobrador") || account.fullName.startsWith("Admin"))).toBe(false);
  });

  it("los comodines que escribe la persona se buscan como texto: «%%» no devuelve a todo el mundo", async () => {
    await newUser(await platformOrganizationId(), "APPLICANT", `Persona ${unique()}`);

    expect(await platform.searchAccounts("%%", 25)).toEqual([]);
    expect(await platform.searchAccounts("__", 25)).toEqual([]);
  });

  it("respeta el límite de resultados", async () => {
    const tag = `Lim${unique()}`;
    const platformId = await platformOrganizationId();
    for (let index = 0; index < 4; index++) {
      await newUser(platformId, "APPLICANT", `${tag} ${index}`);
    }

    expect(await platform.searchAccounts(tag, 3)).toHaveLength(3);
  });
});

describe("anonimizar una cuenta (eliminar la cuenta de un solicitante)", () => {
  it("borra nombre y teléfono, la deja inactiva con un correo marcado como eliminado y libera el teléfono", async () => {
    const platformId = await platformOrganizationId();
    const phone = `9${String(Math.floor(Math.random() * 1e7)).padStart(7, "0")}`;
    const id = await newUser(platformId, "APPLICANT", "Juan Eliminar", { phone, email: null });

    await users.anonymize(id, `eliminada-${id}@cuenta-eliminada.invalid`);

    const [row] = await selectRows(pool, "SELECT full_name, email, phone, status FROM users WHERE id = $1", [id]);
    expect(row).toMatchObject({ full_name: "Cuenta eliminada", email: `eliminada-${id}@cuenta-eliminada.invalid`, phone: null, status: "DISABLED" });
    await expect(newUser(platformId, "APPLICANT", "Juan Nuevo", { phone, email: null })).resolves.toBeTypeOf("string");
  });

  it("borrar los avisos de una persona no toca los de otra", async () => {
    const market = new PostgresMarketplaceRepository(pool);
    const platformId = await platformOrganizationId();
    const [one, two] = [await newUser(platformId, "APPLICANT", "Uno"), await newUser(platformId, "APPLICANT", "Dos")];
    await market.addNotifications([{ userId: one, kind: "A", title: "x" }, { userId: two, kind: "A", title: "y" }], new Date());

    await market.deleteNotificationsOf(one);

    expect(await market.unreadCount(one)).toBe(0);
    expect(await market.unreadCount(two)).toBe(1);
  });
});
