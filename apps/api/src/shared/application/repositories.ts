import type { LedgerRepository } from "../../modules/accounting/application/ports";
import type { BorrowerRepository, ReferenceRepository } from "../../modules/borrowers/application/ports";
import type { OrganizationRepository, PaymentAccountRepository } from "../../modules/organizations/application/ports";
import type { InterviewChecklistRepository, PrescreeningRepository } from "../../modules/prescreening/application/ports";
import type { AttachmentRepository } from "../../modules/documents/application/ports";
import type { AuditLog } from "../../modules/audit/application/ports";
import type {
  ContactRepository,
  PaymentReportRepository,
  PaymentRepository,
  ReceiptRepository,
  ReceiptSequence,
} from "../../modules/collections/application/ports";
import type { GuarantorRepository, LoanCodeSequence, LoanRepository, LoanRequestRepository } from "../../modules/lending/application/ports";
import type { InstallmentSaleRepository, ProductRepository, StockMovementRepository } from "../../modules/catalog/application/ports";
import type { PayrollRepository } from "../../modules/payroll/application/ports";

/** Repositorios que un caso de uso puede usar dentro de una misma transacción. */
export interface Repositories {
  organizations: OrganizationRepository;
  attachments: AttachmentRepository;
  paymentAccounts: PaymentAccountRepository;
  prescreening: PrescreeningRepository;
  interviewChecklists: InterviewChecklistRepository;
  borrowers: BorrowerRepository;
  references: ReferenceRepository;
  guarantors: GuarantorRepository;
  loanRequests: LoanRequestRepository;
  loans: LoanRepository;
  loanCodes: LoanCodeSequence;
  payments: PaymentRepository;
  paymentReports: PaymentReportRepository;
  contacts: ContactRepository;
  receipts: ReceiptRepository;
  receiptSequence: ReceiptSequence;
  ledger: LedgerRepository;
  audit: AuditLog;
  products: ProductRepository;
  installmentSales: InstallmentSaleRepository;
  stockMovements: StockMovementRepository;
  payroll: PayrollRepository;
}
