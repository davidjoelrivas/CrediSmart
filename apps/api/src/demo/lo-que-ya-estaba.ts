import type pg from "pg";
import { selectRows } from "../shared/infrastructure/postgres/sql";
import { negociosDe, PARTES_DEL_MERCADO, pendienteDe, telefonosDe, type LoQueYaEstaba, type ParteDelMercado } from "./mercado-ejemplo";

/**
 * Lo que ya hay en la base de una carga anterior del mercado de ejemplo, buscado por los correos y teléfonos del propio ejemplo.
 * Sirve para completar una carga que se cortó a la mitad sin repetir nada.
 */
export function loQueYaEstabaEnPostgres(pool: pg.Pool): LoQueYaEstaba {
  return {
    negocio: async (email) => {
      const [fila] = await selectRows(
        pool,
        `SELECT a.id AS application_id, a.organization_id, o.slug,
                (SELECT u.id FROM users u WHERE u.organization_id = a.organization_id AND u.role = 'OWNER' ORDER BY u.created_at LIMIT 1) AS owner_id,
                EXISTS (SELECT 1 FROM loans l WHERE l.organization_id = a.organization_id) AS con_creditos
           FROM lender_applications a LEFT JOIN organizations o ON o.id = a.organization_id
          WHERE lower(a.email) = lower($1) AND a.status <> 'REJECTED'
          ORDER BY (a.organization_id IS NOT NULL) DESC, a.created_at DESC
          LIMIT 1`,
        [email],
      );
      if (!fila) {
        return null;
      }
      const organizationId = fila.organization_id ? String(fila.organization_id) : null;
      return {
        applicationId: organizationId ? null : String(fila.application_id),
        organizationId,
        slug: fila.slug ? String(fila.slug) : null,
        ownerId: fila.owner_id ? String(fila.owner_id) : null,
        conCreditos: fila.con_creditos === true,
      };
    },
    telefonoRegistrado: async (telefono) =>
      (await selectRows(pool, "SELECT 1 AS hay FROM users WHERE phone = $1 AND role = 'APPLICANT' LIMIT 1", [telefono.replaceAll("-", "")])).length > 0,
    solicitudRegistrada: async (email) =>
      (await selectRows(pool, "SELECT 1 AS hay FROM lender_applications WHERE lower(email) = lower($1) LIMIT 1", [email])).length > 0,
  };
}

/** Una parte está completa si todos sus negocios están verificados y con créditos, sus solicitantes existen y su solicitud pendiente también. */
export async function parteCompleta(previo: LoQueYaEstaba, parte: ParteDelMercado): Promise<boolean> {
  for (const email of negociosDe(parte)) {
    const negocio = await previo.negocio(email);
    if (!negocio?.organizationId || !negocio.conCreditos) {
      return false;
    }
  }
  for (const telefono of telefonosDe(parte)) {
    if (!(await previo.telefonoRegistrado(telefono))) {
      return false;
    }
  }
  const pendiente = pendienteDe(parte);
  return pendiente === null || (await previo.solicitudRegistrada(pendiente));
}

/** Las partes que faltan o quedaron a medias. */
export async function partesPorCompletar(previo: LoQueYaEstaba): Promise<ParteDelMercado[]> {
  const faltan: ParteDelMercado[] = [];
  for (const parte of PARTES_DEL_MERCADO) {
    if (!(await parteCompleta(previo, parte))) {
      faltan.push(parte);
    }
  }
  return faltan;
}
