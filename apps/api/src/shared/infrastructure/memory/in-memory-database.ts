import { Money, type JournalEntry } from "@app/domain";
import type { BorrowerRepository, BorrowerSearch } from "../../../modules/borrowers/application/ports";
import type { Borrower } from "../../../modules/borrowers/domain/borrower";
import type { ReferenceRepository } from "../../../modules/borrowers/application/ports";
import type { AttachmentRepository } from "../../../modules/documents/application/ports";
import type { Attachment, OwnerType, StoredAttachment } from "../../../modules/documents/domain/attachment";
import type { InterviewChecklistRepository } from "../../../modules/prescreening/application/ports";
import type { GuarantorRepository, LoanRequestRepository } from "../../../modules/lending/application/ports";
import type { LoanRequest, LoanRequestStatus } from "../../../modules/lending/domain/loan-request";
import type { OrganizationRepository, OrganizationSummary, PaymentAccountRepository } from "../../../modules/organizations/application/ports";
import type { PaymentAccount } from "../../../modules/organizations/domain/payment-account";
import type { OrganizationSettings } from "../../../modules/organizations/domain/settings";
import type { PrescreeningRepository, PublicOrganization, Submission } from "../../../modules/prescreening/application/ports";
import type { PrescreeningForm } from "@app/domain";
import type { LedgerRepository } from "../../../modules/accounting/application/ports";
import type { AuditLog, AuditRecord } from "../../../modules/audit/application/ports";
import type {
  ContactRepository,
  PaymentReportRepository,
  PaymentRepository,
  ReceiptRepository,
  ReceiptSequence,
  VerificationCodeGenerator,
} from "../../../modules/collections/application/ports";
import type { CollectionContact } from "../../../modules/collections/domain/contact";
import type { PaymentReport } from "../../../modules/collections/domain/payment-report";
import type { Payment } from "../../../modules/collections/domain/payment";
import type { Receipt } from "../../../modules/collections/domain/receipt";
import type {
  LegalCapProvider,
  LoanCodeSequence,
  LoanRepository,
} from "../../../modules/lending/application/ports";
import type { Loan } from "../../../modules/lending/domain/loan";
import type { Guarantor } from "../../../modules/lending/domain/guarantor";
import type { BorrowerReference } from "../../../modules/borrowers/domain/reference";
import type { InstallmentSaleRepository, ProductRepository, StockMovementRepository } from "../../../modules/catalog/application/ports";
import type { InstallmentSale, Product, SoldSummary, StockMovement } from "../../../modules/catalog/domain/catalog";
import type { PayrollRepository } from "../../../modules/payroll/application/ports";
import type { AppliedDeduction, PayrollDeductionRecord, PayrollRunSummary } from "../../../modules/payroll/domain/payroll";
import type { Clock, IdGenerator, UnitOfWork } from "../../application/ports";
import type { Repositories } from "../../application/repositories";

interface State {
  settings: Map<string, OrganizationSettings>;
  loanRequests: LoanRequest[];
  attachments: StoredAttachment[];
  checklists: Map<string, { checked: string[]; updatedOn: string }>;
  references: BorrowerReference[];
  guarantors: Guarantor[];
  paymentAccounts: PaymentAccount[];
  paymentReports: PaymentReport[];
  contacts: CollectionContact[];
  prescreeningForms: Map<string, PrescreeningForm>;
  submissions: Submission[];
  borrowers: Map<string, Borrower>;
  loans: Map<string, Loan>;
  ledger: { organizationId: string; entry: JournalEntry }[];
  audit: AuditRecord[];
  loanCounters: Map<string, number>;
  payments: Payment[];
  receipts: Receipt[];
  receiptCounters: Map<string, number>;
  products: Product[];
  installmentSales: InstallmentSale[];
  stockMovements: StockMovement[];
  payrollDeductions: Array<PayrollDeductionRecord & { createdAt: string }>;
}

function emptyState(): State {
  return {
    settings: new Map(),
    loanRequests: [],
    attachments: [],
    checklists: new Map(),
    references: [],
    guarantors: [],
    paymentAccounts: [],
    paymentReports: [],
    contacts: [],
    prescreeningForms: new Map(),
    submissions: [],
    borrowers: new Map(),
    loans: new Map(),
    ledger: [],
    audit: [],
    loanCounters: new Map(),
    payments: [],
    receipts: [],
    receiptCounters: new Map(),
    products: [],
    installmentSales: [],
    stockMovements: [],
    payrollDeductions: [],
  };
}

