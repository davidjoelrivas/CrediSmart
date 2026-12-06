import { createHash } from "node:crypto";
import type { TwoFactorSetupView, TwoFactorStatusView } from "@app/contracts";
import type { AuditLog } from "../../audit/application/ports";
import { ConflictError, ForbiddenError, NotFoundError, UnauthorizedError, ValidationError } from "../../../shared/application/errors";
import type { Clock, IdGenerator, InstantClock, RequestContext } from "../../../shared/application/ports";
import type { Role } from "../domain/user";
import { AccountLockedError, challengeHashOf, DEFAULT_LOCKOUT, issueSession, type LoginResult } from "./login";
import type { LockoutPolicy, OrganizationGate, PasswordHasher, SessionRepository, TwoFactorRepository, UserRepository } from "./ports";
import { BACKUP_CODE_COUNT, newBackupCode, newTotpSecret, normalizeBackupCode, otpauthUri, verifyTotp } from "./totp";

/** Cuántos códigos equivocados admite un reto antes de pedir la contraseña de nuevo. */
export const MAX_CHALLENGE_ATTEMPTS = 5;

/** Quién está obligado a tener dos pasos: quien administra la plataforma (puede verificar y suspender prestamistas). */
export const TWO_FACTOR_REQUIRED_ROLES: readonly Role[] = ["PLATFORM_ADMIN"];

const WRONG_CODE = "El código no es correcto. Revisa que el de tu app sea el que está en pantalla ahora.";
const CHALLENGE_EXPIRED = "El inicio de sesión venció. Escribe tu contraseña de nuevo.";

/** El código de respaldo se resume junto con la cuenta; solo se guarda el resumen. */
const backupHashOf = (userId: string, normalized: string): string => createHash("sha256").update(`${userId}:backup:${normalized}`).digest("hex");

/** Comprueba el código que escribe la persona: el de su app autenticadora o, si lo permite, uno de respaldo. */
export class TwoFactorVerifier {
  constructor(private readonly twoFactor: TwoFactorRepository) {}

  /** «totp» o «backup» según con qué coincidió; null si no coincide. Un código de la app no sirve dos veces. */
  async verify(userId: string, code: string, now: Date, options: { allowBackup?: boolean } = {}): Promise<"totp" | "backup" | null> {
    const record = await this.twoFactor.find(userId);
    if (!record?.confirmed) {
      return null;
    }
    const step = verifyTotp(record.secret, code.replace(/\s/g, ""), now, record.lastStep);
    if (step !== null) {
      return (await this.twoFactor.acceptStep(userId, step)) ? "totp" : null;
    }
    const backup = options.allowBackup === false ? null : normalizeBackupCode(code);
    if (backup && (await this.twoFactor.useBackupCode(userId, backupHashOf(userId, backup), now))) {
      return "backup";
    }
    return null;
  }

  newBackupCodes(userId: string, ids: IdGenerator): { codes: string[]; hashes: Array<{ id: string; codeHash: string }> } {
    const codes = Array.from({ length: BACKUP_CODE_COUNT }, () => newBackupCode());
    return { codes, hashes: codes.map((code) => ({ id: ids.newId(), codeHash: backupHashOf(userId, normalizeBackupCode(code)!) })) };
  }
}

interface TwoFactorDeps {
  users: UserRepository;
  sessions: SessionRepository;
  twoFactor: TwoFactorRepository;
  ids: IdGenerator;
  instants: InstantClock;
  clock: Clock;
  audit: AuditLog;
}

/**
 * Segundo paso del inicio de sesión: con el reto que dio la contraseña y el código de la app (o uno de respaldo) nace la sesión.
 * Los códigos equivocados cuentan para el bloqueo de la cuenta igual que las contraseñas equivocadas, y un reto admite pocos intentos.
 */
export class CompleteTwoFactorLogin {
  private readonly verifier: TwoFactorVerifier;

  constructor(private readonly deps: TwoFactorDeps & { organizationGate?: OrganizationGate; lockout?: LockoutPolicy; sessionHours?: number }) {
    this.verifier = new TwoFactorVerifier(deps.twoFactor);
  }

