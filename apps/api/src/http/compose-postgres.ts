import { BillingAdmin, MySubscription } from "../modules/billing/application/billing-use-cases";
import { SubscriptionNotices } from "../modules/billing/application/notices";
import { PostgresNoticeRepository } from "../modules/billing/infrastructure/postgres/postgres-notice-repository";
import { PostgresBillingRepository } from "../modules/billing/infrastructure/postgres/postgres-billing-repository";
import { CreateStaffUser } from "../modules/identity/application/create-staff-user";
import type { Pool } from "pg";
import {
  BorrowerQueries,
  CreateBorrower,
  UpdateBorrower,
} from "../modules/borrowers/application/borrower-use-cases";
import { PostgresAuditLog } from "../modules/audit/infrastructure/postgres/postgres-audit-log";
import { PaymentCertificates } from "../modules/certificates/application/certificates";
import { PostgresCertificateRepository } from "../modules/certificates/infrastructure/postgres/postgres-certificate-repository";
import { ApiKeys } from "../modules/integrations/application/api-keys";
import { PostgresApiKeyRepository } from "../modules/integrations/infrastructure/postgres/postgres-api-key-repository";
import { Branding } from "../modules/organizations/application/branding";
import { PostgresBrandingRepository } from "../modules/organizations/infrastructure/postgres/postgres-branding-repository";
import { BusinessProfiles } from "../modules/organizations/application/business-profiles";
import { PostgresBusinessProfileRepository } from "../modules/organizations/infrastructure/postgres/postgres-business-profile-repository";
import { AssignPortfolio, CollectorResults, PortfolioAccess, ReassignPortfolio } from "../modules/borrowers/application/portfolio";
import { AccountingQueries, RecordCapitalMovement } from "../modules/accounting/application/accounting-use-cases";
import { ReceiptQueries } from "../modules/collections/application/receipt-queries";
import { EarlySettlement } from "../modules/collections/application/early-settlement";
import { BorrowerReferences, ReferenceQueries } from "../modules/borrowers/application/references";
import { GuarantorQueries, GuarantorService } from "../modules/lending/application/guarantor";
import { InterviewChecklist } from "../modules/prescreening/application/interview-checklist";
import { AttachmentQueries, Attachments } from "../modules/documents/application/attachments";
import { LoanRequestQueries, LoanRequests } from "../modules/lending/application/loan-requests";
import { RiskQueries } from "../modules/lending/application/risk-queries";
import { SettingsQueries, UpdateSettings } from "../modules/organizations/application/settings";
import { CancellationQueries } from "../modules/lending/application/cancellation-queries";
import { WriteOffLoan } from "../modules/lending/application/write-off-loan";
import { PaymentAccountQueries, PaymentAccounts } from "../modules/organizations/application/payment-accounts";
import { ContactQueries, LogContact } from "../modules/collections/application/contact-log";
import { BackupData } from "../modules/reporting/application/backup-data";
import { ExportData } from "../modules/reporting/application/export-data";
import { DecidePaymentReport, PaymentReportQueries, ReportPayment } from "../modules/collections/application/payment-reports";
import { BankReconciliation } from "../modules/collections/application/reconciliation";
import { PaymentLocationQueries, RouteQueries } from "../modules/collections/application/route-and-locations";
import { RegisterPayment } from "../modules/collections/application/register-payment";
import { ReversePayment } from "../modules/collections/application/reverse-payment";
import { ChangePassword, CreatePortalAccess, ResetUserPassword } from "../modules/identity/application/account-use-cases";
import { AuthenticateSession } from "../modules/identity/application/authenticate-session";
import { CreateUser } from "../modules/identity/application/create-user";
import { EmailAccount, PasswordRecovery } from "../modules/identity/application/email-account";
import { PostgresAccountEmailRepository } from "../modules/identity/infrastructure/postgres/postgres-account-email-repository";
import { withEmailCopies } from "../modules/marketplace/application/notification-mail";
import { NO_MAILER, type Mailer } from "../shared/application/mail";
import { Login } from "../modules/identity/application/login";
import { CompleteTwoFactorLogin, ResetTwoFactor, TwoFactorAccount } from "../modules/identity/application/two-factor";
import { PostgresTwoFactorRepository } from "../modules/identity/infrastructure/postgres/postgres-two-factor-repository";
import { Logout } from "../modules/identity/application/logout";
import type { PasswordHasher } from "../modules/identity/application/ports";
import {
  PostgresSessionRepository,
  PostgresUserRepository,
} from "../modules/identity/infrastructure/postgres/postgres-identity-repositories";
import { ScryptPasswordHasher } from "../modules/identity/infrastructure/scrypt-password-hasher";
import { AccrueLateFees } from "../modules/lending/application/accrue-late-fees";
import { ApproveLoan } from "../modules/lending/application/approve-loan";
import { CatalogReport, CreateInstallmentSale, DeliverSale, ProductCatalog, StockKeeper } from "../modules/catalog/application/catalog-use-cases";
import { ApplyPayroll, PayrollQueries } from "../modules/payroll/application/payroll-use-cases";
import { ContractQueries } from "../modules/lending/application/contract-queries";
import { DisburseLoan } from "../modules/lending/application/disburse-loan";
import { ExtendLoan } from "../modules/lending/application/extend-loan";
import { ImportPortfolio } from "../modules/lending/application/import-portfolio";
import { LoanQueries } from "../modules/lending/application/loan-queries";
import { SimulateLoan } from "../modules/lending/application/simulate-loan";
import { PostgresLegalCapProvider } from "../modules/lending/infrastructure/postgres/postgres-loan-support";
import {
  DecideSubmission,
  GetPublicForm,
  PrescreeningQueries,
  SaveFormTemplate,
  SubmitPrescreening,
} from "../modules/prescreening/application/prescreening-use-cases";
import {
  PlatformQueries,
  PlanUsage,
  RejectLenderApplication,
  ResetAccountPassword,
  SetLenderPlan,
  SetLenderStatus,
  SubmitLenderApplication,
  VerifyLenderApplication,
} from "../modules/platform/application/platform-use-cases";
import { PostgresPlatformRepository } from "../modules/platform/infrastructure/postgres/postgres-platform-repository";
import {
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
import { PostgresMarketplaceRepository } from "../modules/marketplace/infrastructure/postgres/postgres-marketplace-repository";
import { GetDashboard } from "../modules/reporting/application/get-dashboard";
import type { Clock, InstantClock } from "../shared/application/ports";
import type { FieldCipher } from "../shared/infrastructure/crypto/field-cipher";
import { ApplicantIdentities, DefaultAlerts, TrustRanking } from "../modules/trust/application/trust-use-cases";
import { CipherNationalIdProtector, PostgresTrustRepository } from "../modules/trust/infrastructure/postgres/postgres-trust-repository";
import { RandomVerificationCodes } from "../shared/infrastructure/crypto/random-verification-codes";
import { PostgresDatabase } from "../shared/infrastructure/postgres/postgres-database";
import { UuidV7Generator } from "../shared/infrastructure/postgres/uuid";
import { SystemClock } from "../shared/infrastructure/system-clock";
import type { Services } from "./services";

export class SystemInstantClock implements InstantClock {
  now(): Date {
    return new Date();
  }
}

/** Arma el sistema real: todo contra PostgreSQL, con la hora y las llaves reales. */
export function composePostgresServices(
  pool: Pool,
  cipher: FieldCipher,
  /** `clock`: solo para cargar datos con fechas pasadas (el escenario de ejemplo); en producción siempre es el reloj real. */
  options: { hasher?: PasswordHasher; clock?: Clock; mailer?: Mailer; publicBaseUrl?: string } = {},
): Services {
  const database = new PostgresDatabase(pool, cipher);
  const unitOfWork = database.unitOfWork();
  const repositories = database.repositories();
  const clock = options.clock ?? new SystemClock();
  const instants = new SystemInstantClock();
  const ids = new UuidV7Generator();
  const legalCap = new PostgresLegalCapProvider(pool);
  const users = new PostgresUserRepository(pool);
  const sessions = new PostgresSessionRepository(pool);
  const hasher = options.hasher ?? new ScryptPasswordHasher();
  const audit = new PostgresAuditLog(pool);
  const platform = new PostgresPlatformRepository(pool);
  const mailer = options.mailer ?? NO_MAILER;
  const publicBaseUrl = options.publicBaseUrl ?? "http://localhost:3000";
  const accounts = new PostgresAccountEmailRepository(pool);
  // Cada aviso de la campana sale también por correo a quien lo tiene comprobado (si hay proveedor de correo).
  const market = withEmailCopies(new PostgresMarketplaceRepository(pool), { mailer, recipients: (userIds) => accounts.mailRecipients(userIds), publicBaseUrl });
  const certificates = new PaymentCertificates({
    repository: new PostgresCertificateRepository(pool),
    repositories,
    organizationName: async (organizationId) => (await repositories.organizations.findById(organizationId))?.name ?? "Prestamista",
    requests: market,
    audit,
    clock,
    instants,
    ids,
  });
  const emailDeps = { users, accounts, mailer, ids, instants, clock, audit, publicBaseUrl };
  const twoFactor = new PostgresTwoFactorRepository(pool, cipher);
  const twoFactorDeps = { users, sessions, twoFactor, ids, instants, clock, audit };
  const billing = new PostgresBillingRepository(pool);
  const notifier = { notify: (items: Array<{ userId: string; kind: string; title: string; body?: string | null; link?: string | null }>, at: Date) => market.addNotifications(items, at) };
  const billingAdmin = new BillingAdmin({ repository: billing, notifier, clock, instants, ids, audit });
  const createUser = new CreateUser({ users, hasher, ids });
  const createBorrower = new CreateBorrower({ unitOfWork, clock, ids });
  const borrowerQueries = new BorrowerQueries({ repositories });
  const loanRequests = new LoanRequests({ unitOfWork, clock, ids });
  const loanQueries = new LoanQueries({ repositories, clock });
  const registerPayment = new RegisterPayment({ unitOfWork, clock, ids, verificationCodes: new RandomVerificationCodes() });
  // Red de confianza: la huella del DNI usa la MISMA llave que los clientes de todos los negocios.
  const trust = new PostgresTrustRepository(pool, cipher);
  const brandingRepository = new PostgresBrandingRepository(pool);
  const businessProfiles = new BusinessProfiles({ repository: new PostgresBusinessProfileRepository(pool), branding: brandingRepository, notifier: market, audit, clock, instants });
  const trustDeps = { repository: trust, protector: new CipherNationalIdProtector(cipher), notifier: market, audit, clock, instants, ids };
  const defaultAlerts = new DefaultAlerts(trustDeps);
  const applicantIdentities = new ApplicantIdentities({ ...trustDeps, alerts: defaultAlerts });
  const trustRanking = new TrustRanking({ repository: trust, instants });
  const approveLoan = new ApproveLoan({ unitOfWork, clock, ids, legalCap, plans: platform });

  return {
    clock: instants,
    login: new Login({ users, sessions, hasher, clock: instants, ids, organizationGate: platform, organizationDirectory: platform, twoFactor }),
    logout: new Logout({ sessions, clock: instants }),
    authenticate: new AuthenticateSession({ users, sessions, clock: instants, organizationGate: platform, twoFactor, modules: businessProfiles }),
    createUser: new CreateUser({ users, hasher, ids }),
    createStaffUser: new CreateStaffUser({ createUser: new CreateUser({ users, hasher, ids }), users, plans: platform }),
    changePassword: new ChangePassword({ users, sessions, hasher, clock: instants }),
    resetUserPassword: new ResetUserPassword({ users, sessions, hasher, unitOfWork, clock, instants }),
    createPortalAccess: new CreatePortalAccess({ users, hasher, ids, unitOfWork, clock }),
    passwordRecovery: new PasswordRecovery({ ...emailDeps, sessions, hasher }),
    emailAccount: new EmailAccount(emailDeps),
    mailEnabled: mailer.enabled,
    completeTwoFactorLogin: new CompleteTwoFactorLogin({ ...twoFactorDeps, organizationGate: platform }),
    twoFactorAccount: new TwoFactorAccount({ ...twoFactorDeps, hasher, enforced: true }),
    resetTwoFactor: new ResetTwoFactor(twoFactorDeps),
    twoFactor,
    users,
    certificates,
    apiKeys: new ApiKeys({ repository: new PostgresApiKeyRepository(pool), organizationGate: platform, modules: businessProfiles, audit, clock, instants, ids }),
    branding: new Branding({ repository: brandingRepository, directory: platform, audit, clock, modules: businessProfiles }),
    businessProfiles,
    portfolio: new PortfolioAccess({ repositories }),
    assignPortfolio: new AssignPortfolio({ unitOfWork, users, clock }),
    reassignPortfolio: new ReassignPortfolio({ unitOfWork, users, clock }),
    collectorResults: new CollectorResults({ repositories, users, clock }),
    createBorrower: new CreateBorrower({ unitOfWork, clock, ids }),
    updateBorrower: new UpdateBorrower({ unitOfWork, clock }),
    borrowerQueries: new BorrowerQueries({ repositories }),
    simulateLoan: new SimulateLoan({ legalCap }),
    approveLoan,
    productCatalog: new ProductCatalog({ unitOfWork, clock, ids }),
    createInstallmentSale: new CreateInstallmentSale({ unitOfWork, approveLoan }),
    deliverSale: new DeliverSale({ unitOfWork, clock, ids }),
    stockKeeper: new StockKeeper({ unitOfWork, clock, ids }),
    catalogReport: new CatalogReport({ unitOfWork }),
    payrollQueries: new PayrollQueries({ unitOfWork, clock }),
    applyPayroll: new ApplyPayroll({ unitOfWork, clock, registerPayment }),
    disburseLoan: new DisburseLoan({ unitOfWork, clock }),
    writeOffLoan: new WriteOffLoan({ unitOfWork, clock }),
    cancellationQueries: new CancellationQueries({ unitOfWork, clock }),
    loanQueries: new LoanQueries({ repositories, clock }),
    contractQueries: new ContractQueries({ unitOfWork, clock, collectsByPayroll: async (organizationId) => (await businessProfiles.view(organizationId))?.modules.PAYROLL ?? false }),
    importPortfolio: new ImportPortfolio({ unitOfWork, clock, ids, plans: platform }),
    extendLoan: new ExtendLoan({ unitOfWork, clock }),
    earlySettlement: new EarlySettlement({ unitOfWork, clock, ids, verificationCodes: new RandomVerificationCodes() }),
    accountingQueries: new AccountingQueries({ repositories, clock }),
    recordCapitalMovement: new RecordCapitalMovement({ unitOfWork, clock }),
    registerPayment,
    logContact: new LogContact({ unitOfWork, clock, ids }),
    contactQueries: new ContactQueries({ repositories, clock }),
    exportData: new ExportData({ repositories, clock }),
    backupData: new BackupData({ repositories, clock }),
    paymentAccounts: new PaymentAccounts({ unitOfWork, clock, ids }),
    updateSettings: new UpdateSettings({ unitOfWork, clock }),
    settingsQueries: new SettingsQueries({ repositories }),
    loanRequests: new LoanRequests({ unitOfWork, clock, ids }),
    loanRequestQueries: new LoanRequestQueries({ repositories, clock }),
    riskQueries: new RiskQueries({ repositories, clock }),
    attachments: new Attachments({ unitOfWork, clock, ids }),
    attachmentQueries: new AttachmentQueries({ repositories }),
    interviewChecklist: new InterviewChecklist({ unitOfWork, clock }),
    borrowerReferences: new BorrowerReferences({ unitOfWork, clock, ids }),
    referenceQueries: new ReferenceQueries({ repositories }),
    guarantorService: new GuarantorService({ unitOfWork, clock, ids }),
    guarantorQueries: new GuarantorQueries({ repositories }),
    paymentAccountQueries: new PaymentAccountQueries({ repositories }),
    reportPayment: new ReportPayment({ unitOfWork, clock, ids }),
    paymentReportQueries: new PaymentReportQueries({ repositories }),
    bankReconciliation: new BankReconciliation({ repositories }),
    routeQueries: new RouteQueries({ repositories, clock }),
    paymentLocationQueries: new PaymentLocationQueries({ repositories }),
    decidePaymentReport: new DecidePaymentReport({ unitOfWork, clock, registerPayment }),
    reversePayment: new ReversePayment({ unitOfWork, clock, ids }),
    receiptQueries: new ReceiptQueries({ repositories }),
    accrueLateFees: new AccrueLateFees({ unitOfWork, clock }),
    getDashboard: new GetDashboard({ repositories, clock }),
    auditReader: {
      async recent(organizationId, limit) {
        return (await audit.recordsOf(organizationId)).slice(-limit).reverse();
      },
      page: (organizationId, limit, offset) => audit.page(organizationId, limit, offset),
      verify: (organizationId) => audit.verifyChain(organizationId),
    },
    organizations: repositories.organizations,
    submitLenderApplication: new SubmitLenderApplication({ repository: platform, clock, instants, ids }),
    platformQueries: new PlatformQueries({ repository: platform }),
    verifyLenderApplication: new VerifyLenderApplication({ repository: platform, hasher, clock, instants, ids, audit }),
    rejectLenderApplication: new RejectLenderApplication({ repository: platform, clock, audit }),
    setLenderStatus: new SetLenderStatus({ repository: platform, clock, audit }),
    resetAccountPassword: new ResetAccountPassword({ users, sessions, hasher, clock, instants, audit }),
    setLenderPlan: new SetLenderPlan({ repository: platform, clock, audit }),
    planUsage: new PlanUsage({ plans: platform, repositories, users }),
    setApplicantStatus: new SetApplicantStatus({ repository: market, users, sessions, clock, instants, audit }),
    exportApplicantData: new ExportApplicantData({ users, repository: market, instants }),
    deleteApplicantAccount: new DeleteApplicantAccount({ repository: market, users, sessions, hasher, clock, instants, audit, identities: applicantIdentities }),
    registerApplicant: new RegisterApplicant({ createUser, ids }),
    publishCreditRequest: new PublishCreditRequest({ repository: market, instants, ids, identities: applicantIdentities }),
    cancelCreditRequest: new CancelCreditRequest({ repository: market }),
    marketplaceQueries: new MarketplaceQueries({ repository: market, instants, certificates, identities: applicantIdentities, trustScores: (organizationIds) => trustRanking.scoresOf(organizationIds) }),
    submitOffer: new SubmitOffer({ repository: market, organizations: repositories.organizations, clock, instants, ids }),
    withdrawOffer: new WithdrawOffer({ repository: market }),
    reviseOffer: new ReviseOffer({ repository: market, organizations: repositories.organizations, clock, instants }),
    acceptOffer: new AcceptOffer({ repository: market, users, createBorrower, borrowerQueries, loanRequests, loanQueries, clock, instants, identities: applicantIdentities }),
    notifications: new Notifications({ repository: market }),
    billingAdmin,
    subscriptionNotices: new SubscriptionNotices({ notices: new PostgresNoticeRepository(pool), billing, billingAdmin, notifier, clock, instants, ids, audit }),
    mySubscription: new MySubscription({ repository: billing, plans: platform, clock }),
    marketMetrics: new MarketMetrics({ repository: market, instants }),
    marketCost: new MarketCost({ repository: market, clock, instants }),
    moderateCreditRequests: new ModerateCreditRequests({ repository: market, clock, instants, audit }),
    defaultAlerts,
    applicantIdentities,
    trustRanking,
    getPublicForm: new GetPublicForm({ repositories }),
    submitPrescreening: new SubmitPrescreening({ unitOfWork, clock, ids }),
    prescreeningQueries: new PrescreeningQueries({ repositories }),
    decideSubmission: new DecideSubmission({ unitOfWork, clock }),
    saveFormTemplate: new SaveFormTemplate({ unitOfWork, clock }),
    async checkHealth() {
      await pool.query("SELECT 1");
    },
  };
}
