import type { BillingAdmin, MySubscription } from "../modules/billing/application/billing-use-cases";
import type { SubscriptionNotices } from "../modules/billing/application/notices";
import type { CreateStaffUser } from "../modules/identity/application/create-staff-user";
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
import type { LoanRequestQueries, LoanRequests } from "../modules/lending/application/loan-requests";
import type { RiskQueries } from "../modules/lending/application/risk-queries";
import type { SettingsQueries, UpdateSettings } from "../modules/organizations/application/settings";
import type { CancellationQueries } from "../modules/lending/application/cancellation-queries";
import type { WriteOffLoan } from "../modules/lending/application/write-off-loan";
import type { PaymentAccountQueries, PaymentAccounts } from "../modules/organizations/application/payment-accounts";
import type { ContactQueries, LogContact } from "../modules/collections/application/contact-log";
import type { BackupData } from "../modules/reporting/application/backup-data";
import type { ApiKeys } from "../modules/integrations/application/api-keys";
import type { PaymentCertificates } from "../modules/certificates/application/certificates";
import type { Branding } from "../modules/organizations/application/branding";
import type { BusinessProfiles } from "../modules/organizations/application/business-profiles";
import type { AssignPortfolio, CollectorResults, PortfolioAccess, ReassignPortfolio } from "../modules/borrowers/application/portfolio";
import type { ExportData } from "../modules/reporting/application/export-data";
import type { ReceiptQueries } from "../modules/collections/application/receipt-queries";
import type { EarlySettlement } from "../modules/collections/application/early-settlement";
import type { DecidePaymentReport, PaymentReportQueries, ReportPayment } from "../modules/collections/application/payment-reports";
import type { BankReconciliation } from "../modules/collections/application/reconciliation";
import type { PaymentLocationQueries, RouteQueries } from "../modules/collections/application/route-and-locations";
import type { RegisterPayment } from "../modules/collections/application/register-payment";
import type { ReversePayment } from "../modules/collections/application/reverse-payment";
import type { AuthenticateSession } from "../modules/identity/application/authenticate-session";
import type { ChangePassword, CreatePortalAccess, ResetUserPassword } from "../modules/identity/application/account-use-cases";
import type { CreateUser } from "../modules/identity/application/create-user";
import type { EmailAccount, PasswordRecovery } from "../modules/identity/application/email-account";
import type { Login } from "../modules/identity/application/login";
import type { CompleteTwoFactorLogin, ResetTwoFactor, TwoFactorAccount } from "../modules/identity/application/two-factor";
import type { Logout } from "../modules/identity/application/logout";
import type { TwoFactorRepository, UserRepository } from "../modules/identity/application/ports";
import type { AccrueLateFees } from "../modules/lending/application/accrue-late-fees";
import type { ApproveLoan } from "../modules/lending/application/approve-loan";
import type { CatalogReport, CreateInstallmentSale, DeliverSale, ProductCatalog, StockKeeper } from "../modules/catalog/application/catalog-use-cases";
import type { ApplyPayroll, PayrollQueries } from "../modules/payroll/application/payroll-use-cases";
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
import type {
  AcceptOffer,
  CancelCreditRequest,
  DeleteApplicantAccount,
  ExportApplicantData,
  MarketCost,
  MarketMetrics,
  MarketplaceQueries,
  ModerateCreditRequests,
  Notifications,
  PublishCreditRequest,
  RegisterApplicant,
  ReviseOffer,
  SetApplicantStatus,
  SubmitOffer,
  WithdrawOffer,
} from "../modules/marketplace/application/marketplace-use-cases";
import type {
  PlatformQueries,
  PlanUsage,
  RejectLenderApplication,
  ResetAccountPassword,
  SetLenderPlan,
  SetLenderStatus,
  SubmitLenderApplication,
  VerifyLenderApplication,
} from "../modules/platform/application/platform-use-cases";
import type { GetDashboard } from "../modules/reporting/application/get-dashboard";
import type { ApplicantIdentities, DefaultAlerts, TrustRanking } from "../modules/trust/application/trust-use-cases";
import type { InstantClock } from "../shared/application/ports";