function copyOf(state: State): State {
  return {
    settings: new Map(state.settings),
    loanRequests: state.loanRequests.map((item) => ({ ...item })),
    attachments: [...state.attachments],
    checklists: new Map(state.checklists),
    references: [...state.references],
    guarantors: [...state.guarantors],
    paymentAccounts: state.paymentAccounts.map((account) => ({ ...account })),
    paymentReports: [...state.paymentReports],
    contacts: [...state.contacts],
    prescreeningForms: new Map(state.prescreeningForms),
    submissions: [...state.submissions],
    borrowers: new Map(state.borrowers),
    loans: new Map(state.loans),
    ledger: [...state.ledger],
    audit: [...state.audit],
    loanCounters: new Map(state.loanCounters),
    payments: [...state.payments],
    receipts: [...state.receipts],
    receiptCounters: new Map(state.receiptCounters),
    products: [...state.products],
    installmentSales: [...state.installmentSales],
    stockMovements: [...state.stockMovements],
    payrollDeductions: [...state.payrollDeductions],
  };
}

/**
 * Base de datos en memoria para pruebas y desarrollo. Guarda solo valores
 * inmutables, así que una copia superficial alcanza para deshacer una transacción.
 */
export class InMemoryDatabase {
  state: State = emptyState();
  /** Enlaces públicos de las organizaciones (texto a id); no forman parte de las transacciones. */
  readonly slugs = new Map<string, string>();

  /** Los clientes de la cartera de un cobrador. */
  async borrowerIdsOf(organizationId: string, collectorId: string): Promise<Set<string>> {
    return new Set([...this.state.borrowers.values()].filter((borrower) => borrower.organizationId === organizationId && borrower.collectorId === collectorId).map((borrower) => borrower.id));
  }

  repositories(): Repositories {
    return {
      organizations: new InMemoryOrganizationRepository(this),
      attachments: new InMemoryAttachmentRepository(this),
      paymentAccounts: new InMemoryPaymentAccountRepository(this),
      prescreening: new InMemoryPrescreeningRepository(this),
      interviewChecklists: new InMemoryInterviewChecklistRepository(this),
      borrowers: new InMemoryBorrowerRepository(this),
      loans: new InMemoryLoanRepository(this),
      references: new InMemoryReferenceRepository(this),
      guarantors: new InMemoryGuarantorRepository(this),
      loanRequests: new InMemoryLoanRequestRepository(this),
      loanCodes: new InMemoryLoanCodeSequence(this),
      payments: new InMemoryPaymentRepository(this),
      paymentReports: new InMemoryPaymentReportRepository(this),
      contacts: new InMemoryContactRepository(this),
      receipts: new InMemoryReceiptRepository(this),
      receiptSequence: new InMemoryReceiptSequence(this),
      ledger: new InMemoryLedgerRepository(this),
      audit: new InMemoryAuditLog(this),
      products: new InMemoryProductRepository(this),
      installmentSales: new InMemoryInstallmentSaleRepository(this),
      stockMovements: new InMemoryStockMovementRepository(this),
      payroll: new InMemoryPayrollRepository(this),
    };
  }
}

export class InMemoryUnitOfWork implements UnitOfWork<Repositories> {
  constructor(private readonly database: InMemoryDatabase) {}

  async run<T>(work: (repositories: Repositories) => Promise<T>): Promise<T> {
    const snapshot = copyOf(this.database.state);
    try {
      return await work(this.database.repositories());
    } catch (error) {
      this.database.state = snapshot;
      throw error;
    }
  }
}

class InMemoryOrganizationRepository implements OrganizationRepository {
  constructor(private readonly database: InMemoryDatabase) {}

  private settingsOf(id: string): OrganizationSettings {
    return this.database.state.settings.get(id) ?? { name: "Crédito de prueba", rtn: null, permitNumber: null, address: null, phone: null, aprCapBp: null, loanDefaults: null, riskLimits: null };
  }

  async findById(id: string): Promise<OrganizationSummary | null> {
    const settings = this.settingsOf(id);
    return { id, name: settings.name, rtn: settings.rtn, permitNumber: settings.permitNumber, address: settings.address, phone: settings.phone };
  }

  async listIds(): Promise<string[]> {
    return [];
  }

  async getSettings(id: string): Promise<OrganizationSettings | null> {
    return { ...this.settingsOf(id) };
  }

  async saveSettings(id: string, settings: OrganizationSettings): Promise<void> {
    this.database.state.settings.set(id, { ...settings });
  }
}

class InMemoryAttachmentRepository implements AttachmentRepository {
  constructor(private readonly database: InMemoryDatabase) {}

  private meta(item: StoredAttachment): Attachment {
    const { content: _content, ...meta } = item;
    return meta;
  }

