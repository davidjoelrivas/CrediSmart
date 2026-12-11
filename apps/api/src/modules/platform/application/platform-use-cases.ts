import { randomBytes } from "node:crypto";
import { planName, type AccountView, type LenderApplicationRequest, type LenderApplicationView, type LenderPlan, type PasswordResetView, type PlanUsageView, type PlatformOrganizationView, type VerifiedLenderView } from "@app/contracts";
import { ConflictError, NotFoundError, ValidationError } from "../../../shared/application/errors";
import type { Clock, IdGenerator, InstantClock, RequestContext } from "../../../shared/application/ports";
import { limitsOf, type PlanGate } from "../../../shared/application/plans";
import type { Repositories } from "../../../shared/application/repositories";
import { STAFF_ROLES } from "../../identity/application/create-staff-user";
import { countOpenLoans } from "../../lending/application/plan-limits";
import type { AuditLog } from "../../audit/application/ports";
import { InvalidUserError, normalizeEmail, normalizePhone, type UserRecord } from "../../identity/domain/user";
import { DuplicateUserError, type PasswordHasher, type SessionRepository, type UserRepository } from "../../identity/application/ports";
import {
  normalizeRtn,
  OPEN_STATUSES,
  RESERVED_SLUGS,
  slugify,
  type LenderApplication,
  type LenderApplicationStatus,
} from "../domain/lender-application";
import type { PlatformRepository } from "./ports";

export function applicationView(application: LenderApplication): LenderApplicationView {
  return {
    id: application.id,
    businessName: application.businessName,
    ownerName: application.ownerName,
    email: application.email,
    phone: application.phone,
    rtn: application.rtn,
    permitNumber: application.permitNumber,
    department: application.department,
    municipality: application.municipality,
    portfolioSize: application.portfolioSize,
    businessType: application.businessType,
    notes: application.notes,
    status: application.status,
    createdOn: application.createdOn,
    reviewedOn: application.reviewedOn,
    reviewNote: application.reviewNote,
    organizationId: application.organizationId,
  };
}

const clean = (value: string | undefined): string | null => {
  const trimmed = (value ?? "").trim();
  return trimmed === "" ? null : trimmed;
};

/**
 * Un prestamista pide acceso desde la portada pública. No hay sesión: lo único que se guarda es la solicitud, a la espera
 * de que una persona de la plataforma la revise. No se crea ningún negocio ni ninguna cuenta aquí.
 */
export class SubmitLenderApplication {
  constructor(private readonly deps: { repository: PlatformRepository; clock: Clock; instants: InstantClock; ids: IdGenerator }) {}

  async execute(input: LenderApplicationRequest): Promise<{ id: string }> {
    // El campo trampa lo llenan los programas automáticos, no las personas: se responde «bien» sin guardar nada.
    if ((input.website ?? "").trim() !== "") {
      return { id: this.deps.ids.newId() };
    }
    if (!input.acceptTerms) {
      throw new ValidationError("Debes aceptar las condiciones de uso y el aviso de privacidad para solicitar acceso");
    }
    let email: string;
    let phone: string;
    try {
      email = normalizeEmail(input.email);
      phone = normalizePhone(input.phone);
    } catch (error) {
      if (error instanceof InvalidUserError) {
        throw new ValidationError(error.message);
      }
      throw error;
    }
    const rtn = normalizeRtn(input.rtn);
    if (rtn !== null && rtn.length !== 14) {
      throw new ValidationError("El RTN debe tener 14 dígitos");
    }
    if (await this.deps.repository.hasOpenApplicationForEmail(email)) {
      throw new ConflictError("Ya recibimos una solicitud con ese correo. Te escribiremos cuando la revisemos.");
    }
    const application: LenderApplication = {
      id: this.deps.ids.newId(),
      businessName: input.businessName.trim(),
      ownerName: input.ownerName.trim(),
      email,
      phone,
      rtn,
      permitNumber: clean(input.permitNumber),
      department: input.department,
      municipality: clean(input.municipality),
      portfolioSize: input.portfolioSize ?? null,
      businessType: input.businessType ?? "LENDER",
      notes: clean(input.notes),
      status: "REQUESTED",
      createdOn: this.deps.clock.today(),
      acceptedTermsAt: this.deps.instants.now(),
      reviewedBy: null,
      reviewedOn: null,
      reviewNote: null,
      organizationId: null,
    };
    await this.deps.repository.saveApplication(application);
    return { id: application.id };
  }
}

/** Lo que ve el administrador de plataforma: solicitudes y prestamistas. Nunca datos de los clientes de un prestamista. */
export class PlatformQueries {
  constructor(private readonly deps: { repository: PlatformRepository }) {}

  async applications(status?: LenderApplicationStatus): Promise<LenderApplicationView[]> {
    return (await this.deps.repository.listApplications(status)).map(applicationView);
  }

