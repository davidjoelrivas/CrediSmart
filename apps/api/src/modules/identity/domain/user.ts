export type Role = "OWNER" | "COLLECTOR" | "ACCOUNTANT" | "CLIENT" | "PLATFORM_ADMIN" | "APPLICANT";
export type UserStatus = "ACTIVE" | "DISABLED";

/**
 * A la clientela de un negocio se le escribe en nombre del negocio («Juan Créditos (vía CrediSmart)»): es él quien le presta o
 * le vende. Al personal, a quien pide crédito en el mercado y a la plataforma les escribe CrediSmart, que es con quien tratan
 * (así, por ejemplo, una factura de la suscripción nunca sale a nombre del negocio).
 */
export const writesAsBusiness = (role: Role): boolean => role === "CLIENT";

export const ROLES: readonly Role[] = ["OWNER", "COLLECTOR", "ACCOUNTANT", "CLIENT", "PLATFORM_ADMIN", "APPLICANT"];

/** Persona que usa el sistema, sin datos secretos. */
export interface User {
  id: string;
  organizationId: string;
  role: Role;
  fullName: string;
  email: string | null;
  phone: string | null;
  /** Solo para el rol CLIENT: el cliente al que pertenece su acceso al portal. */
  borrowerId: string | null;
  status: UserStatus;
}

/** Usuario tal como se guarda: incluye lo necesario para validar la contraseña y el bloqueo. */
export interface UserRecord extends User {
  passwordHash: string;
  failedLogins: number;
  lockedUntil: Date | null;
}

export interface Session {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
}

export class InvalidUserError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidUserError";
  }
}

/** Lo que una persona escribe para entrar: un correo o un teléfono. */
export type LoginIdentifier = { email: string } | { phone: string };

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(value: string): string {
  const email = value.trim().toLowerCase();
  // El largo se mira ANTES de la expresión regular: así un texto enorme no puede hacerla trabajar de más.
  if (email.length > 190 || !EMAIL_PATTERN.test(email)) {
    throw new InvalidUserError("El correo no es válido");
  }
  return email;
}

/** Teléfonos hondureños: 8 dígitos; se aceptan espacios, guiones y el prefijo +504. */
export function normalizePhone(value: string): string {
  let digits = value.replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("504")) {
    digits = digits.slice(3);
  }
  if (digits.length !== 8) {
    throw new InvalidUserError("El teléfono debe tener 8 dígitos");
  }
  return digits;
}

export function parseLoginIdentifier(value: string): LoginIdentifier {
  return value.includes("@") ? { email: normalizeEmail(value) } : { phone: normalizePhone(value) };
}

const MIN_PASSWORD_LENGTH = 10;
const COMMON_PASSWORDS = new Set([
  "1234567890",
  "contrasena1",
  "password123",
  "qwertyuiop",
  "0123456789",
]);

/** Reglas mínimas de contraseña: largo suficiente, no trivial y no igual al correo. */
export function validatePassword(password: string, email: string | null = null): void {
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new InvalidUserError(`La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres`);
  }
  if (password.length > 200) {
    throw new InvalidUserError("La contraseña es demasiado larga");
  }
  if (COMMON_PASSWORDS.has(password.toLowerCase()) || /^(.)\1+$/.test(password)) {
    throw new InvalidUserError("La contraseña es demasiado común: elige otra");
  }
  if (email && password.toLowerCase() === email.toLowerCase()) {
    throw new InvalidUserError("La contraseña no puede ser igual al correo");
  }
}

export type Permission =
  | "borrowers:read"
  | "borrowers:write"
  | "loans:read"
  | "loans:simulate"
  | "loans:approve"
  | "loans:disburse"
  | "loans:settle"
  | "loans:extend"
  | "payments:register"
  | "payments:reverse"
  | "late-fees:run"
  | "reports:read"
  | "users:manage"
  | "audit:read"
  | "portfolio:import"
  | "accounting:read"
  | "capital:manage"
  | "prescreening:read"
  | "prescreening:decide"
  | "portal:read"
  | "payments:report"
  | "collections:contact"
  | "data:export"
  | "accounts:manage"
  | "loans:request"
  | "requests:read"
  | "settings:manage"
  | "loans:writeoff"
  | "reconciliation:read"
  | "payments:locate"
  | "platform:manage"
  | "marketplace:request"
  | "marketplace:offer"
  | "alerts:report"
  | "branding:manage"
  | "integrations:manage"
  | "catalog:read"
  | "catalog:manage"
  | "payroll:read"
  | "payroll:apply";

