import { runStatement, type Executor } from "./sql";

import { PLATFORM_ORGANIZATION_ID } from "../../application/platform";

export { PLATFORM_ORGANIZATION_ID };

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
