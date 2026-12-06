import { createHash, randomBytes } from "node:crypto";
import { ForbiddenError, UnauthorizedError } from "../../../shared/application/errors";
import type { IdGenerator, InstantClock } from "../../../shared/application/ports";
import { InvalidUserError, parseLoginIdentifier, type LoginIdentifier, type User, type UserRecord } from "../domain/user";
import { newSessionToken } from "./session-token";
import type { LockoutPolicy, OrganizationDirectory, OrganizationGate, PasswordHasher, SessionRepository, TwoFactorRepository, UserRepository } from "./ports";

export const DEFAULT_LOCKOUT: LockoutPolicy = { maxAttempts: 5, lockMinutes: 15 };
export const SESSION_HOURS = 12;
/** El reto de dos pasos vence pronto: la persona acaba de escribir su contraseña y tiene el teléfono en la mano. */
export const CHALLENGE_MINUTES = 5;

/** Mismo mensaje para "no existe" y "contraseña incorrecta": así no se averigua qué cuentas existen. */
const INVALID_CREDENTIALS = "Credenciales incorrectas";

export class AccountLockedError extends Error {
  constructor(readonly lockedUntil: Date) {
    super("Demasiados intentos fallidos. Intenta de nuevo más tarde.");
    this.name = "AccountLockedError";
  }
}

/**
 * La contraseña es correcta pero la cuenta tiene verificación en dos pasos: todavía NO hay sesión. Trae el reto que la persona
 * resuelve con el código de su app autenticadora (o uno de respaldo). Así ningún camino crea una sesión sin el segundo paso.
 */
export class TwoFactorRequiredError extends Error {
  constructor(
    readonly challenge: string,
    readonly expiresAt: Date,
  ) {
    super("Falta el código de verificación en dos pasos.");
    this.name = "TwoFactorRequiredError";
  }
}

export const challengeHashOf = (challenge: string): string => createHash("sha256").update(challenge).digest("hex");

export interface LoginInput {
  /** Correo o teléfono. */
  login: string;
  password: string;
  /** La dirección corta del prestamista por donde entra (por ejemplo, «credito-inteligente»). Opcional. */
  organizationSlug?: string;
  userAgent?: string | null;
  ip?: string | null;
}

export interface LoginResult {
  /** Token que se entrega en la cookie; no se guarda en ningún otro lado. */
  token: string;
  expiresAt: Date;
  user: User;
}

/**
 * Inicio de sesión: verifica la contraseña, bloquea la cuenta tras varios intentos fallidos y
 * crea la sesión. Tarda parecido exista o no el usuario, para no delatar qué cuentas existen.
 */
export class Login {
  constructor(
    private readonly deps: {
      users: UserRepository;
      sessions: SessionRepository;
      hasher: PasswordHasher;
      clock: InstantClock;
      ids: IdGenerator;
      lockout?: LockoutPolicy;
      sessionHours?: number;
      /** Si se indica, un negocio suspendido no deja entrar a nadie de su equipo. */
      organizationGate?: OrganizationGate;
      /** Para entrar por la dirección de un prestamista. */
      organizationDirectory?: OrganizationDirectory;
      /** Si se indica, una cuenta con verificación en dos pasos recibe un reto en lugar de una sesión. */
      twoFactor?: TwoFactorRepository;
    },
  ) {}

  async execute(input: LoginInput): Promise<LoginResult> {
    const lockout = this.deps.lockout ?? DEFAULT_LOCKOUT;
    const now = this.deps.clock.now();

    let identifier: LoginIdentifier;
    try {
      identifier = parseLoginIdentifier(input.login);
    } catch (error) {
      if (error instanceof InvalidUserError) {
        await this.deps.hasher.burn(input.password);
        throw new UnauthorizedError(INVALID_CREDENTIALS);
      }
      throw error;
    }

    let organizationId: string | undefined;
    if (input.organizationSlug) {
      const found = await this.deps.organizationDirectory?.idBySlug(input.organizationSlug.trim().toLowerCase());
      if (!found) {
        // Una dirección que no existe se trata igual que una contraseña incorrecta: no se delata nada.
        await this.deps.hasher.burn(input.password);
        throw new UnauthorizedError(INVALID_CREDENTIALS);
      }
      organizationId = found;
    }
    const record = await this.deps.users.findByLogin(identifier, organizationId);
    if (!record || record.status !== "ACTIVE") {
      await this.deps.hasher.burn(input.password);
      throw new UnauthorizedError(INVALID_CREDENTIALS);
    }
    if (record.lockedUntil && record.lockedUntil > now) {
      throw new AccountLockedError(record.lockedUntil);
    }

    const valid = await this.deps.hasher.verify(input.password, record.passwordHash);
    if (!valid) {
      const lockedUntil = await this.deps.users.registerFailedLogin(record.id, lockout, now);
      if (lockedUntil) {
        throw new AccountLockedError(lockedUntil);
      }
      throw new UnauthorizedError(INVALID_CREDENTIALS);
    }

    if (this.deps.organizationGate && !(await this.deps.organizationGate.isOrganizationActive(record.organizationId))) {
      throw new ForbiddenError("Esta cuenta está suspendida. Escribe a CrediSmart para resolverlo.");
    }
    if (this.deps.twoFactor && (await this.deps.twoFactor.isEnabled(record.id))) {
      const challenge = randomBytes(32).toString("base64url");
      const expiresAt = new Date(now.getTime() + CHALLENGE_MINUTES * 60_000);
      await this.deps.twoFactor.saveChallenge({ id: this.deps.ids.newId(), userId: record.id, tokenHash: challengeHashOf(challenge), expiresAt }, now);
      throw new TwoFactorRequiredError(challenge, expiresAt);
    }
    await this.deps.users.registerSuccessfulLogin(record.id, now);
    return issueSession(this.deps, record, now, input);
  }
}

/** Crea la sesión de una persona que ya probó quién es (con la contraseña y, si la tiene, el segundo paso). */
export async function issueSession(
  deps: { sessions: SessionRepository; ids: IdGenerator; sessionHours?: number },
  record: UserRecord,
  now: Date,
  meta: { userAgent?: string | null; ip?: string | null },
): Promise<LoginResult> {
  const { token, tokenHash } = newSessionToken();
  const expiresAt = new Date(now.getTime() + (deps.sessionHours ?? SESSION_HOURS) * 3_600_000);
  await deps.sessions.create(
    { id: deps.ids.newId(), userId: record.id, tokenHash, expiresAt, revokedAt: null },
    { userAgent: meta.userAgent?.slice(0, 200) ?? null, ip: meta.ip ?? null },
  );
  return {
    token,
    expiresAt,
    user: {
      id: record.id,
      organizationId: record.organizationId,
      role: record.role,
      fullName: record.fullName,
      email: record.email,
      phone: record.phone,
      borrowerId: record.borrowerId,
      status: record.status,
    },
  };
}