  async save(attachment: StoredAttachment): Promise<void> {
    this.database.state.attachments.push(attachment);
  }

  async findById(organizationId: string, id: string): Promise<Attachment | null> {
    const found = this.database.state.attachments.find((item) => item.organizationId === organizationId && item.id === id);
    return found ? this.meta(found) : null;
  }

  async findWithContent(organizationId: string, id: string): Promise<StoredAttachment | null> {
    return this.database.state.attachments.find((item) => item.organizationId === organizationId && item.id === id) ?? null;
  }

  async listByOwner(organizationId: string, ownerType: OwnerType, ownerId: string): Promise<Attachment[]> {
    return this.database.state.attachments
      .filter((item) => item.organizationId === organizationId && item.ownerType === ownerType && item.ownerId === ownerId)
      .map((item) => this.meta(item));
  }

  async listByOwners(organizationId: string, ownerType: OwnerType, ownerIds: readonly string[]): Promise<Attachment[]> {
    return this.database.state.attachments
      .filter((item) => item.organizationId === organizationId && item.ownerType === ownerType && ownerIds.includes(item.ownerId))
      .map((item) => this.meta(item));
  }

  async remove(organizationId: string, id: string): Promise<void> {
    this.database.state.attachments = this.database.state.attachments.filter((item) => !(item.organizationId === organizationId && item.id === id));
  }
}

class InMemoryInterviewChecklistRepository implements InterviewChecklistRepository {
  constructor(private readonly database: InMemoryDatabase) {}

  async find(organizationId: string, submissionId: string): Promise<{ checked: string[]; updatedOn: string } | null> {
    return this.database.state.checklists.get(`${organizationId}:${submissionId}`) ?? null;
  }

  async save(organizationId: string, submissionId: string, checked: string[]): Promise<void> {
    this.database.state.checklists.set(`${organizationId}:${submissionId}`, { checked: [...checked], updatedOn: "2026-12-01" });
  }
}

class InMemoryReferenceRepository implements ReferenceRepository {
  constructor(private readonly database: InMemoryDatabase) {}

  async save(reference: BorrowerReference): Promise<void> {
    this.database.state.references.push(reference);
  }

  async listByBorrower(organizationId: string, borrowerId: string): Promise<BorrowerReference[]> {
    return this.database.state.references.filter((item) => item.organizationId === organizationId && item.borrowerId === borrowerId);
  }

  async remove(organizationId: string, id: string): Promise<void> {
    this.database.state.references = this.database.state.references.filter((item) => !(item.organizationId === organizationId && item.id === id));
  }
}

class InMemoryLoanRequestRepository implements LoanRequestRepository {
  constructor(private readonly database: InMemoryDatabase) {}

  async save(request: LoanRequest): Promise<void> {
    this.database.state.loanRequests.push({ ...request });
  }

  async findById(organizationId: string, id: string): Promise<LoanRequest | null> {
    const found = this.database.state.loanRequests.find((item) => item.organizationId === organizationId && item.id === id);
    return found ? { ...found } : null;
  }

  async list(organizationId: string, filter: { status?: LoanRequestStatus; requestedBy?: string }): Promise<LoanRequest[]> {
    return this.database.state.loanRequests
      .filter((item) => item.organizationId === organizationId && (!filter.status || item.status === filter.status) && (!filter.requestedBy || item.requestedBy === filter.requestedBy))
      .map((item) => ({ ...item }))
      .reverse();
  }

  async closeIfPending(
    organizationId: string,
    id: string,
    result: { status: Exclude<LoanRequestStatus, "PENDING">; decidedBy: string | null; decidedOn: string | null; note: string | null },
  ): Promise<boolean> {
    const found = this.database.state.loanRequests.find((item) => item.organizationId === organizationId && item.id === id);
    if (!found || found.status !== "PENDING") {
      return false;
    }
    found.status = result.status;
    found.decidedBy = result.decidedBy;
    found.decidedOn = result.decidedOn;
    found.decisionNote = result.note;
    return true;
  }
}

class InMemoryGuarantorRepository implements GuarantorRepository {
  constructor(private readonly database: InMemoryDatabase) {}

  async save(guarantor: Guarantor): Promise<void> {
    this.database.state.guarantors = this.database.state.guarantors.filter((item) => !(item.organizationId === guarantor.organizationId && item.loanId === guarantor.loanId));
    this.database.state.guarantors.push(guarantor);
  }

  async findByLoan(organizationId: string, loanId: string): Promise<Guarantor | null> {
    return this.database.state.guarantors.find((item) => item.organizationId === organizationId && item.loanId === loanId) ?? null;
  }