const PERMISSIONS_BY_ROLE: Record<Role, ReadonlySet<Permission>> = {
  // El dueño decide quién recibe dinero, cuánto y cuándo: aprobar, desembolsar y revertir son solo suyos.
  OWNER: new Set<Permission>([
    "borrowers:read",
    "borrowers:write",
    "loans:read",
    "loans:simulate",
    "loans:approve",
    "loans:disburse",
    "loans:settle",
    "loans:extend",
    "payments:register",
    "payments:reverse",
    "late-fees:run",
    "reports:read",
    "users:manage",
    "audit:read",
    "portfolio:import",
    "accounting:read",
    "capital:manage",
    "prescreening:read",
    "prescreening:decide",
    "collections:contact",
    "data:export",
    "accounts:manage",
    "requests:read",
    "settings:manage",
    "loans:writeoff",
    "reconciliation:read",
    "payments:locate",
    "marketplace:offer",
    // Reportar un incumplimiento a la red es una decisión seria: solo el dueño.
    "alerts:report",
    "branding:manage",
    "integrations:manage",
    // Catálogo y venta a plazos (casas comerciales): vender a plazos compromete al negocio igual que aprobar un préstamo.
    "catalog:read",
    "catalog:manage",
    // Planilla (empresas que prestan a sus colaboradores): aplicarla registra pagos en lote, así que es solo del dueño.
    "payroll:read",
    "payroll:apply",
  ]),
  // El cobrador atiende clientes y cobra, pero no mueve el capital ni corrige pagos. Ve solo SU cartera (los clientes que el dueño le
  // asigna) y no el tablero del negocio: ahí están el capital, los ingresos y los clientes de los demás.
  COLLECTOR: new Set<Permission>([
    "borrowers:read",
    "borrowers:write",
    "loans:read",
    "loans:simulate",
    "payments:register",
    "prescreening:read",
    "collections:contact",
    "requests:read",
  ]),
  // El contador solo mira: ve cartera, clientes y reportes.
  // También ve y descarga la planilla para Recursos Humanos, pero no la aplica.
  ACCOUNTANT: new Set<Permission>(["borrowers:read", "loans:read", "reports:read", "audit:read", "accounting:read", "data:export", "reconciliation:read", "payroll:read"]),
  CLIENT: new Set<Permission>(["portal:read", "payments:report", "loans:request"]),
  // El administrador de plataforma revisa y verifica prestamistas. NO tiene ningún permiso sobre la cartera de un prestamista.
  PLATFORM_ADMIN: new Set<Permission>(["platform:manage"]),
  // Quien pide crédito en el mercado: publica y compara, nada más.
  APPLICANT: new Set<Permission>(["marketplace:request"]),
};

export function permissionsOf(role: Role): Permission[] {
  return [...PERMISSIONS_BY_ROLE[role]];
}

/** Los módulos que un negocio puede encender o apagar («Arma tu sistema»). El núcleo no se apaga. */
export type ModuleKey = "TEAM" | "ACCOUNTING" | "PRESCREENING" | "MARKETPLACE" | "CATALOG" | "PAYROLL" | "BRANDING" | "API";

/** Qué permisos trae cada módulo. Apagarlo los quita para todos los roles del negocio. */
const MODULE_PERMISSIONS: Record<ModuleKey, readonly Permission[]> = {
  TEAM: ["users:manage"],
  ACCOUNTING: ["accounting:read", "reconciliation:read"],
  PRESCREENING: ["prescreening:read", "prescreening:decide"],
  MARKETPLACE: ["marketplace:offer"],
  CATALOG: ["catalog:read", "catalog:manage"],
  PAYROLL: ["payroll:read", "payroll:apply"],
  BRANDING: ["branding:manage"],
  API: ["integrations:manage"],
};

/** Sin el módulo de equipo, el negocio es de una sola persona: los demás roles del personal no pueden hacer nada. */
const ROLES_THAT_NEED_TEAM: readonly Role[] = ["COLLECTOR", "ACCOUNTANT"];

/** Los permisos de verdad: los del rol, menos los de los módulos que el negocio tiene apagados. */
export function effectivePermissions(role: Role, disabledModules: readonly ModuleKey[]): Permission[] {
  if (disabledModules.includes("TEAM") && ROLES_THAT_NEED_TEAM.includes(role)) {
    return [];
  }
  const removed = new Set(disabledModules.flatMap((module) => MODULE_PERMISSIONS[module]));
  return permissionsOf(role).filter((permission) => !removed.has(permission));
}

export function can(role: Role, permission: Permission): boolean {
  return PERMISSIONS_BY_ROLE[role].has(permission);
}