/** Lectura de la bitácora y verificación de que nadie la alteró. */
export interface AuditReader {
  recent(organizationId: string, limit: number): Promise<AuditRecord[]>;
  page(organizationId: string, limit: number, offset: number): Promise<{ records: AuditRecord[]; total: number }>;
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
  createStaffUser: CreateStaffUser;
  changePassword: ChangePassword;
  resetUserPassword: ResetUserPassword;
  createPortalAccess: CreatePortalAccess;
  /** Recuperar la contraseña con un enlace enviado por correo. */
  passwordRecovery: PasswordRecovery;
  /** El correo de la cuenta de quien está conectado y sus avisos por correo. */
  emailAccount: EmailAccount;
  /** Hay un proveedor de correo configurado. */
  mailEnabled: boolean;
  /** Segundo paso del inicio de sesión (el código de la app autenticadora). */
  completeTwoFactorLogin: CompleteTwoFactorLogin;
  /** La verificación en dos pasos de quien está conectado. */
  twoFactorAccount: TwoFactorAccount;
  /** Quitar la verificación en dos pasos a quien perdió su teléfono. */
  resetTwoFactor: ResetTwoFactor;
  /** Saber quién tiene la verificación en dos pasos (para mostrarlo en las listas de cuentas). */
  twoFactor: TwoFactorRepository;
  users: UserRepository;
  /** Las claves de API con las que otros sistemas leen los datos del negocio. */
  apiKeys: ApiKeys;
  /** La constancia de pagos que controla el cliente. */
  certificates: PaymentCertificates;
  /** La marca del prestamista (logo y color). */
  branding: Branding;
  businessProfiles: BusinessProfiles;
  /** La cartera de cada cobrador: quién ve qué y los resultados de cada uno. */
  portfolio: PortfolioAccess;
  assignPortfolio: AssignPortfolio;
  reassignPortfolio: ReassignPortfolio;
  collectorResults: CollectorResults;
  createBorrower: CreateBorrower;
  updateBorrower: UpdateBorrower;
  borrowerQueries: BorrowerQueries;
  simulateLoan: SimulateLoan;
  approveLoan: ApproveLoan;
  productCatalog: ProductCatalog;
  createInstallmentSale: CreateInstallmentSale;
  deliverSale: DeliverSale;
  stockKeeper: StockKeeper;
  catalogReport: CatalogReport;
  payrollQueries: PayrollQueries;
  applyPayroll: ApplyPayroll;
  disburseLoan: DisburseLoan;
  writeOffLoan: WriteOffLoan;
  cancellationQueries: CancellationQueries;
  loanQueries: LoanQueries;
  contractQueries: ContractQueries;
  importPortfolio: ImportPortfolio;
  extendLoan: ExtendLoan;
  earlySettlement: EarlySettlement;
  logContact: LogContact;
  contactQueries: ContactQueries;
  exportData: ExportData;
  backupData: BackupData;
  paymentAccounts: PaymentAccounts;
  updateSettings: UpdateSettings;
  settingsQueries: SettingsQueries;
  loanRequests: LoanRequests;
  loanRequestQueries: LoanRequestQueries;
  riskQueries: RiskQueries;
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
  bankReconciliation: BankReconciliation;
  routeQueries: RouteQueries;
  paymentLocationQueries: PaymentLocationQueries;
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
  submitLenderApplication: SubmitLenderApplication;
  platformQueries: PlatformQueries;
  verifyLenderApplication: VerifyLenderApplication;
  rejectLenderApplication: RejectLenderApplication;
  setLenderStatus: SetLenderStatus;
  resetAccountPassword: ResetAccountPassword;
  setLenderPlan: SetLenderPlan;
  planUsage: PlanUsage;
  setApplicantStatus: SetApplicantStatus;
  exportApplicantData: ExportApplicantData;
  deleteApplicantAccount: DeleteApplicantAccount;
  registerApplicant: RegisterApplicant;
  publishCreditRequest: PublishCreditRequest;
  cancelCreditRequest: CancelCreditRequest;
  marketplaceQueries: MarketplaceQueries;
  submitOffer: SubmitOffer;
  withdrawOffer: WithdrawOffer;
  reviseOffer: ReviseOffer;
  acceptOffer: AcceptOffer;
  notifications: Notifications;
  billingAdmin: BillingAdmin;
  mySubscription: MySubscription;
  /** El prestamista avisa su pago por transferencia y la plataforma lo confirma. */
  subscriptionNotices: SubscriptionNotices;
  marketMetrics: MarketMetrics;
  marketCost: MarketCost;
  moderateCreditRequests: ModerateCreditRequests;
  /** Red de confianza: alerta de incumplimiento entre negocios, identidad de quien pide crédito e Índice de Confianza. */
  defaultAlerts: DefaultAlerts;
  applicantIdentities: ApplicantIdentities;
  trustRanking: TrustRanking;
  getPublicForm: GetPublicForm;
  submitPrescreening: SubmitPrescreening;
  prescreeningQueries: PrescreeningQueries;
  decideSubmission: DecideSubmission;
  saveFormTemplate: SaveFormTemplate;
  /** Lanza un error si la base de datos no responde. */
  checkHealth(): Promise<void>;
}