  async remove(organizationId: string, loanId: string): Promise<void> {
    this.database.state.guarantors = this.database.state.guarantors.filter((item) => !(item.organizationId === organizationId && item.loanId === loanId));
  }
}

class InMemoryPaymentAccountRepository implements PaymentAccountRepository {
  constructor(private readonly database: InMemoryDatabase) {}

  async save(account: PaymentAccount): Promise<void> {
    this.database.state.paymentAccounts.push({ ...account });
  }

  async findById(organizationId: string, id: string): Promise<PaymentAccount | null> {
    return this.database.state.paymentAccounts.find((item) => item.organizationId === organizationId && item.id === id) ?? null;
  }

  async list(organizationId: string, options: { activeOnly: boolean }): Promise<PaymentAccount[]> {
    return this.database.state.paymentAccounts.filter((item) => item.organizationId === organizationId && (!options.activeOnly || item.active));
  }

  async deactivate(organizationId: string, id: string): Promise<void> {
    const account = this.database.state.paymentAccounts.find((item) => item.organizationId === organizationId && item.id === id);
    if (account) {
      account.active = false;
    }
  }
}

class InMemoryPrescreeningRepository implements PrescreeningRepository {
  constructor(private readonly database: InMemoryDatabase) {}

  async findOrganizationBySlug(slug: string): Promise<PublicOrganization | null> {
    const id = this.database.slugs.get(slug);
    return id ? { id, name: "Crédito de prueba" } : null;
  }

  async slugOf(organizationId: string): Promise<string | null> {
    for (const [slug, id] of this.database.slugs) {
      if (id === organizationId) return slug;
    }
    return null;
  }

  async getForm(organizationId: string): Promise<PrescreeningForm | null> {
    return this.database.state.prescreeningForms.get(organizationId) ?? null;
  }

  async saveForm(organizationId: string, form: PrescreeningForm): Promise<void> {
    this.database.state.prescreeningForms.set(organizationId, form);
  }

  async saveSubmission(submission: Submission): Promise<void> {
    this.database.state.submissions.push(submission);
  }

  async findSubmission(organizationId: string, id: string): Promise<Submission | null> {
    return this.database.state.submissions.find((item) => item.organizationId === organizationId && item.id === id) ?? null;
  }

  async listSubmissions(organizationId: string, filter: { status?: "NEW" | "DECIDED" }): Promise<Submission[]> {
    return this.database.state.submissions
      .filter((item) => item.organizationId === organizationId && (!filter.status || item.status === filter.status))
      .slice()
      .reverse();
  }

  async recordDecision(
    organizationId: string,
    id: string,
    decision: { decision: "CONTINUE" | "DISCARD"; note: string | null; decidedBy: string; decidedOn: string; contradictsOutcome: boolean },
  ): Promise<void> {
    this.database.state.submissions = this.database.state.submissions.map((item) =>
      item.organizationId === organizationId && item.id === id
        ? {
            ...item,
            status: "DECIDED",
            decision: decision.decision,
            decisionNote: decision.note,
            decidedBy: decision.decidedBy,
            decidedOn: decision.decidedOn,
            contradictsOutcome: decision.contradictsOutcome,
          }
        : item,
    );
  }
}

class InMemoryBorrowerRepository implements BorrowerRepository {
  constructor(private readonly database: InMemoryDatabase) {}

  async save(borrower: Borrower): Promise<void> {
    this.database.state.borrowers.set(`${borrower.organizationId}:${borrower.id}`, borrower);
  }

  private ofOrganization(organizationId: string): Borrower[] {
    return [...this.database.state.borrowers.values()].filter(
      (borrower) => borrower.organizationId === organizationId,
    );
  }

  async findById(organizationId: string, id: string): Promise<Borrower | null> {
    return this.database.state.borrowers.get(`${organizationId}:${id}`) ?? null;
  }

  async findByNationalId(organizationId: string, nationalId: string): Promise<Borrower | null> {
    return this.ofOrganization(organizationId).find((borrower) => borrower.nationalId === nationalId) ?? null;
  }

  async statusOf(organizationId: string, id: string): Promise<Borrower["status"] | null> {
    return this.database.state.borrowers.get(`${organizationId}:${id}`)?.status ?? null;
  }

  async namesByIds(organizationId: string, ids: readonly string[]): Promise<Map<string, string>> {
    return new Map(
      this.ofOrganization(organizationId)
        .filter((borrower) => ids.includes(borrower.id))
        .map((borrower) => [borrower.id, borrower.fullName]),
    );
  }

