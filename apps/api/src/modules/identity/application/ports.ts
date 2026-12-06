import type { LoginIdentifier, Session, User, UserRecord } from "../domain/user";

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  verify(password: string, stored: string): Promise<boolean>;
  /** Hace el mismo trabajo que una verificación real; se usa cuando el usuario no existe, para no delatarlo por el tiempo de respuesta. */
  burn(password: string): Promise<void>;
}

export interface LockoutPolicy {
  maxAttempts: number;
  lockMinutes: number;
}

export class DuplicateUserError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DuplicateUserError";
  }
}

/** Dice si el negocio de una persona puede usar el sistema (un prestamista suspendido no puede). */
export interface OrganizationGate {
  isOrganizationActive(organizationId: string): Promise<boolean>;
}

/** Traduce la dirección corta de un prestamista (`/l/<slug>`) al negocio al que pertenece. */
export interface OrganizationDirectory {
  idBySlug(slug: string): Promise<string | null>;
}

export interface UserRepository {
  create(record: UserRecord): Promise<void>;
  findById(id: string): Promise<UserRecord | null>;
  /**
   * Busca por correo o teléfono. Con `organizationId`, solo dentro de ese negocio. Un teléfono sin negocio que existe en
   * más de un negocio es ambiguo: devuelve null (no se adivina de quién es).
   */
  findByLogin(login: LoginIdentifier, organizationId?: string): Promise<UserRecord | null>;
  listByOrganization(organizationId: string): Promise<User[]>;
  /** Suma un intento fallido; al llegar al máximo bloquea la cuenta y devuelve hasta cuándo (null si no se bloqueó). */
  registerFailedLogin(userId: string, policy: LockoutPolicy, now: Date): Promise<Date | null>;
  registerSuccessfulLogin(userId: string, now: Date): Promise<void>;
  setPasswordHash(userId: string, passwordHash: string): Promise<void>;
  setStatus(userId: string, status: User["status"]): Promise<void>;
  /**
   * Borra los datos personales de una cuenta (nombre, teléfono, correo) y la deja inactiva. La fila se conserva porque la
   * historia (solicitudes, ofertas, bitácora) apunta a ella, pero ya no identifica a nadie. `placeholderEmail` ocupa el lugar
   * del correo, que la base exige cuando no hay teléfono.
   */
  anonymize(userId: string, placeholderEmail: string): Promise<void>;
}

/** El correo de una cuenta: cuál es, si ya se comprobó y si la persona quiere avisos por correo. */
export interface EmailSettings {
  email: string | null;
  verified: boolean;
  notifications: boolean;
}

export interface PendingEmailCode {
  id: string;
  email: string;
  codeHash: string;
  attempts: number;
  expiresAt: Date;
}

/** A quién se le envía un aviso por correo: cuentas activas con el correo comprobado y los avisos encendidos. */
export interface MailRecipient {
  userId: string;
  email: string;
  fullName: string;
}

/** Enlaces para recuperar la contraseña, códigos para comprobar el correo y preferencias de correo de cada cuenta. */
export interface AccountEmailRepository {
  /** Guarda un enlace nuevo y deja sin efecto los anteriores sin usar de la misma persona. */
  saveResetToken(token: { id: string; userId: string; tokenHash: string; expiresAt: Date }, now: Date): Promise<void>;
  /** De quién es un enlace vigente (sin usarlo). */
  activeResetToken(tokenHash: string, now: Date): Promise<string | null>;
  /** Usa el enlace de una sola vez: si existe, no se usó y no venció, lo marca usado y devuelve de quién es. */
  consumeResetToken(tokenHash: string, now: Date): Promise<string | null>;

  /** Guarda un código nuevo; el pendiente anterior de la persona (si había) deja de servir. */
  saveEmailCode(code: { id: string; userId: string; email: string; codeHash: string; expiresAt: Date }, now: Date): Promise<void>;
  pendingEmailCode(userId: string): Promise<PendingEmailCode | null>;
  registerFailedCodeAttempt(codeId: string): Promise<void>;
  /** Marca el código como usado y deja el correo como el de la cuenta, comprobado. Lanza DuplicateUserError si otra cuenta lo tiene. */
  confirmEmail(codeId: string, userId: string, email: string, now: Date): Promise<void>;

  settingsOf(userId: string): Promise<EmailSettings | null>;
  /** El correo actual quedó comprobado (por ejemplo, al restablecer la contraseña desde un enlace enviado a él). */
  markEmailVerified(userId: string, now: Date): Promise<void>;
  setNotifications(userId: string, enabled: boolean): Promise<void>;
  mailRecipients(userIds: string[]): Promise<MailRecipient[]>;
}

export interface SessionRepository {
  create(session: Session, meta: { userAgent: string | null; ip: string | null }): Promise<void>;
  findByTokenHash(tokenHash: string): Promise<Session | null>;
  revoke(sessionId: string, now: Date): Promise<void>;
  revokeAllOfUser(userId: string, now: Date): Promise<void>;
  /** Cierra todas las sesiones de la persona menos la indicada (la que está usando ahora). */
  revokeOthers(userId: string, keepSessionId: string, now: Date): Promise<void>;
}