  async application(id: string): Promise<LenderApplicationView> {
    const found = await this.deps.repository.findApplication(id);
    if (!found) {
      throw new NotFoundError("Solicitud", id);
    }
    return applicationView(found);
  }

  async organizations(): Promise<PlatformOrganizationView[]> {
    return this.deps.repository.listOrganizations();
  }

  /** Busca solicitantes y dueños de prestamistas para atenderlos. Los datos que se ven son los de contacto, nunca su cartera. */
  async accounts(term: string): Promise<AccountView[]> {
    const found = await this.deps.repository.searchAccounts(term, 25);
    return found.map((account) => ({
      id: account.id,
      fullName: account.fullName,
      role: account.role,
      organizationName: account.organizationName,
      email: account.email,
      phone: account.phone,
      status: account.status,
    }));
  }
}

/** Verifica a un prestamista: crea su negocio y la cuenta de su dueño, con una contraseña provisional que se muestra una sola vez. */
export class VerifyLenderApplication {
  constructor(
    private readonly deps: {
      repository: PlatformRepository;
      hasher: PasswordHasher;
      clock: Clock;
      instants: InstantClock;
      ids: IdGenerator;
      audit: AuditLog;
    },
  ) {}

  async execute(context: RequestContext, applicationId: string): Promise<VerifiedLenderView> {
    const application = await this.deps.repository.findApplication(applicationId);
    if (!application) {
      throw new NotFoundError("Solicitud", applicationId);
    }
    if (!OPEN_STATUSES.includes(application.status)) {
      throw new ConflictError("Esta solicitud ya fue decidida");
    }
    const slug = await this.freeSlug(application.businessName);
    const today = this.deps.clock.today();
    const temporaryPassword = randomBytes(9).toString("base64url");
    const organizationId = this.deps.ids.newId();
    const owner: UserRecord = {
      id: this.deps.ids.newId(),
      organizationId,
      role: "OWNER",
      fullName: application.ownerName,
      email: application.email,
      phone: null,
      borrowerId: null,
      status: "ACTIVE",
      passwordHash: await this.deps.hasher.hash(temporaryPassword),
      failedLogins: 0,
      lockedUntil: null,
    };
    try {
      await this.deps.repository.verifyApplication({
        applicationId,
        reviewerId: context.actorId,
        today,
        organization: {
          id: organizationId,
          name: application.businessName,
          slug,
          rtn: application.rtn,
          permitNumber: application.permitNumber,
          phone: application.phone,
          department: application.department,
          municipality: application.municipality,
          businessType: application.businessType,
        },
        owner,
      });
    } catch (error) {
      if (error instanceof DuplicateUserError) {
        throw new ConflictError("Ese correo ya tiene una cuenta en CrediSmart. Pide otro correo al prestamista.");
      }
      throw error;
    }
    await this.deps.audit.record({
      organizationId: context.organizationId,
      actorId: context.actorId,
      action: "LENDER_VERIFIED",
      entity: "lender_application",
      entityId: applicationId,
      on: today,
      details: { businessName: application.businessName, slug },
    });
    return { organizationId, slug, ownerEmail: application.email, temporaryPassword };
  }

  private async freeSlug(name: string): Promise<string> {
    const base = slugify(name);
    for (let attempt = 1; attempt < 100; attempt++) {
      const candidate = attempt === 1 ? base : `${base}-${attempt}`;
      if (!RESERVED_SLUGS.has(candidate) && !(await this.deps.repository.slugExists(candidate))) {
        return candidate;
      }
    }
    throw new ConflictError("No se pudo generar una dirección única para este prestamista");
  }
}

export class RejectLenderApplication {
  constructor(private readonly deps: { repository: PlatformRepository; clock: Clock; audit: AuditLog }) {}

  async execute(context: RequestContext, applicationId: string, note: string): Promise<LenderApplicationView> {
    const reason = note.trim();
    if (reason.length < 3) {
      throw new ValidationError("Explica el motivo del rechazo");
    }
    const application = await this.deps.repository.findApplication(applicationId);
    if (!application) {
      throw new NotFoundError("Solicitud", applicationId);
    }
    if (!OPEN_STATUSES.includes(application.status)) {
      throw new ConflictError("Esta solicitud ya fue decidida");
    }
    const today = this.deps.clock.today();
    await this.deps.repository.rejectApplication({ applicationId, reviewerId: context.actorId, today, note: reason });
    await this.deps.audit.record({
      organizationId: context.organizationId,
      actorId: context.actorId,
      action: "LENDER_REJECTED",
      entity: "lender_application",
      entityId: applicationId,
      on: today,
      details: { businessName: application.businessName, note: reason },
    });
    return applicationView({ ...application, status: "REJECTED", reviewedBy: context.actorId, reviewedOn: today, reviewNote: reason });
  }
}