  async collaboratorsByIds(organizationId: string, ids: readonly string[]): Promise<Map<string, { fullName: string; employeeCode: string | null }>> {
    return new Map(
      this.ofOrganization(organizationId)
        .filter((borrower) => ids.includes(borrower.id))
        .map((borrower) => [borrower.id, { fullName: borrower.fullName, employeeCode: borrower.employeeCode }]),
    );
  }

  async search(organizationId: string, search: BorrowerSearch): Promise<Borrower[]> {
    const text = search.text?.toLowerCase();
    return this.ofOrganization(organizationId)
      .filter(
        (borrower) =>
          (!text || borrower.fullName.toLowerCase().includes(text) || (borrower.phone ?? "").includes(text)) &&
          (search.collectorId === undefined || borrower.collectorId === search.collectorId),
      )
      .sort((a, b) => a.fullName.localeCompare(b.fullName))
      .slice(search.offset, search.offset + search.limit);
  }

  async count(organizationId: string, text?: string, collectorId?: string | null): Promise<number> {
    return (await this.search(organizationId, { text, collectorId, limit: Number.MAX_SAFE_INTEGER, offset: 0 })).length;
  }

  async employeeCodeTaken(organizationId: string, code: string, exceptId: string | null): Promise<boolean> {
    return this.ofOrganization(organizationId).some((borrower) => borrower.id !== exceptId && borrower.employeeCode?.toLowerCase() === code.toLowerCase());
  }

  async assignCollector(organizationId: string, borrowerIds: readonly string[], collectorId: string | null): Promise<number> {
    let changed = 0;
    for (const id of borrowerIds) {
      const borrower = this.database.state.borrowers.get(`${organizationId}:${id}`);
      if (borrower) {
        this.database.state.borrowers.set(`${organizationId}:${id}`, { ...borrower, collectorId });
        changed += 1;
      }
    }
    return changed;
  }

  async collectorAssignments(organizationId: string): Promise<Map<string, string | null>> {
    return new Map(this.ofOrganization(organizationId).map((borrower) => [borrower.id, borrower.collectorId]));
  }
}

const loanKey = (organizationId: string, id: string) => `${organizationId}:${id}`;

class InMemoryLoanRepository implements LoanRepository {
  constructor(private readonly database: InMemoryDatabase) {}

  async save(loan: Loan): Promise<void> {
    this.database.state.loans.set(loanKey(loan.organizationId, loan.id), loan);
  }

  async findById(organizationId: string, id: string): Promise<Loan | null> {
    return this.database.state.loans.get(loanKey(organizationId, id)) ?? null;
  }

  async listByOrganization(organizationId: string): Promise<Loan[]> {
    return [...this.database.state.loans.values()].filter(
      (loan) => loan.organizationId === organizationId,
    );
  }

  async listPage(
    organizationId: string,
    filter: { status?: Loan["status"]; borrowerId?: string; collectorId?: string },
    limit: number,
    offset: number,
  ): Promise<{ loans: Loan[]; total: number }> {
    const mine = filter.collectorId ? await this.database.borrowerIdsOf(organizationId, filter.collectorId) : null;
    const matching = (await this.listByOrganization(organizationId))
      .filter((loan) => (!filter.status || loan.status === filter.status) && (!filter.borrowerId || loan.borrowerId === filter.borrowerId) && (!mine || mine.has(loan.borrowerId)))
      .sort((first, second) => second.code.localeCompare(first.code));
    return { loans: matching.slice(offset, offset + limit), total: matching.length };
  }
}

class InMemoryLoanCodeSequence implements LoanCodeSequence {
  constructor(private readonly database: InMemoryDatabase) {}

  async next(organizationId: string): Promise<string> {
    const next = (this.database.state.loanCounters.get(organizationId) ?? 0) + 1;
    this.database.state.loanCounters.set(organizationId, next);
    return `PR-${String(next).padStart(4, "0")}`;
  }
}

class InMemoryPaymentRepository implements PaymentRepository {
  constructor(private readonly database: InMemoryDatabase) {}

  async save(payment: Payment): Promise<void> {
    this.database.state.payments.push(payment);
  }

  async findById(organizationId: string, id: string): Promise<Payment | null> {
    return (
      this.database.state.payments.find(
        (payment) => payment.organizationId === organizationId && payment.id === id,
      ) ?? null
    );
  }

  async findByIdempotencyKey(organizationId: string, key: string): Promise<Payment | null> {
    return (
      this.database.state.payments.find(
        (payment) => payment.organizationId === organizationId && payment.idempotencyKey === key,
      ) ?? null
    );
  }

