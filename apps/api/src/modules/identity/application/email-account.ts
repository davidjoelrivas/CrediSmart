import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import type { AccountEmailView } from "@app/contracts";
import type { AuditLog } from "../../audit/application/ports";
import { ConflictError, UnauthorizedError, ValidationError } from "../../../shared/application/errors";
import { composeMail, type Mailer } from "../../../shared/application/mail";
import type { Clock, IdGenerator, InstantClock } from "../../../shared/application/ports";
import { InvalidUserError, normalizeEmail, validatePassword, writesAsBusiness, type Role } from "../domain/user";
import { DuplicateUserError, type AccountEmailRepository, type PasswordHasher, type SessionRepository, type UserRepository } from "./ports";

export const RESET_LINK_MINUTES = 30;
export const EMAIL_CODE_MINUTES = 15;
export const MAX_CODE_ATTEMPTS = 5;

const MINUTE_MS = 60_000;
const INVALID_LINK = "El enlace no es válido o ya venció. Pide uno nuevo desde «¿Olvidaste tu contraseña?».";
const FOOTER = "Si no fuiste tú, ignora este correo: nadie puede entrar a tu cuenta sin él.";

const sha256 = (value: string): string => createHash("sha256").update(value).digest("hex");
/** El código se resume junto con la cuenta: el mismo código en dos cuentas da resúmenes distintos. */
const codeHashOf = (userId: string, code: string): string => sha256(`${userId}:${code}`);
const firstNameOf = (fullName: string): string => fullName.trim().split(/\s+/)[0] ?? fullName;

function asValidation<T>(action: () => T): T {
  try {
    return action();
  } catch (error) {
    if (error instanceof InvalidUserError) {
      throw new ValidationError(error.message);
    }
    throw error;
  }
}

/** El negocio en cuyo nombre se le escribe a la persona (null si le escribe la plataforma). */
async function businessWriting(accounts: AccountEmailRepository, user: { role: Role; organizationId: string }): Promise<string | null> {
  return writesAsBusiness(user.role) ? accounts.businessNameOf(user.organizationId) : null;
}

interface EmailDeps {
  users: UserRepository;
  accounts: AccountEmailRepository;
  mailer: Mailer;
  ids: IdGenerator;
  instants: InstantClock;
  clock: Clock;
  audit: AuditLog;
  publicBaseUrl: string;
}

/**
 * Recuperar la contraseña por correo. La persona escribe su correo y, si es el de una cuenta activa, recibe un enlace de un
 * solo uso que vence a los 30 minutos. La respuesta es la misma exista o no la cuenta, para no delatar quién está registrado.
 */
export class PasswordRecovery {
  constructor(private readonly deps: EmailDeps & { sessions: SessionRepository; hasher: PasswordHasher }) {}

  async request(rawEmail: string): Promise<void> {
    if (!this.deps.mailer.enabled) {
      throw new ConflictError("La recuperación por correo todavía no está activa. Pide ayuda al dueño de tu negocio o a CrediSmart.");
    }
    let email: string;
    try {
      email = normalizeEmail(rawEmail);
    } catch {
      return;
    }
    const user = await this.deps.users.findByLogin({ email });
    if (!user?.email || user.status !== "ACTIVE") {
      return;
    }
    const now = this.deps.instants.now();
    const token = randomBytes(32).toString("base64url");
    await this.deps.accounts.saveResetToken(
      { id: this.deps.ids.newId(), userId: user.id, tokenHash: sha256(token), expiresAt: new Date(now.getTime() + RESET_LINK_MINUTES * MINUTE_MS) },
      now,
    );
    // El enlace va después de «#»: esa parte nunca viaja al servidor ni queda en los registros de acceso.
    const url = `${this.deps.publicBaseUrl}/restablecer#${token}`;
    const to = user.email;
    // No se espera al proveedor ni al nombre del negocio: así la respuesta tarda lo mismo exista o no la cuenta.
    void businessWriting(this.deps.accounts, user)
      .catch(() => null)
      .then((business) =>
        this.deps.mailer.send(
          composeMail({
            to,
            toName: user.fullName,
            subject: `Elige una contraseña nueva para ${business ?? "CrediSmart"}`,
            greeting: `Hola, ${firstNameOf(user.fullName)}:`,
            paragraphs: [
              `Alguien pidió cambiar la contraseña de tu cuenta de ${business ?? "CrediSmart"}. Si fuiste tú, usa el botón para elegir una nueva.`,
              `El enlace sirve una sola vez y vence en ${RESET_LINK_MINUTES} minutos.`,
            ],
            action: { label: "Elegir contraseña nueva", url },
            footer: FOOTER,
            business,
          }),
        ),
      );
  }

