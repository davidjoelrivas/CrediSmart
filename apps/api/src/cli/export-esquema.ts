import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { createPool, databaseConfigFromEnv } from "../shared/infrastructure/postgres/connection";
import { exportarEsquemaResumido } from "../shared/infrastructure/postgres/verifier-export";
import { runCli } from "./run-cli";

const USAGE = `Uso: pnpm --filter @app/api db:export-esquema [--out ruta.json]

Exporta el esquema REAL de la base (tablas, columnas, llaves, índices, relaciones, políticas y cuántas filas tiene cada tabla)
en el formato resumido que pide el entregable 9. No copia datos de clientes: solo cuenta filas.`;

await runCli(async () => {
  const { values } = parseArgs({ options: { out: { type: "string", default: "../../docs/db-export.json" }, ayuda: { type: "boolean", default: false } } });
  if (values.ayuda) {
    console.log(USAGE);
    return;
  }
  const pool = createPool(databaseConfigFromEnv());
  try {
    const esquema = await exportarEsquemaResumido(pool);
    const destino = resolve(values.out);
    await mkdir(dirname(destino), { recursive: true });
    await writeFile(destino, `${JSON.stringify(esquema, null, 2)}\n`, "utf8");
    const filas = esquema.tablas.reduce((suma, tabla) => suma + tabla.filas, 0);
    const relaciones = esquema.tablas.reduce((suma, tabla) => suma + tabla.relaciones.length, 0);
    console.log(`Esquema exportado: ${esquema.tablas.length} tablas, ${relaciones} relaciones, ${filas} filas en total → ${destino}`);
  } finally {
    await pool.end();
  }
});
