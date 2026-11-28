import { parseArgs } from "node:util";
import { resetDemo } from "../demo/reset-demo";
import { CreateUser } from "../modules/identity/application/create-user";
import { PostgresUserRepository } from "../modules/identity/infrastructure/postgres/postgres-identity-repositories";
import { ScryptPasswordHasher } from "../modules/identity/infrastructure/scrypt-password-hasher";
import { FieldCipher } from "../shared/infrastructure/crypto/field-cipher";
import { createPool, databaseConfigFromEnv } from "../shared/infrastructure/postgres/connection";
import { UuidV7Generator } from "../shared/infrastructure/postgres/uuid";
import { SystemClock } from "../shared/infrastructure/system-clock";
import { runCli } from "./run-cli";

const USAGE = `Uso: pnpm --filter @app/api db:reset:demo --yes [--sample]

BORRA todos los datos de la organización de demostración y la deja como nueva, con sus usuarios.
  --yes      Confirma que quieres borrar (sin esto no hace nada).
  --sample   Además carga clientes, préstamos y pagos ficticios. Sin esto queda vacía.
La contraseña de los usuarios sale de DEMO_PASSWORD (obligatoria).
Se niega a correr si existe cualquier organización que no sea la demo.`;

await runCli(async () => {
  const { values } = parseArgs({ options: { yes: { type: "boolean" }, sample: { type: "boolean" } } });
  const password = process.env.DEMO_PASSWORD;
  if (!values.yes || !password) {
    console.log(USAGE);
    process.exitCode = 1;
    return;
  }
  const pool = createPool(databaseConfigFromEnv());
  try {
    const createUser = new CreateUser({
      users: new PostgresUserRepository(pool),
      hasher: new ScryptPasswordHasher(),
      ids: new UuidV7Generator(),
    });
    const result = await resetDemo(pool, FieldCipher.fromEnv(), new SystemClock(), createUser, password, {
      withSampleData: values.sample === true,
    });
    console.log(`Demo reiniciada: ${result.tablesCleared} tablas limpiadas, ${result.sampleData ? "con datos de ejemplo" : "vacía"}.`);
    console.log("Usuarios:");
    for (const email of result.users.created) {
      console.log(`  ${email}`);
    }
  } finally {
    await pool.end();
  }
});