  async findReversalOf(organizationId: string, paymentId: string): Promise<Payment | null> {
    return (
      this.database.state.payments.find(
        (payment) =>
          payment.organizationId === organizationId && payment.reversesPaymentId === paymentId,
      ) ?? null
    );
  }

  async listRecent(organizationId: string, limit: number): Promise<Payment[]> {
    return this.database.state.payments
      .filter((payment) => payment.organizationId === organizationId)
      .slice()
      .reverse()
      .slice(0, limit);
  }

  async netReceivedBetween(organizationId: string, from: string, to: string): Promise<Money> {
    return this.database.state.payments
      .filter(
        (payment) =>
          payment.organizationId === organizationId && payment.receivedOn >= from && payment.receivedOn <= to,
      )
      .reduce((sum, payment) => sum.add(payment.amount), Money.zero());
  }

  async netReceivedByLoanBetween(organizationId: string, from: string, to: string): Promise<Map<string, Money>> {
    const totals = new Map<string, Money>();
    for (const payment of this.database.state.payments) {
      if (payment.organizationId === organizationId && payment.receivedOn >= from && payment.receivedOn <= to) {
        totals.set(payment.loanId, (totals.get(payment.loanId) ?? Money.zero()).add(payment.amount));
      }
    }
    return totals;
  }

  async listByLoan(organizationId: string, loanId: string): Promise<Payment[]> {
    return this.database.state.payments.filter(
      (payment) => payment.organizationId === organizationId && payment.loanId === loanId,
    );
  }
}

class InMemoryContactRepository implements ContactRepository {
  constructor(private readonly database: InMemoryDatabase) {}

  async save(contact: CollectionContact): Promise<void> {
    this.database.state.contacts.push(contact);
  }

  async list(organizationId: string, filter: { loanId?: string; limit?: number }): Promise<CollectionContact[]> {
    return this.database.state.contacts
      .filter((item) => item.organizationId === organizationId && (!filter.loanId || item.loanId === filter.loanId))
      .slice()
      .reverse()
      .slice(0, filter.limit ?? 200);
  }
}

class InMemoryPaymentReportRepository implements PaymentReportRepository {
  constructor(private readonly database: InMemoryDatabase) {}

  async save(report: PaymentReport): Promise<void> {
    this.database.state.paymentReports.push(report);
  }

  async findById(organizationId: string, id: string): Promise<PaymentReport | null> {
    return this.database.state.paymentReports.find((item) => item.organizationId === organizationId && item.id === id) ?? null;
  }

  async list(
    organizationId: string,
    filter: { status?: PaymentReport["status"]; reportedBy?: string; loanId?: string },
  ): Promise<PaymentReport[]> {
    return this.database.state.paymentReports
      .filter(
        (item) =>
          item.organizationId === organizationId &&
          (!filter.status || item.status === filter.status) &&
          (!filter.reportedBy || item.reportedBy === filter.reportedBy) &&
          (!filter.loanId || item.loanId === filter.loanId),
      )
      .slice()
      .reverse();
  }

  private update(organizationId: string, id: string, change: Partial<PaymentReport>): void {
    this.database.state.paymentReports = this.database.state.paymentReports.map((item) =>
      item.organizationId === organizationId && item.id === id && item.status === "PENDING" ? { ...item, ...change } : item,
    );
  }

  async markApproved(
    organizationId: string,
    id: string,
    decision: { decidedBy: string; decidedOn: string; note: string | null; paymentId: string },
  ): Promise<void> {
    this.update(organizationId, id, {
      status: "APPROVED",
      decidedBy: decision.decidedBy,
      decidedOn: decision.decidedOn,
      decisionNote: decision.note,
      paymentId: decision.paymentId,
    });
  }

  async markRejected(
    organizationId: string,
    id: string,
    decision: { decidedBy: string; decidedOn: string; note: string },
  ): Promise<void> {
    this.update(organizationId, id, {
      status: "REJECTED",
      decidedBy: decision.decidedBy,
      decidedOn: decision.decidedOn,
      decisionNote: decision.note,
    });
  }
}

class InMemoryReceiptRepository implements ReceiptRepository {
  constructor(private readonly database: InMemoryDatabase) {}

  async save(receipt: Receipt): Promise<void> {
    this.database.state.receipts.push(receipt);
  }

  async findByPaymentId(organizationId: string, paymentId: string): Promise<Receipt | null> {
    return (
      this.database.state.receipts.find(
        (receipt) => receipt.organizationId === organizationId && receipt.paymentId === paymentId,
      ) ?? null
    );
  }

  async findByVerificationCode(code: string): Promise<Receipt | null> {
    return this.database.state.receipts.find((receipt) => receipt.verificationCode === code) ?? null;
  }
}

