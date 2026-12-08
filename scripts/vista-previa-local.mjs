/**
 * Levanta CrediSmart en tu computadora con una base de datos LOCAL y desechable (con el negocio de ejemplo cargado), para ver el
 * diseño real antes de subir nada. NO usa el archivo .env y NO toca producción: se niega a correr si la base no es local.
 *
 * Uso:  node scripts/vista-previa-local.mjs            (compila la web, crea la base, carga el ejemplo y abre el sistema)
 *       node scripts/vista-previa-local.mjs --sin-compilar   (usa la web ya compilada)
 * Se detiene con Ctrl + C y borra la base local.
 *
 * Necesita el PostgreSQL local de las pruebas (127.0.0.1:5432, usuario postgres sin contraseña; el mismo de `pnpm test:integration`).
 */
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const api = resolve(root, "apps/api");
const web = resolve(root, "apps/web");
const DB = "credismart_vista";
const PORT = process.env.VISTA_PORT ?? "3300";
// Una clave distinta en cada corrida (nunca una escrita en el código ni leída del entorno): solo vale para esta base local y
// desechable, y se muestra en pantalla a propósito, porque sin verla no se podría entrar.
const CLAVE_LOCAL = randomBytes(9).toString("base64url");
const admin = process.env.POSTGRES_ADMIN_URL ?? "postgres://postgres@127.0.0.1:5432/postgres";

/** Solo se acepta una base de esta misma computadora. */
export function isLocalDatabase(url) {
  try {
    const host = new URL(url).hostname;
    return host === "127.0.0.1" || host === "localhost" || host === "::1" || host === "[::1]";
  } catch {
    return false;
  }
}

async function main() {
  if (!isLocalDatabase(admin)) {
    console.error("POSTGRES_ADMIN_URL no es una base local. Este comando solo trabaja con una base de esta computadora.");
    process.exit(1);
  }
  const { Client } = createRequire(resolve(api, "package.json"))("pg");
  const client = new Client({ connectionString: admin });
  try {
    await client.connect();
  } catch (error) {
    console.error(`No pude conectar con el PostgreSQL local (${error.message}). ¿Está encendido? Es el mismo que usan las pruebas de integración.`);
    process.exit(1);
  }
  await client.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
  await client.query(`CREATE DATABASE ${DB}`);
  await client.end();
  console.log("Base local creada.");

  const env = {
    ...process.env,
    DATABASE_URL: `postgres://postgres@127.0.0.1:5432/${DB}`,
    DATABASE_PASSWORD: "",
    FIELD_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
    FIELD_HASH_KEY: randomBytes(32).toString("base64"),
    DEMO_PASSWORD: CLAVE_LOCAL,
    PUBLIC_BASE_URL: `http://localhost:${PORT}`,
    PORT,
    HOST: "127.0.0.1",
    NODE_ENV: "development",
    LOGIN_RATE_LIMIT: "1000",
    GLOBAL_RATE_LIMIT: "100000",
    BREVO_API_KEY: "",
    MAIL_FROM_ADDRESS: "",
  };
  const tsx = resolve(api, "node_modules/tsx/dist/cli.mjs");
  const run = (args, cwd, label) => {
    const result = spawnSync(process.execPath, args, { cwd, env, stdio: "inherit" });
    if (result.status !== 0) {
      console.error(`Falló: ${label}`);
      process.exit(1);
    }
  };

  if (!process.argv.includes("--sin-compilar") || !existsSync(resolve(web, "dist/index.html"))) {
    console.log("Compilando la web…");
    run([resolve(web, "node_modules/vite/bin/vite.js"), "build"], web, "compilar la web");
  }
  console.log("Cargando las tablas y el negocio de ejemplo…");
  run([tsx, "src/cli/migrate.ts"], api, "migraciones");
  run([tsx, "src/cli/seed-demo.ts"], api, "negocio de ejemplo");

  const server = spawn(process.execPath, [tsx, "src/server.ts"], { cwd: api, env, stdio: "inherit" });
  console.log(`
=========================================================
  CrediSmart (vista previa local):  http://localhost:${PORT}
  Entra con:   dueno@credismart.app   (dueño)
               cobrador@credismart.app  ·  contador@credismart.app
  Contraseña:  ${CLAVE_LOCAL}
  Es una base de ejemplo en tu computadora: nada de esto es producción.
  Para terminar: Ctrl + C (borra la base local).
=========================================================`);

  const stop = async () => {
    server.kill();
    try {
      const closing = new Client({ connectionString: admin });
      await closing.connect();
      await closing.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
      await closing.end();
      console.log("Base local borrada.");
    } catch {
      // Si no se pudo borrar, la próxima vez se vuelve a crear de cero.
    }
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
