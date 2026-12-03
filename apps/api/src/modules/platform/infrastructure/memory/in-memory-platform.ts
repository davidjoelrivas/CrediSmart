import type { PlatformOrganizationView } from "@app/contracts";
import { PLATFORM_ORGANIZATION_ID } from "../../../../shared/application/platform";
import { DuplicateUserError } from "../../../identity/application/ports";
import type { UserRecord } from "../../../identity/domain/user";
import type { LenderApplication, LenderApplicationStatus } from "../../domain/lender-application";
import type { OrganizationStatusInfo, PlatformRepository } from "../../application/ports";

interface MemoryOrganization extends OrganizationStatusInfo {
  name: string;
  slug: string | null;
  department: string | null;
  municipality: string | null;
  createdOn: string;
}

/** Plataforma en memoria, para probar la API sin base de datos. Los usuarios se guardan en el mismo repositorio de cuentas de las pruebas. */
export class InMemoryPlatformRepository implements PlatformRepository {
  readonly applications = new Map<string, LenderApplication>();
  readonly organizations = new Map<string, MemoryOrganization>();

  constructor(private readonly users: { records: Map<string, UserRecord>; create(record: UserRecord): Promise<void> }) {}

  async saveApplication(application: LenderApplication): Promise<void> {
    this.applications.set(application.id, application);
  }

  async findApplication(id: string): Promise<LenderApplication | null> {
    return this.applications.get(id) ?? null;
  }

  async listApplications(status?: LenderApplicationStatus): Promise<LenderApplication[]> {
    return [...this.applications.values()].filter((application) => !status || application.status === status).reverse();
  }

  async hasOpenApplicationForEmail(email: string): Promise<boolean> {
    return [...this.applications.values()].some(
      (application) => application.email === email && (application.status === "REQUESTED" || application.status === "IN_REVIEW"),
    );
  }

  async slugExists(slug: string): Promise<boolean> {
    return [...this.organizations.values()].some((organization) => organization.slug === slug);
  }

  async idBySlug(slug: string): Promise<string | null> {
    // El negocio «plataforma» (donde viven los solicitantes) existe siempre.
    if (slug === "plataforma") {
      return PLATFORM_ORGANIZATION_ID;
    }
    return [...this.organizations.values()].find((organization) => organization.slug === slug && organization.kind === "LENDER")?.id ?? null;
  }

  async verifyApplication(input: Parameters<PlatformRepository["verifyApplication"]>[0]): Promise<void> {
    const emailTaken = [...this.users.records.values()].some((user) => user.email === input.owner.email);
    if (emailTaken) {
      throw new DuplicateUserError("Ya existe una cuenta con ese correo");
    }
    await this.users.create(input.owner);
    this.organizations.set(input.organization.id, {
      id: input.organization.id,
      kind: "LENDER",
      verificationStatus: "VERIFIED",
      name: input.organization.name,
      slug: input.organization.slug,
      department: input.organization.department,
      municipality: input.organization.municipality,
      createdOn: input.today,
    });
    const application = this.applications.get(input.applicationId)!;
    this.applications.set(input.applicationId, {
      ...application,
      status: "VERIFIED",
      reviewedBy: input.reviewerId,
      reviewedOn: input.today,
      organizationId: input.organization.id,
    });
  }

  async rejectApplication(input: { applicationId: string; reviewerId: string; today: string; note: string }): Promise<void> {
    const application = this.applications.get(input.applicationId)!;
    this.applications.set(input.applicationId, {
      ...application,
      status: "REJECTED",
      reviewedBy: input.reviewerId,
      reviewedOn: input.today,
      reviewNote: input.note,
    });
  }

  async listOrganizations(): Promise<PlatformOrganizationView[]> {
    return [...this.organizations.values()]
      .filter((organization) => organization.kind === "LENDER")
      .map((organization) => ({
        id: organization.id,
        name: organization.name,
        slug: organization.slug,
        verificationStatus: organization.verificationStatus,
        department: organization.department,
        municipality: organization.municipality,
        createdOn: organization.createdOn,
        staffUsers: [...this.users.records.values()].filter((user) => user.organizationId === organization.id).length,
        borrowers: 0,
        activeLoans: 0,
      }));
  }

  async findOrganization(id: string): Promise<OrganizationStatusInfo | null> {
    return this.organizations.get(id) ?? null;
  }

  async setVerificationStatus(id: string, status: OrganizationStatusInfo["verificationStatus"]): Promise<void> {
    const organization = this.organizations.get(id);
    if (organization) {
      this.organizations.set(id, { ...organization, verificationStatus: status });
    }
  }

  async isOrganizationActive(id: string): Promise<boolean> {
    const organization = this.organizations.get(id);
    return organization === undefined || organization.verificationStatus !== "SUSPENDED";
  }
}
