import { parseArgs } from "node:util";
import { InvalidUserError, normalizeEmail } from "../modules/identity/domain/user";
import { PostgresSessionRepository, PostgresUserRepository } from "../modules/identity/infrastructure/postgres/postgres-identity-repositories";
import { PostgresTwoFactorRepository } from "../modules/identity/infrastructure/postgres/postgres-two-factor-repository";
import { FieldCipher } from "../shared/infrastructure/crypto/field-cipher";
import { createPool, databaseConfigFromEnv } from "../shared/infrastructure/postgres/connection";
import { runCli } from "./run-cli";

const USAGE = `Uso: pnpm --filter @app/api users:reset-two-factor --email correo@ejemplo.com

Quita la verificación en dos pasos de una cuenta (por ejemplo, de un administrador de plataforma que perdió su teléfono y sus
códigos de respaldo, cuando no hay otro administrador que pueda hacerlo desde la pantalla) y cierra todas sus sesiones.
Si su rol la exige, tendrá que configurarla de nuevo en su siguiente inicio de sesión.`;

await runCli(async () => {
  const { values } = parseArgs({ options: { email: { type: "string" } } });
  if (!values.email) {
    console.log(USAGE);
    process.exitCode = 1;
    return;
  }
  const email = normalizeEmail(values.email);
  const pool = createPool(databaseConfigFromEnv());
  try {
    const user = await new PostgresUserRepository(pool).findByLogin({ email });
    if (!user) {
      throw new InvalidUserError(`No existe ninguna cuenta con el correo ${email}`);
    }
    // El cifrado solo hace falta para leer el secreto; para borrarlo basta con la base, pero el repositorio lo pide por completo.
    const twoFactor = new PostgresTwoFactorRepository(pool, FieldCipher.fromEnv());
    if (!(await twoFactor.remove(user.id))) {
      console.log(`${user.fullName} no tiene la verificación en dos pasos activa. No se cambió nada.`);
      return;
    }
    await new PostgresSessionRepository(pool).revokeAllOfUser(user.id, new Date());
    console.log(`Verificación en dos pasos quitada para ${user.fullName}. Sus sesiones abiertas se cerraron.`);
  } finally {
    await pool.end();
  }
});
