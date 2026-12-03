import { asString, selectRows, type Executor } from "./sql";

/** Formato resumido del esquema que pide la revisión del curso (entregable 9): una lista de tablas con lo esencial de cada una. */
export interface TablaExportada {
  nombre: string;
  /** Cuántas filas tiene hoy la tabla. */
  filas: number;
  columnas: Array<{ nombre: string; tipo: string; pk: boolean; nulo: boolean }>;
  indices: string[];
  /** Una entrada por columna que apunta a otra tabla: «tabla.columna». */
  relaciones: Array<{ columna: string; referencia: string }>;
  /** Nombres de las políticas de seguridad por fila que existen en la base. */
  politicas_rls: string[];
}

export interface EsquemaExportado {
  generado_at: string;
  motor: string;
  tablas: TablaExportada[];
}

/**
 * Lee el esquema REAL de la base (nada escrito a mano) en el formato resumido del entregable 9. Solo cuenta filas:
 * no copia ningún dato de clientes. El orden es siempre el mismo.
 */
export async function exportarEsquemaResumido(db: Executor, generadoAt: Date = new Date()): Promise<EsquemaExportado> {
  const tablas = await selectRows(
    db,
    `SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind = 'r' ORDER BY c.relname`,
  );
  const columnas = await selectRows(
    db,
    `SELECT table_name, column_name, data_type, udt_name, is_nullable
     FROM information_schema.columns WHERE table_schema = 'public' ORDER BY table_name, ordinal_position`,
  );
  const llaves = await selectRows(
    db,
    `SELECT c.relname AS table_name, a.attname AS column_name
     FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid JOIN pg_namespace n ON n.oid = c.relnamespace
     JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = ANY (i.indkey)
     WHERE i.indisprimary AND n.nspname = 'public'`,
  );
  const indices = await selectRows(
    db,
    "SELECT tablename AS table_name, indexname AS name FROM pg_indexes WHERE schemaname = 'public' ORDER BY tablename, indexname",
  );
  const relaciones = await selectRows(
    db,
    `SELECT c.relname AS table_name, a.attname AS column_name, rc.relname AS ref_table, ra.attname AS ref_column
     FROM pg_constraint k
     JOIN pg_class c ON c.oid = k.conrelid JOIN pg_namespace n ON n.oid = c.relnamespace
     JOIN pg_class rc ON rc.oid = k.confrelid
     CROSS JOIN LATERAL unnest(k.conkey, k.confkey) AS u(attnum, refattnum)
     JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = u.attnum
     JOIN pg_attribute ra ON ra.attrelid = k.confrelid AND ra.attnum = u.refattnum
     WHERE k.contype = 'f' AND n.nspname = 'public'
     ORDER BY c.relname, a.attname, rc.relname, ra.attname`,
  );
  const politicas = await selectRows(
    db,
    "SELECT tablename AS table_name, policyname AS name FROM pg_policies WHERE schemaname = 'public' ORDER BY tablename, policyname",
  );

  const result: TablaExportada[] = [];
  for (const table of tablas) {
    const nombre = asString(table.name);
    const of = (rows: Array<Record<string, unknown>>) => rows.filter((row) => asString(row.table_name) === nombre);
    const primarias = new Set(of(llaves).map((row) => asString(row.column_name)));
    // El nombre de la tabla sale del catálogo de la base de datos (no de una persona) y se cita como identificador.
    const [conteo] = await selectRows(db, `SELECT count(*)::int AS total FROM "${nombre.replace(/"/g, '""')}"`);
    const referencias = new Set<string>();
    result.push({
      nombre,
      filas: Number(conteo?.total ?? 0),
      columnas: of(columnas).map((row) => {
        const base = asString(row.data_type) === "USER-DEFINED" ? asString(row.udt_name) : asString(row.data_type);
        return {
          nombre: asString(row.column_name),
          tipo: base,
          pk: primarias.has(asString(row.column_name)),
          nulo: asString(row.is_nullable) === "YES",
        };
      }),
      indices: of(indices).map((row) => asString(row.name)),
      // Una llave compuesta o repetida no se cuenta dos veces: una entrada por columna y destino.
      relaciones: of(relaciones)
        .map((row) => ({ columna: asString(row.column_name), referencia: `${asString(row.ref_table)}.${asString(row.ref_column)}` }))
        .filter((relacion) => {
          const clave = `${relacion.columna}->${relacion.referencia}`;
          if (referencias.has(clave)) {
            return false;
          }
          referencias.add(clave);
          return true;
        }),
      politicas_rls: of(politicas).map((row) => asString(row.name)),
    });
  }
  return { generado_at: generadoAt.toISOString().replace(/\.\d{3}Z$/, "Z"), motor: "postgres", tablas: result };
}
