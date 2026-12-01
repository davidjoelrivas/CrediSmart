import { randomBytes } from "node:crypto";
import { ConflictError, NotFoundError, UnauthorizedError, ValidationError } from "../../../shared/application/errors";
import type { Clock, IdGenerator, InstantClock, RequestContext, UnitOfWork } from "../../../shared/application/ports";
import type { Repositories } from "../../../shared/application/repositories";
import { InvalidUserError, normalizeEmail, normalizePhone, validatePassword, type User } from "../domain/user";
import type { PasswordHasher, SessionRepository, UserRepository } from "./ports";

/** Cambia la contraseña de quien está conectado. Exige la actual y cierra sus otras sesiones abiertas. */
export class ChangePassword {
  constructor(
    private readonly deps: { users: UserRepository; sessions: SessionRepository; hasher: PasswordHasher; clock: InstantClock },
  ) {}

  async execute(input: { userId: string; currentSessionId: string; currentPassword: string; newPassword: string }): Promise<void> {
    const user = await this.deps.users.findById(input.userId);
    if (!user || user.status !== "ACTIVE") {
      throw new UnauthorizedError();
    }
    if (!(await this.deps.hasher.verify(input.currentPassword, user.passwordHash))) {
      // No cuenta para el bloqueo de cuenta: quien llegó hasta aquí ya inició sesión.
      throw new ValidationError("La contraseña actual no es correcta");
    }
    if (input.newPassword === input.currentPassword) {
      throw new ValidationError("La contraseña nueva debe ser distinta de la actual");
    }
    try {
      validatePassword(input.newPassword, user.email);
    } catch (error) {
      if (error instanceof InvalidUserError) {
        throw new ValidationError(error.message);
      }
      throw error;
    }
    await this.deps.users.setPasswordHash(user.id, await this.deps.hasher.hash(input.newPassword));
    // Si alguien más tenía la sesión abierta, deja de servir; la actual sigue.
    await this.deps.sessions.revokeOthers(user.id, input.currentSessionId, this.deps.clock.now());
  }
}

export interface PasswordResetResult {
  userId: string;
  fullName: string;
  /** Contraseña provisional: se muestra UNA vez y la persona debe cambiarla al entrar. */
  temporaryPassword: string;
}

/**
 * El dueño restablece la contraseña de otra persona de su equipo (o de un cliente del portal) que la olvidó:
 * se genera una provisional, se cierran todas sus sesiones abiertas y queda constancia en la bitácora (sin la contraseña).
 * Sirve mientras el sistema no envía correos; quien se la entrega es el dueño, en persona o por un medio de su confianza.
 */
export class ResetUserPassword {
  constructor(
    private readonly deps: {
      users: UserRepository;
      sessions: SessionRepository;
      hasher: PasswordHasher;
      unitOfWork: UnitOfWork<Repositories>;
      clock: Clock;
      instants: InstantClock;
    },
  ) {}

  async execute(context: RequestContext, userId: string): Promise<PasswordResetResult> {
    if (userId === context.actorId) {
      throw new ValidationError("Para cambiar tu propia contraseña usa «Cambiar contraseña»");
    }
    const user = await this.deps.users.findById(userId);
    // Una persona de otra organización "no existe" para quien intenta restablecerla.
    if (!user || user.organizationId !== context.organizationId) {
      throw new NotFoundError("Usuario", userId);
    }
    const temporaryPassword = randomBytes(9).toString("base64url");
    await this.deps.users.setPasswordHash(user.id, await this.deps.hasher.hash(temporaryPassword));
    await this.deps.sessions.revokeAllOfUser(user.id, this.deps.instants.now());
    await this.deps.unitOfWork.run((repositories) =>
      repositories.audit.record({
        organizationId: context.organizationId,
        actorId: context.actorId,
        action: "USER_PASSWORD_RESET",
        entity: "user",
        entityId: user.id,
        on: this.deps.clock.today(),
        details: { role: user.role },
      }),
    );
    return { userId: user.id, fullName: user.fullName, temporaryPassword };
  }
}

export interface PortalAccessResult {
  user: User;
  /** Con qué escribe el cliente para entrar. */
  login: string;
  /** Contraseña provisional: se muestra UNA vez y el cliente debe cambiarla. */
  temporaryPassword: string;
}

/** Da acceso al portal a un cliente: crea su cuenta con su teléfono o correo y una contraseña provisional. */
export class CreatePortalAccess {
  constructor(
    private readonly deps: {
      users: UserRepository;
      hasher: PasswordHasher;
      ids: IdGenerator;
      unitOfWork: UnitOfWork<Repositories>;
      clock: Clock;
    },
  ) {}

  async execute(context: RequestContext, borrowerId: string, options: { email?: string } = {}): Promise<PortalAccessResult> {
    const today = this.deps.clock.today();
    const borrower = await this.deps.unitOfWork.run((repositories) =>
      repositories.borrowers.findById(context.organizationId, borrowerId),
    );
    if (!borrower) {
      throw new NotFoundError("Cliente", borrowerId);
    }
    if (borrower.status !== "ACTIVE") {
      throw new ConflictError("El cliente no está activo");
    }
    const existing = (await this.deps.users.listByOrganization(context.organizationId)).find((user) => user.borrowerId === borrower.id);
    if (existing) {
      throw new ConflictError("Este cliente ya tiene acceso al portal");
    }
    const email = options.email?.trim() ? normalizeEmail(options.email) : null;
    const phone = borrower.phone ? normalizePhone(borrower.phone) : null;
    if (!email && !phone) {
      throw new ValidationError("El cliente no tiene teléfono registrado: agrégalo o indica un correo para su acceso");
    }

    const temporaryPassword = randomBytes(9).toString("base64url");
    const user: User = {
      id: this.deps.ids.newId(),
      organizationId: context.organizationId,
      role: "CLIENT",
      fullName: borrower.fullName,
      email,
      phone: email ? null : phone,
      borrowerId: borrower.id,
      status: "ACTIVE",
    };
    await this.deps.users.create({
      ...user,
      passwordHash: await this.deps.hasher.hash(temporaryPassword),
      failedLogins: 0,
      lockedUntil: null,
    });
    await this.deps.unitOfWork.run((repositories) =>
      repositories.audit.record({
        organizationId: context.organizationId,
        actorId: context.actorId,
        action: "PORTAL_ACCESS_CREATED",
        entity: "borrower",
        entityId: borrower.id,
        on: today,
        details: { via: email ? "email" : "phone" },
      }),
    );
    return { user, login: email ?? phone!, temporaryPassword };
  }
}