  /** Cambia la contraseña con el enlace: cierra todas las sesiones abiertas y da por comprobado el correo. */
  async confirm(token: string, newPassword: string): Promise<void> {
    const now = this.deps.instants.now();
    const tokenHash = sha256(token);
    const userId = await this.deps.accounts.activeResetToken(tokenHash, now);
    const user = userId ? await this.deps.users.findById(userId) : null;
    if (!user || user.status !== "ACTIVE") {
      throw new ValidationError(INVALID_LINK);
    }
    // Se valida antes de usar el enlace: una contraseña rechazada no gasta el enlace.
    asValidation(() => validatePassword(newPassword, user.email));
    if ((await this.deps.accounts.consumeResetToken(tokenHash, now)) !== user.id) {
      throw new ValidationError(INVALID_LINK);
    }
    await this.deps.users.setPasswordHash(user.id, await this.deps.hasher.hash(newPassword));
    await this.deps.sessions.revokeAllOfUser(user.id, now);
    await this.deps.accounts.markEmailVerified(user.id, now);
    await this.deps.audit.record({
      organizationId: user.organizationId,
      actorId: user.id,
      action: "PASSWORD_RESET_BY_EMAIL",
      entity: "user",
      entityId: user.id,
      on: this.deps.clock.today(),
      details: { role: user.role },
    });
    if (user.email) {
      const business = await businessWriting(this.deps.accounts, user).catch(() => null);
      void this.deps.mailer.send(
        composeMail({
          to: user.email,
          toName: user.fullName,
          subject: `Tu contraseña de ${business ?? "CrediSmart"} cambió`,
          greeting: `Hola, ${firstNameOf(user.fullName)}:`,
          paragraphs: ["La contraseña de tu cuenta se acaba de cambiar con el enlace que te enviamos, y se cerraron todas las sesiones abiertas."],
          action: { label: `Entrar a ${business ?? "CrediSmart"}`, url: `${this.deps.publicBaseUrl}/login` },
          footer: business ? `Si no fuiste tú, escribe de inmediato a ${business}.` : "Si no fuiste tú, escribe de inmediato al dueño de tu negocio o a CrediSmart.",
          business,
        }),
      );
    }
  }
}

/**
 * El correo de la cuenta de quien está conectado: agregarlo o cambiarlo (se comprueba con un código de 6 dígitos que vence a
 * los 15 minutos y admite 5 intentos) y encender o apagar los avisos por correo.
 */
export class EmailAccount {
  constructor(private readonly deps: EmailDeps) {}

  async status(userId: string): Promise<AccountEmailView> {
    const settings = await this.deps.accounts.settingsOf(userId);
    if (!settings) {
      throw new UnauthorizedError();
    }
    return { email: settings.email, verified: settings.verified, notifications: settings.notifications, mailEnabled: this.deps.mailer.enabled };
  }

  async sendCode(userId: string, rawEmail: string): Promise<void> {
    if (!this.deps.mailer.enabled) {
      throw new ConflictError("El envío de correos todavía no está activo.");
    }
    const email = asValidation(() => normalizeEmail(rawEmail));
    const user = await this.deps.users.findById(userId);
    if (!user || user.status !== "ACTIVE") {
      throw new UnauthorizedError();
    }
    const current = await this.deps.accounts.settingsOf(userId);
    if (current?.email === email && current.verified) {
      throw new ConflictError("Ese correo ya está comprobado en tu cuenta.");
    }
    const owner = await this.deps.users.findByLogin({ email });
    if (owner && owner.id !== userId) {
      throw new ConflictError("Ese correo ya lo usa otra cuenta.");
    }
    const now = this.deps.instants.now();
    const code = randomInt(0, 1_000_000).toString().padStart(6, "0");
    await this.deps.accounts.saveEmailCode(
      { id: this.deps.ids.newId(), userId, email, codeHash: codeHashOf(userId, code), expiresAt: new Date(now.getTime() + EMAIL_CODE_MINUTES * MINUTE_MS) },
      now,
    );
    const business = await businessWriting(this.deps.accounts, user).catch(() => null);
    const sent = await this.deps.mailer.send(
      composeMail({
        to: email,
        toName: user.fullName,
        subject: `Tu código de ${business ?? "CrediSmart"}: ${code}`,
        greeting: `Hola, ${firstNameOf(user.fullName)}:`,
        paragraphs: [`Tu código para comprobar este correo es ${code}.`, `Escríbelo en ${business ?? "CrediSmart"}. Vence en ${EMAIL_CODE_MINUTES} minutos.`],
        footer: "Si no pediste este código, ignora este correo: tu dirección no se agregará a ninguna cuenta.",
        business,
      }),
    );
    if (!sent) {
      throw new ConflictError("No se pudo enviar el correo en este momento. Intenta de nuevo en unos minutos.");
    }
  }

  async verify(userId: string, code: string): Promise<AccountEmailView> {
    const user = await this.deps.users.findById(userId);
    if (!user || user.status !== "ACTIVE") {
      throw new UnauthorizedError();
    }
    const now = this.deps.instants.now();
    const pending = await this.deps.accounts.pendingEmailCode(userId);
    if (!pending || pending.expiresAt <= now) {
      throw new ValidationError("No hay un código vigente. Pide uno nuevo.");
    }
    if (pending.attempts >= MAX_CODE_ATTEMPTS) {
      throw new ValidationError("Demasiados intentos con este código. Pide uno nuevo.");
    }
    const expected = Buffer.from(pending.codeHash, "hex");
    const given = Buffer.from(codeHashOf(userId, code.trim()), "hex");
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
      await this.deps.accounts.registerFailedCodeAttempt(pending.id);
      throw new ValidationError("El código no es correcto.");
    }
    try {
      await this.deps.accounts.confirmEmail(pending.id, userId, pending.email, now);
    } catch (error) {
      if (error instanceof DuplicateUserError) {
        throw new ConflictError("Ese correo ya lo usa otra cuenta.");
      }
      throw error;
    }
    await this.deps.audit.record({
      organizationId: user.organizationId,
      actorId: user.id,
      action: "EMAIL_VERIFIED",
      entity: "user",
      entityId: user.id,
      on: this.deps.clock.today(),
      details: { changed: pending.email !== user.email },
    });
    return this.status(userId);
  }

  async setNotifications(userId: string, enabled: boolean): Promise<AccountEmailView> {
    const settings = await this.deps.accounts.settingsOf(userId);
    if (!settings) {
      throw new UnauthorizedError();
    }
    if (enabled && !settings.verified) {
      throw new ValidationError("Primero comprueba tu correo.");
    }
    await this.deps.accounts.setNotifications(userId, enabled);
    return this.status(userId);
  }
}
