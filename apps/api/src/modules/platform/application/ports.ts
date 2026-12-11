import type { BusinessType } from "@app/contracts";
import type { LenderPlan, PlatformOrganizationView } from "@app/contracts";
import type { UserRecord } from "../../identity/domain/user";
import type { LenderApplication, LenderApplicationStatus } from "../domain/lender-application";

/** Lo necesario para crear el negocio de un prestamista que acaba de ser verificado. */
export interface NewLenderOrganization {
  id: string;
  name: string;
  slug: string;
  rtn: string | null;
  permitNumber: string | null;
  phone: string | null;
  department: string;
  municipality: string | null;
  businessType: BusinessType;
}

export interface OrganizationStatusInfo {
  id: string;
  kind: "LENDER" | "PLATFORM";
  verificationStatus: "PENDING" | "VERIFIED" | "SUSPENDED";
}

/** Una cuenta que el soporte de la plataforma puede atender: solicitantes y dueños de prestamistas. */
export interface PlatformAccount {
  id: string;
  organizationId: string;
  organizationName: string;
  role: "APPLICANT" | "OWNER";
  fullName: string;
  email: string | null;
  phone: string | null;
  status: "ACTIVE" | "DISABLED";
}

export interface PlatformRepository {
  saveApplication(application: LenderApplication): Promise<void>;
  findApplication(id: string): Promise<LenderApplication | null>;
  /** Más recientes primero. Sin estado, todas. */
  listApplications(status?: LenderApplicationStatus): Promise<LenderApplication[]>;
  /** ¿Ya hay una solicitud sin decidir con este correo? */
  hasOpenApplicationForEmail(email: string): Promise<boolean>;
  slugExists(slug: string): Promise<boolean>;
  /** El negocio de un prestamista según su dirección corta (`/l/<slug>`); solo prestamistas. */
  idBySlug(slug: string): Promise<string | null>;
  /**
   * Verifica la solicitud: crea el negocio, crea la cuenta del dueño y marca la solicitud como verificada,
   * todo junto (o nada). Lanza `DuplicateUserError` si el correo ya tiene cuenta.
   */
  verifyApplication(input: {
    applicationId: string;
    reviewerId: string;
    today: string;
    organization: NewLenderOrganization;
    owner: UserRecord;
  }): Promise<void>;
  rejectApplication(input: { applicationId: string; reviewerId: string; today: string; note: string }): Promise<void>;
  /** Los prestamistas con conteos (nunca datos de sus clientes). */
  listOrganizations(): Promise<PlatformOrganizationView[]>;
  findOrganization(id: string): Promise<OrganizationStatusInfo | null>;
  setVerificationStatus(id: string, status: OrganizationStatusInfo["verificationStatus"]): Promise<void>;
  /** Un negocio suspendido no puede iniciar sesión ni usar el sistema. */
  isOrganizationActive(id: string): Promise<boolean>;
  /** El plan de un prestamista (null = piloto, sin límites). */
  planOf(organizationId: string): Promise<LenderPlan | null>;
  setPlan(organizationId: string, plan: LenderPlan | null): Promise<void>;
  /** Busca solicitantes y dueños de prestamistas por nombre, correo, teléfono o nombre del negocio. Nunca devuelve otros administradores. */
  searchAccounts(term: string, limit: number): Promise<PlatformAccount[]>;
}
