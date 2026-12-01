import type { AuditRecord } from "../modules/audit/application/ports";
import type { ChainVerification } from "../modules/audit/infrastructure/audit-chain";
import type {
  BorrowerQueries,
  CreateBorrower,
  UpdateBorrower,
} from "../modules/borrowers/application/borrower-use-cases";
import type { AccountingQueries, RecordCapitalMovement } from "../modules/accounting/application/accounting-use-cases";
import type { BorrowerReferences, ReferenceQueries } from "../modules/borrowers/application/references";
import type { GuarantorQueries, GuarantorService } from "../modules/lending/application/guarantor";
import type { InterviewChecklist } from "../modules/prescreening/application/interview-checklist";
import type { AttachmentQueries, Attachments } from "../modules/documents/application/attachments";
import type { PaymentAccountQueries, PaymentAccounts } from "../modules/organizations/application/payment-accounts";
import type { ContactQueries, LogContact } from "../modules/collections/application/contact-log";
import type { ExportData } from "../modules/reporting/application/export-data";
import type { ReceiptQueries } from "../modules/collections/application/receipt-queries";
import type { EarlySettlement } from "../modules/collections/application/early-settlement";
import type { DecidePaymentReport, PaymentReportQueries, ReportPayment } from "../modules/collections/application/payment-reports";
import type { RegisterPayment } from "../modules/collections/application/register-payment";
import type { ReversePayment } from "../modules/collections/application/reverse-payment";
import type { AuthenticateSession } from "../modules/identity/application/authenticate-session";
import type { ChangePassword, CreatePortalAccess } from "../modules/identity/application/account-use-cases";
import type { CreateUser } from "../modules/identity/application/create-user";
import type { Login } from "../modules/identity/application/login";
import type { Logout } from "../modules/identity/application/logout";
import type { UserRepository } from "../modules/identity/application/ports";
import type { AccrueLateFees } from "../modules/lending/application/accrue-late-fees";
import type { ApproveLoan } from "../modules/lending/application/approve-loan";
import type { ContractQueries } from "../modules/lending/application/contract-queries";
import type { DisburseLoan } from "../modules/lending/application/disburse-loan";
import type { ExtendLoan } from "../modules/lending/application/extend-loan";
import type { ImportPortfolio } from "../modules/lending/application/import-portfolio";
import type { LoanQueries } from "../modules/lending/application/loan-queries";
import type { SimulateLoan } from "../modules/lending/application/simulate-loan";
import type {
  DecideSubmission,
  GetPublicForm,
  PrescreeningQueries,
  SaveFormTemplate,
  SubmitPrescreening,
} from "../modules/prescreening/application/prescreening-use-cases";
import type { OrganizationRepository } from "../modules/organizations/application/ports";
import type { GetDashboard } from "../modules/reporting/application/get-dashboard";
import type { InstantClock } from "../shared/application/ports";

/** Lectura de la bitácora y verificación de que nadie la alteró. */
export interface AuditReader {
  recent(organizationId: string, limit: number): Promise<AuditRecord[]>;
  verify(organizationId: string): Promise<ChainVerification>;
}

/**
 * Todo lo que la capa HTTP necesita del negocio. La API no sabe si detrás hay PostgreSQL o memoria:
 * en producción se arma con `composePostgresServices` y en las pruebas rápidas con memoria.
 */
export interface Services {
  clock: InstantClock;
  login: Login;
  logout: Logout;
  authenticate: AuthenticateSession;
  createUser: CreateUser;
  changePassword: ChangePassword;
  createPortalAccess: CreatePortalAccess;
  users: UserRepository;
  createBorrower: CreateBorrower;
  updateBorrower: UpdateBorrower;
  borrowerQueries: BorrowerQueries;
  simulateLoan: SimulateLoan;
  approveLoan: ApproveLoan;
  disburseLoan: DisburseLoan;
  loanQueries: LoanQueries;
  contractQueries: ContractQueries;
  importPortfolio: ImportPortfolio;
  extendLoan: ExtendLoan;
  earlySettlement: EarlySettlement;
  logContact: LogContact;
  contactQueries: ContactQueries;
  exportData: ExportData;
  paymentAccounts: PaymentAccounts;
  attachments: Attachments;
  attachmentQueries: AttachmentQueries;
  interviewChecklist: InterviewChecklist;
  borrowerReferences: BorrowerReferences;
  referenceQueries: ReferenceQueries;
  guarantorService: GuarantorService;
  guarantorQueries: GuarantorQueries;
  paymentAccountQueries: PaymentAccountQueries;
  reportPayment: ReportPayment;
  paymentReportQueries: PaymentReportQueries;
  decidePaymentReport: DecidePaymentReport;
  accountingQueries: AccountingQueries;
  recordCapitalMovement: RecordCapitalMovement;
  registerPayment: RegisterPayment;
  reversePayment: ReversePayment;
  receiptQueries: ReceiptQueries;
  accrueLateFees: AccrueLateFees;
  getDashboard: GetDashboard;
  auditReader: AuditReader;
  organizations: OrganizationRepository;
  getPublicForm: GetPublicForm;
  submitPrescreening: SubmitPrescreening;
  prescreeningQueries: PrescreeningQueries;
  decideSubmission: DecideSubmission;
  saveFormTemplate: SaveFormTemplate;
  /** Lanza un error si la base de datos no responde. */
  checkHealth(): Promise<void>;
}
