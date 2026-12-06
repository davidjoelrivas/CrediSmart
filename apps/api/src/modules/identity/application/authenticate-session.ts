import { UnauthorizedError } from "../../../shared/application/errors";
import type { InstantClock } from "../../../shared/application/ports";
import type { Role } from "../domain/user";
import { hashSessionToken } from "./session-token";
import type { OrganizationGate, SessionRepository, TwoFactorRepository, UserRepository } from "./ports";
import { TWO_FACTOR_REQUIRED_ROLES } from "./two-factor";

/** La persona que hace una solicitud, ya verificada. */
export interface AuthenticatedUser {
  userId: string;
  organizationId: string;
  role: Role;
  fullName: string;
  borrowerId: string | null;
  sessionId: string;
  /** Su rol exige verificación en dos pasos y todavía no la activó: solo puede configurarla. */
  twoFactorSetupPending: boolean;
}

/** Convierte el token de la cookie en la persona autenticada; falla si la sesión venció, se cerró o el usuario se desactivó. */
export class AuthenticateSession {
  constructor(
    private readonly deps: {
      users: UserRepository;
      sessions: SessionRepository;
      clock: InstantClock;
      organizationGate?: OrganizationGate;
      /** Si se indica, los roles obligados a tener dos pasos (el administrador de plataforma) no pueden hacer nada más hasta activarla. */
      twoFactor?: TwoFactorRepository;
    },
  ) {}

  async execute(token: string | undefined): Promise<AuthenticatedUser> {
    if (!token) {
      throw new UnauthorizedError();
    }
    const session = await this.deps.sessions.findByTokenHash(hashSessionToken(token));
    const now = this.deps.clock.now();
    if (!session || session.revokedAt || session.expiresAt <= now) {
      throw new UnauthorizedError("Tu sesión venció. Inicia sesión de nuevo.");
    }
    const user = await this.deps.users.findById(session.userId);
    if (!user || user.status !== "ACTIVE") {
      throw new UnauthorizedError();
    }
    if (this.deps.organizationGate && !(await this.deps.organizationGate.isOrganizationActive(user.organizationId))) {
      throw new UnauthorizedError("Esta cuenta está suspendida.");
    }
    return {
      userId: user.id,
      organizationId: user.organizationId,
      role: user.role,
      fullName: user.fullName,
      borrowerId: user.borrowerId,
      sessionId: session.id,
      twoFactorSetupPending: Boolean(this.deps.twoFactor) && TWO_FACTOR_REQUIRED_ROLES.includes(user.role) && !(await this.deps.twoFactor!.isEnabled(user.id)),
    };
  }
}