class InMemoryReceiptSequence implements ReceiptSequence {
  constructor(private readonly database: InMemoryDatabase) {}

  async next(organizationId: string): Promise<number> {
    const next = (this.database.state.receiptCounters.get(organizationId) ?? 0) + 1;
    this.database.state.receiptCounters.set(organizationId, next);
    return next;
  }
}

class InMemoryLedgerRepository implements LedgerRepository {
  constructor(private readonly database: InMemoryDatabase) {}

  async append(organizationId: string, entry: JournalEntry): Promise<void> {
    this.database.state.ledger.push({ organizationId, entry });
  }

  async entriesOf(organizationId: string): Promise<JournalEntry[]> {
    return this.database.state.ledger
      .filter((item) => item.organizationId === organizationId)
      .map((item) => item.entry);
  }
}

class InMemoryAuditLog implements AuditLog {
  constructor(private readonly database: InMemoryDatabase) {}

  async record(entry: AuditRecord): Promise<void> {
    this.database.state.audit.push(entry);
  }

  async recordsOf(organizationId: string): Promise<AuditRecord[]> {
    return this.database.state.audit.filter((item) => item.organizationId === organizationId);
  }

  async page(organizationId: string, limit: number, offset: number): Promise<{ records: AuditRecord[]; total: number }> {
    const records = (await this.recordsOf(organizationId)).slice().reverse();
    return { records: records.slice(offset, offset + limit), total: records.length };
  }
}

/** Reloj fijo: devuelve siempre la fecha indicada (se puede cambiar entre pasos de una prueba). */
export class FixedClock implements Clock {
  constructor(public date: string) {}

  today(): string {
    return this.date;
  }
}

export class SequentialIds implements IdGenerator {
  private counter = 0;

  constructor(private readonly prefix = "id") {}

  newId(): string {
    this.counter += 1;
    return `${this.prefix}-${this.counter}`;
  }
}

export class StaticLegalCap implements LegalCapProvider {
  constructor(
    private readonly capBp: number | null = null,
    private readonly database?: InMemoryDatabase,
  ) {}

  /** Si el dueño configuró un tope en su negocio, manda ese; si no, el de la prueba. */
  async aprCapBp(organizationId?: string): Promise<number | null> {
    const configured = organizationId ? this.database?.state.settings.get(organizationId)?.aprCapBp : undefined;
    return configured === undefined || configured === null ? this.capBp : configured;
  }
}

/** Códigos de verificación predecibles para las pruebas: VERIF-000001, VERIF-000002… */
export class SequentialVerificationCodes implements VerificationCodeGenerator {
  private counter = 0;

  newCode(): string {
    this.counter += 1;
    return `VERIF-${String(this.counter).padStart(6, "0")}`;
  }
}

class InMemoryProductRepository implements ProductRepository {
  constructor(private readonly database: InMemoryDatabase) {}

  async save(product: Product): Promise<void> {
    this.database.state.products = [...this.database.state.products.filter((item) => item.id !== product.id), { ...product }];
  }

  async findById(organizationId: string, id: string): Promise<Product | null> {
    const found = this.database.state.products.find((item) => item.organizationId === organizationId && item.id === id);
    return found ? { ...found } : null;
  }

  async list(organizationId: string): Promise<Product[]> {
    return this.database.state.products
      .filter((item) => item.organizationId === organizationId)
      .sort((a, b) => Number(b.active) - Number(a.active) || a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.id.localeCompare(b.id))
      .map((item) => ({ ...item }));
  }

  async skuTaken(organizationId: string, sku: string, exceptId: string | null): Promise<boolean> {
    return this.database.state.products.some((item) => item.organizationId === organizationId && item.sku?.toLowerCase() === sku.toLowerCase() && item.id !== exceptId);
  }

  async salesCountByProduct(organizationId: string): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    for (const sale of this.database.state.installmentSales.filter((item) => item.organizationId === organizationId)) {
      counts.set(sale.productId, (counts.get(sale.productId) ?? 0) + 1);
    }
    return counts;
  }

  async adjustStock(organizationId: string, id: string, change: number): Promise<number | null> {
    const found = this.database.state.products.find((item) => item.organizationId === organizationId && item.id === id);
    if (!found || found.stockUnits + change < 0) return null;
    this.database.state.products = this.database.state.products.map((item) => (item === found ? { ...item, stockUnits: item.stockUnits + change } : item));
    return found.stockUnits + change;
  }
}

class InMemoryInstallmentSaleRepository implements InstallmentSaleRepository {
  constructor(private readonly database: InMemoryDatabase) {}

