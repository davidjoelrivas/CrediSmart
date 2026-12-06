import type { Guarantor } from "../domain/guarantor";
import type { LoanRequest, LoanRequestStatus } from "../domain/loan-request";
import type { Loan, LoanStatus } from "../domain/loan";

/** Todo acceso a préstamos recibe la organización: un préstamo de otra organización nunca se devuelve. */
export interface LoanRepository {
  save(loan: Loan): Promise<void>;
  findById(organizationId: string, id: string): Promise<Loan | null>;
  listByOrganization(organizationId: string): Promise<Loan[]>;
  /** Una página de préstamos (los más nuevos primero) y cuántos hay en total con ese filtro. */
  /** `collectorId`: solo los préstamos de los clientes de la cartera de ese cobrador. */
  listPage(organizationId: string, filter: { status?: LoanStatus; borrowerId?: string; collectorId?: string }, limit: number, offset: number): Promise<{ loans: Loan[]; total: number }>;
}

export interface GuarantorRepository {
  /** Crea el fiador del préstamo o reemplaza al que tenía. */
  save(guarantor: Guarantor): Promise<void>;
  findByLoan(organizationId: string, loanId: string): Promise<Guarantor | null>;
  remove(organizationId: string, loanId: string): Promise<void>;
}

export interface LoanRequestRepository {
  save(request: LoanRequest): Promise<void>;
  findById(organizationId: string, id: string): Promise<LoanRequest | null>;
  /** Del más reciente al más antiguo. */
  list(organizationId: string, filter: { status?: LoanRequestStatus; requestedBy?: string }): Promise<LoanRequest[]>;
  /**
   * Cierra un pedido que todavía esté pendiente. Devuelve falso si ya no lo estaba (alguien decidió antes):
   * así dos decisiones a la vez no se pisan.
   */
  closeIfPending(
    organizationId: string,
    id: string,
    result: { status: Exclude<LoanRequestStatus, "PENDING">; decidedBy: string | null; decidedOn: string | null; note: string | null },
  ): Promise<boolean>;
}

/** Correlativo de préstamos por organización (PR-0001, PR-0002…). */
export interface LoanCodeSequence {
  next(organizationId: string): Promise<string>;
}

/** Tope legal de la tasa efectiva anual configurado por la organización; null si no tiene. */
export interface LegalCapProvider {
  aprCapBp(organizationId: string): Promise<number | null>;
}