  async execute(input: { challenge: string; code: string; userAgent?: string | null; ip?: string | null }): Promise<LoginResult> {
    const now = this.deps.instants.now();
    const challenge = await this.deps.twoFactor.findChallenge(challengeHashOf(input.challenge), now);
    const user = challenge ? await this.deps.users.findById(challenge.userId) : null;
    if (!challenge || !user || user.status !== "ACTIVE") {
      throw new UnauthorizedError(CHALLENGE_EXPIRED);
    }
    if (user.lockedUntil && user.lockedUntil > now) {
      throw new AccountLockedError(user.lockedUntil);
    }
    if (this.deps.organizationGate && !(await this.deps.organizationGate.isOrganizationActive(user.organizationId))) {
      throw new ForbiddenError("Esta cuenta está suspendida. Escribe a CrediSmart para resolverlo.");
    }

    const used = await this.verifier.verify(user.id, input.code, now);
    if (!used) {
      const attempts = await this.deps.twoFactor.registerChallengeFailure(challenge.id);
      const lockedUntil = await this.deps.users.registerFailedLogin(user.id, this.deps.lockout ?? DEFAULT_LOCKOUT, now);
      if (attempts >= MAX_CHALLENGE_ATTEMPTS) {
        await this.deps.twoFactor.consumeChallenge(challenge.id, now);
      }
      if (lockedUntil) {
        throw new AccountLockedError(lockedUntil);
      }
      throw new UnauthorizedError(attempts >= MAX_CHALLENGE_ATTEMPTS ? CHALLENGE_EXPIRED : WRONG_CODE);
    }
    // El reto sirve una sola vez: si dos solicitudes lo usan a la vez, solo una gana.
    if (!(await this.deps.twoFactor.consumeChallenge(challenge.id, now))) {
      throw new UnauthorizedError(CHALLENGE_EXPIRED);
    }
    await this.deps.users.registerSuccessfulLogin(user.id, now);
    if (used === "backup") {
      await this.deps.audit.record({
        organizationId: user.organizationId,
        actorId: user.id,
        action: "TWO_FACTOR_BACKUP_CODE_USED",
        entity: "user",
        entityId: user.id,
        on: this.deps.clock.today(),
        details: { codesLeft: await this.deps.twoFactor.backupCodesLeft(user.id) },
      });
    }
    return issueSession(this.deps, user, now, input);
  }
}

/** La verificación en dos pasos de quien está conectado: activarla, ver su estado, desactivarla y renovar los códigos de respaldo. */
export class TwoFactorAccount {
  private readonly verifier: TwoFactorVerifier;

  constructor(
    private readonly deps: TwoFactorDeps & {
      hasher: PasswordHasher;
      /** Si es falso, ningún rol está obligado (pruebas rápidas y desarrollo). */
      enforced: boolean;
    },
  ) {
    this.verifier = new TwoFactorVerifier(deps.twoFactor);
  }

  async status(userId: string): Promise<TwoFactorStatusView> {
    const user = await this.requireUser(userId);
    const enabled = await this.deps.twoFactor.isEnabled(userId);
    return {
      enabled,
      required: this.isRequired(user.role),
      backupCodesLeft: enabled ? await this.deps.twoFactor.backupCodesLeft(userId) : 0,
    };
  }

  /** Empieza la configuración: un secreto nuevo para escanear con la app. Todavía no se exige hasta confirmarlo con un código. */
  async begin(userId: string): Promise<TwoFactorSetupView> {
    const user = await this.requireUser(userId);
    if (await this.deps.twoFactor.isEnabled(userId)) {
      throw new ConflictError("Ya tienes la verificación en dos pasos activa.");
    }
    const secret = newTotpSecret();
    await this.deps.twoFactor.saveUnconfirmed(userId, secret, this.deps.instants.now());
    return { secret, otpauthUri: otpauthUri(secret, user.email ?? user.phone ?? user.fullName) };
  }

  /** La persona escribe el primer código de su app: queda activa y recibe sus códigos de respaldo (se muestran UNA sola vez). */
  async confirm(userId: string, code: string, currentSessionId: string): Promise<{ backupCodes: string[] }> {
    const user = await this.requireUser(userId);
    const now = this.deps.instants.now();
    const record = await this.deps.twoFactor.find(userId);
    if (!record) {
      throw new ValidationError("Primero pide el código QR para configurar la app.");
    }
    if (record.confirmed) {
      throw new ConflictError("Ya tienes la verificación en dos pasos activa.");
    }
    const step = verifyTotp(record.secret, code.replace(/\s/g, ""), now);
    if (step === null) {
      throw new ValidationError(WRONG_CODE);
    }
    const { codes, hashes } = this.verifier.newBackupCodes(userId, this.deps.ids);
    await this.deps.twoFactor.activate(userId, hashes, now);
    // El código usado para activar ya no sirve para entrar.
    await this.deps.twoFactor.acceptStep(userId, step);
    // Cualquier otra sesión abierta antes de activarla se cierra: la protección empieza ahora para todas.
    await this.deps.sessions.revokeOthers(userId, currentSessionId, now);
    await this.audit(user, "TWO_FACTOR_ENABLED");
    return { backupCodes: codes };
  }