/**
 * Soporte: restablece la contraseña de un solicitante o del dueño de un prestamista que la olvidó. Mientras el sistema no envía
 * correos, es la forma de recuperar una cuenta: se genera una provisional que se muestra UNA vez, se cierran todas sus sesiones
 * y se desbloquea la cuenta. Queda constancia en la bitácora (sin la contraseña). Nunca aplica a otros administradores.
 */
export class ResetAccountPassword {
  constructor(
    private readonly deps: { users: UserRepository; sessions: SessionRepository; hasher: PasswordHasher; clock: Clock; instants: InstantClock; audit: AuditLog },
  ) {}

  async execute(context: RequestContext, userId: string): Promise<PasswordResetView> {
    const user = await this.deps.users.findById(userId);
    if (!user || (user.role !== "APPLICANT" && user.role !== "OWNER")) {
      throw new NotFoundError("Cuenta", userId);
    }
    if (user.status !== "ACTIVE") {
      throw new ConflictError("Esta cuenta está inactiva: no se puede restablecer su contraseña");
    }
    const temporaryPassword = randomBytes(9).toString("base64url");
    await this.deps.users.setPasswordHash(user.id, await this.deps.hasher.hash(temporaryPassword));
    await this.deps.sessions.revokeAllOfUser(user.id, this.deps.instants.now());
    await this.deps.audit.record({
      organizationId: context.organizationId,
      actorId: context.actorId,
      action: "ACCOUNT_PASSWORD_RESET",
      entity: "user",
      entityId: user.id,
      on: this.deps.clock.today(),
      details: { role: user.role },
    });
    return { userId: user.id, fullName: user.fullName, temporaryPassword };
  }
}

/** Suspender o reactivar a un prestamista. Un negocio suspendido no puede iniciar sesión; sus datos quedan intactos. */
export class SetLenderStatus {
  constructor(private readonly deps: { repository: PlatformRepository; clock: Clock; audit: AuditLog }) {}

  async execute(context: RequestContext, organizationId: string, status: "SUSPENDED" | "VERIFIED"): Promise<void> {
    const organization = await this.deps.repository.findOrganization(organizationId);
    // La plataforma misma no se puede suspender: nadie podría volver a entrar.
    if (!organization || organization.kind !== "LENDER") {
      throw new NotFoundError("Prestamista", organizationId);
    }
    if (organization.verificationStatus === status) {
      return;
    }
    await this.deps.repository.setVerificationStatus(organizationId, status);
    await this.deps.audit.record({
      organizationId: context.organizationId,
      actorId: context.actorId,
      action: status === "SUSPENDED" ? "LENDER_SUSPENDED" : "LENDER_REACTIVATED",
      entity: "organization",
      entityId: organizationId,
      on: this.deps.clock.today(),
      details: {},
    });
  }
}

/** El administrador de plataforma asigna el plan de un prestamista (null = piloto, sin límites). No cobra: el cobro es manual. */
export class SetLenderPlan {
  constructor(private readonly deps: { repository: PlatformRepository; clock: Clock; audit: AuditLog }) {}

  async execute(context: RequestContext, organizationId: string, plan: LenderPlan | null): Promise<void> {
    const organization = await this.deps.repository.findOrganization(organizationId);
    if (!organization || organization.kind !== "LENDER") {
      throw new NotFoundError("Prestamista", organizationId);
    }
    const previous = await this.deps.repository.planOf(organizationId);
    if (previous === plan) {
      return;
    }
    await this.deps.repository.setPlan(organizationId, plan);
    await this.deps.audit.record({
      organizationId: context.organizationId,
      actorId: context.actorId,
      action: "LENDER_PLAN_CHANGED",
      entity: "organization",
      entityId: organizationId,
      on: this.deps.clock.today(),
      details: { from: previous ?? "PILOTO", to: plan ?? "PILOTO" },
    });
  }
}

/** Lo que el prestamista ve de su plan: los límites y cuánto usa hoy. */
export class PlanUsage {
  constructor(private readonly deps: { plans: PlanGate; repositories: Repositories; users: UserRepository }) {}

  async execute(context: RequestContext): Promise<PlanUsageView> {
    const plan = await this.deps.plans.planOf(context.organizationId);
    const limits = limitsOf(plan);
    const staff = (await this.deps.users.listByOrganization(context.organizationId)).filter(
      (user) => (STAFF_ROLES as readonly string[]).includes(user.role) && user.status === "ACTIVE",
    );
    return {
      plan,
      planName: planName(plan),
      maxOpenLoans: limits.maxOpenLoans,
      maxStaffUsers: limits.maxStaffUsers,
      openLoans: await countOpenLoans(this.deps.repositories, context.organizationId),
      staffUsers: staff.length,
    };
  }
}
