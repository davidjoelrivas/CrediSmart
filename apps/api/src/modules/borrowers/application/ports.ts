import type { Borrower, BorrowerStatus } from "../domain/borrower";
import type { BorrowerReference } from "../domain/reference";

export interface BorrowerSearch {
  /** Texto que se busca dentro del nombre o del teléfono. */
  text?: string;
  /** Solo los de la cartera de ese cobrador; `null` = solo los que no tienen cobrador; sin indicar = todos. */
  collectorId?: string | null;
  limit: number;
  offset: number;
}

export interface ReferenceRepository {
  save(reference: BorrowerReference): Promise<void>;
  listByBorrower(organizationId: string, borrowerId: string): Promise<BorrowerReference[]>;
  remove(organizationId: string, id: string): Promise<void>;
}

/** Todo acceso recibe la organización: un cliente de otra organización nunca se devuelve. */
export interface BorrowerRepository {
  /** Crea el cliente o, si ya existe, actualiza sus datos de contacto y su estado. */
  save(borrower: Borrower): Promise<void>;
  findById(organizationId: string, id: string): Promise<Borrower | null>;
  findByNationalId(organizationId: string, nationalId: string): Promise<Borrower | null>;
  /** Estado del cliente dentro de la organización, o null si no existe en ella. No descifra nada. */
  statusOf(organizationId: string, id: string): Promise<BorrowerStatus | null>;
  /** Solo los nombres, por id. No descifra el DNI: para pantallas que solo muestran quién es el cliente. */
  namesByIds(organizationId: string, ids: readonly string[]): Promise<Map<string, string>>;
  search(organizationId: string, search: BorrowerSearch): Promise<Borrower[]>;
  /** Cuántos clientes coinciden con la búsqueda (para paginar). */
  count(organizationId: string, text?: string, collectorId?: string | null): Promise<number>;
  /** Nombre y código de empleado de varios clientes (para la planilla). */
  collaboratorsByIds(organizationId: string, ids: readonly string[]): Promise<Map<string, { fullName: string; employeeCode: string | null }>>;
  /** ¿Otro cliente del negocio ya tiene ese código de empleado? (sin importar mayúsculas) */
  employeeCodeTaken(organizationId: string, code: string, exceptId: string | null): Promise<boolean>;
  /** Pone (o quita, con null) el cobrador de varios clientes a la vez. Devuelve a cuántos cambió. */
  assignCollector(organizationId: string, borrowerIds: readonly string[], collectorId: string | null): Promise<number>;
  /** Quién cobra a cada cliente (null = sin cobrador). */
  collectorAssignments(organizationId: string): Promise<Map<string, string | null>>;
}
