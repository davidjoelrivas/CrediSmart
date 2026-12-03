import { runStatement, type Executor } from "./sql";

/** El negocio «plataforma» (lo crea la migración 0020): ahí viven los administradores de CrediSmart. */
export const PLATFORM_ORGANIZATION_ID = "01900000-0000-7000-8000-0000000000a1";

/** Lo vuelve a crear si una limpieza total de la base lo borró. No hace nada si ya existe. */
export async function ensurePlatformOrganization(db: Executor): Promise<void> {
  await runStatement(
    db,
    `INSERT INTO organizations (id, name, slug, kind, verification_status)
     VALUES ($1, 'CrediSmart (plataforma)', 'plataforma', 'PLATFORM', 'VERIFIED')
     ON CONFLICT (id) DO NOTHING`,
    [PLATFORM_ORGANIZATION_ID],
  );
}