  /** Desactivarla pide la contraseña y un código: no basta con tener la sesión abierta. */
  async disable(userId: string, password: string, code: string): Promise<void> {
    const user = await this.requireUser(userId);
    if (this.isRequired(user.role)) {
      throw new ConflictError("La verificación en dos pasos es obligatoria para tu cuenta: no se puede desactivar.");
    }
    if (!(await this.deps.twoFactor.isEnabled(userId))) {
      throw new ConflictError("No tienes la verificación en dos pasos activa.");
    }
    await this.requireProof(user.passwordHash, password, userId, code);
    await this.deps.twoFactor.remove(userId);
    await this.audit(user, "TWO_FACTOR_DISABLED");
  }

  /** Cambia los códigos de respaldo por otros nuevos (los anteriores dejan de servir). Pide un código de la app. */
  async regenerateBackupCodes(userId: string, code: string): Promise<{ backupCodes: string[] }> {
    const user = await this.requireUser(userId);
    if (!(await this.deps.twoFactor.isEnabled(userId))) {
      throw new ConflictError("No tienes la verificación en dos pasos activa.");
    }
    if ((await this.verifier.verify(userId, code, this.deps.instants.now(), { allowBackup: false })) === null) {
      throw new ValidationError(WRONG_CODE);
    }
    const { codes, hashes } = this.verifier.newBackupCodes(userId, this.deps.ids);
    await this.deps.twoFactor.replaceBackupCodes(userId, hashes, this.deps.instants.now());
    await this.audit(user, "TWO_FACTOR_BACKUP_CODES_RENEWED");
    return { backupCodes: codes };
  }

  private isRequired(role: Role): boolean {
    return this.deps.enforced && TWO_FACTOR_REQUIRED_ROLES.includes(role);
  }

  private async requireProof(passwordHash: string, password: string, userId: string, code: string): Promise<void> {
    if (!(await this.deps.hasher.verify(password, passwordHash))) {
      throw new ValidationError("La contraseña no es correcta");
    }
    if ((await this.verifier.verify(userId, code, this.deps.instants.now())) === null) {
      throw new ValidationError(WRONG_CODE);
    }
  }

  private async requireUser(userId: string) {
    const user = await this.deps.users.findById(userId);
    if (!user || user.status !== "ACTIVE") {
      throw new UnauthorizedError();
    }
    return user;
  }

  private audit(user: { id: string; organizationId: string; role: Role }, action: string): Promise<void> {
    return this.deps.audit.record({
      organizationId: user.organizationId,
      actorId: user.id,
      action,
      entity: "user",
      entityId: user.id,
      on: this.deps.clock.today(),
      details: { role: user.role },
    });
  }
}

/**
 * Quitar la verificación en dos pasos de alguien que perdió su teléfono (y sus códigos de respaldo). La plataforma puede hacerlo
 * con cualquier cuenta; el dueño, con las de su propio equipo. Se cierran todas las sesiones de la persona, queda en la bitácora
 * y, si su rol la exige, tendrá que configurarla de nuevo en su siguiente inicio de sesión.
 */
export class ResetTwoFactor {
  constructor(private readonly deps: Pick<TwoFactorDeps, "users" | "sessions" | "twoFactor" | "instants" | "clock" | "audit">) {}

  async execute(context: RequestContext, userId: string, by: "PLATFORM" | "OWNER"): Promise<{ fullName: string }> {
    if (userId === context.actorId) {
      throw new ValidationError("Para quitar tu propia verificación en dos pasos usa «Mi seguridad» (necesitas tu contraseña y un código).");
    }
    const user = await this.deps.users.findById(userId);
    // Una persona de otro negocio «no existe» para el dueño que intenta quitársela.
    if (!user || (by === "OWNER" && user.organizationId !== context.organizationId)) {
      throw new NotFoundError("Usuario", userId);
    }
    if (!(await this.deps.twoFactor.remove(userId))) {
      throw new ConflictError("Esta cuenta no tiene la verificación en dos pasos activa.");
    }
    await this.deps.sessions.revokeAllOfUser(userId, this.deps.instants.now());
    await this.deps.audit.record({
      organizationId: context.organizationId,
      actorId: context.actorId,
      action: "TWO_FACTOR_RESET",
      entity: "user",
      entityId: user.id,
      on: this.deps.clock.today(),
      details: { role: user.role, by },
    });
    return { fullName: user.fullName };
  }
}
