import { randomBytes } from "node:crypto";
import { parseArgs } from "node:util";
import { CreateUser } from "../modules/identity/application/create-user";
import { PostgresUserRepository } from "../modules/identity/infrastructure/postgres/postgres-identity-repositories";
import { ScryptPasswordHasher } from "../modules/identity/infrastructure/scrypt-password-hasher";
import { createPool, databaseConfigFromEnv } from "../shared/infrastructure/postgres/connection";
import { selectRows } from "../shared/infrastructure/postgres/sql";
import { UuidV7Generator } from "../shared/infrastructure/postgres/uuid";
import { runCli } from "./run-cli";

const USAGE = `Uso: pnpm --filter @app/api platform:create-admin --name "Tu nombre" --email correo@ejemplo.com

Crea una cuenta de ADMINISTRADOR DE PLATAFORMA en el negocio «plataforma» (la crea la migración 0020). Esa cuenta revisa y
verifica prestamistas; NO puede ver la cartera ni los clientes de ningún prestamista.
La contraseña sale de la variable USER_PASSWORD; si no la defines, se genera una segura y se muestra una sola vez.`;

await runCli(async () => {
  const { values } = parseArgs({ options: { name: { type: "string" }, email: { type: "string" } } });
  if (!values.name || !values.email) {
    console.log(USAGE);
    process.exitCode = 1;
    return;
  }
  const pool = createPool(databaseConfigFromEnv());
  try {
    const [platform] = await selectRows(pool, "SELECT id FROM organizations WHERE kind = 'PLATFORM' LIMIT 1");
    if (!platform) {
      throw new Error("No existe el negocio «plataforma». Aplica primero las migraciones (pnpm --filter @app/api db:migrate).");
    }
    const generated = !process.env.USER_PASSWORD;
    const password = process.env.USER_PASSWORD ?? randomBytes(12).toString("base64url");
    const user = await new CreateUser({
      users: new PostgresUserRepository(pool),
      hasher: new ScryptPasswordHasher(),
      ids: new UuidV7Generator(),
    }).execute({
      organizationId: String(platform.id),
      role: "PLATFORM_ADMIN",
      fullName: values.name,
      email: values.email,
      password,
    });
    console.log(`Administrador de plataforma creado: ${user.fullName} — ${user.email}`);
    if (generated) {
      console.log(`Contraseña (anótala ahora, no se vuelve a mostrar): ${password}`);
    }
  } finally {
    await pool.end();
  }
});