  async save(sale: InstallmentSale): Promise<void> {
    this.database.state.installmentSales = [...this.database.state.installmentSales.filter((item) => item.loanId !== sale.loanId), { ...sale }];
  }

  async findByLoan(organizationId: string, loanId: string): Promise<InstallmentSale | null> {
    const found = this.database.state.installmentSales.find((item) => item.organizationId === organizationId && item.loanId === loanId);
    return found ? { ...found } : null;
  }

  async undeliveredLoanIds(organizationId: string): Promise<Set<string>> {
    return new Set(this.database.state.installmentSales.filter((item) => item.organizationId === organizationId && item.deliveredOn === null).map((item) => item.loanId));
  }

  async pendingDeliveriesByProduct(organizationId: string): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    for (const sale of this.database.state.installmentSales.filter((item) => item.organizationId === organizationId && item.deliveredOn === null)) {
      counts.set(sale.productId, (counts.get(sale.productId) ?? 0) + 1);
    }
    return counts;
  }

  async soldSummaryByProduct(organizationId: string): Promise<SoldSummary[]> {
    const byProduct = new Map<string, SoldSummary>();
    for (const sale of this.database.state.installmentSales.filter((item) => item.organizationId === organizationId && item.deliveredOn !== null)) {
      const current = byProduct.get(sale.productId) ?? { productId: sale.productId, units: 0, revenueCents: 0, costCents: 0, unitsWithCost: 0, revenueWithCostCents: 0 };
      current.units += 1;
      current.revenueCents += sale.priceCents;
      if (sale.costCents !== null) {
        current.costCents += sale.costCents;
        current.unitsWithCost += 1;
        current.revenueWithCostCents += sale.priceCents;
      }
      byProduct.set(sale.productId, current);
    }
    return [...byProduct.values()];
  }
}

class InMemoryStockMovementRepository implements StockMovementRepository {
  constructor(private readonly database: InMemoryDatabase) {}

  async append(movement: StockMovement): Promise<void> {
    this.database.state.stockMovements = [...this.database.state.stockMovements, { ...movement }];
  }

  async listByProduct(organizationId: string, productId: string, limit: number): Promise<(StockMovement & { loanCode: string | null })[]> {
    return this.database.state.stockMovements
      .filter((item) => item.organizationId === organizationId && item.productId === productId)
      .reverse()
      .slice(0, limit)
      .map((item) => ({ ...item, loanCode: item.loanId ? (this.database.state.loans.get(loanKey(organizationId, item.loanId))?.code ?? null) : null }));
  }
}

class InMemoryPayrollRepository implements PayrollRepository {
  constructor(private readonly database: InMemoryDatabase) {}

  async record(deduction: PayrollDeductionRecord): Promise<void> {
    if (await this.isApplied(deduction.organizationId, deduction.payDate, deduction.loanId)) {
      throw new Error("Esa deducción de planilla ya existe");
    }
    this.database.state.payrollDeductions = [...this.database.state.payrollDeductions, { ...deduction, createdAt: new Date().toISOString() }];
  }

  async isApplied(organizationId: string, payDate: string, loanId: string): Promise<boolean> {
    return this.database.state.payrollDeductions.some((item) => item.organizationId === organizationId && item.payDate === payDate && item.loanId === loanId);
  }

  async appliedOn(organizationId: string, payDate: string): Promise<Map<string, AppliedDeduction>> {
    const { payrollDeductions, receipts } = this.database.state;
    return new Map(
      payrollDeductions
        .filter((item) => item.organizationId === organizationId && item.payDate === payDate)
        .map(({ createdAt: _createdAt, ...item }) => [
          item.loanId,
          { ...item, receiptFolio: receipts.find((receipt) => receipt.organizationId === organizationId && receipt.paymentId === item.paymentId)?.folio ?? null },
        ]),
    );
  }

  async runs(organizationId: string, limit: number): Promise<PayrollRunSummary[]> {
    const byDate = new Map<string, PayrollRunSummary>();
    for (const item of this.database.state.payrollDeductions.filter((deduction) => deduction.organizationId === organizationId)) {
      const run = byDate.get(item.payDate) ?? { payDate: item.payDate, count: 0, totalCents: 0, lastAppliedAt: item.createdAt };
      byDate.set(item.payDate, {
        ...run,
        count: run.count + 1,
        totalCents: run.totalCents + item.amountCents,
        lastAppliedAt: item.createdAt > run.lastAppliedAt ? item.createdAt : run.lastAppliedAt,
      });
    }
    return [...byDate.values()].sort((first, second) => second.payDate.localeCompare(first.payDate)).slice(0, limit);
  }
}
