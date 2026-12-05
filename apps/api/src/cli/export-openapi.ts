import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildApp } from "../http/app";
import { buildOpenApi } from "../http/openapi";
import type { Services } from "../http/services";
import { runCli } from "./run-cli";

/**
 * Guarda la documentación de la API en docs/api/openapi.json. No necesita base de datos ni servicios: solo registra las rutas
 * para leerlas (ninguna se ejecuta). Una prueba compara este archivo con lo que genera el código, así que hay que correrlo al cambiar rutas:
 *   pnpm --filter @app/api api:docs
 */
await runCli(async () => {
  // Registrar las rutas no usa los servicios (solo las ejecuciones lo hacen): basta un objeto vacío.
  const app = await buildApp({} as Services, { logLevel: "silent" });
  try {
    await app.ready();
    const { spec, missing, unprotected } = buildOpenApi(app.routeInventory);
    if (missing.length > 0 || unprotected.length > 0) {
      throw new Error(`Faltan rutas en el catálogo (${missing.join(", ")}) o hay rutas sin protección (${unprotected.join(", ")})`);
    }
    const file = resolve("../../docs/api/openapi.json");
    writeFileSync(file, `${JSON.stringify(spec, null, 2)}\n`, "utf8");
    const operations = Object.values(spec.paths as Record<string, object>).reduce((total, path) => total + Object.keys(path).length, 0);
    console.log(`Documentación de la API guardada en ${file}: ${operations} operaciones en ${Object.keys(spec.paths as object).length} direcciones.`);
  } finally {
    await app.close();
  }
});
