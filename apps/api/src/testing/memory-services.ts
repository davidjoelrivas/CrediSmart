import { BillingAdmin, MySubscription } from "../modules/billing/application/billing-use-cases";
import { SubscriptionNotices } from "../modules/billing/application/notices";
import { InMemoryNoticeRepository } from "../modules/billing/infrastructure/memory/in-memory-notices";
import { InMemoryBillingRepository } from "../modules/billing/infrastructure/memory/in-memory-billing";
import { CreateStaffUser } from "../modules/identity/application/create-staff-user";
import { NO_PLAN_LIMITS, type PlanGate } from "../shared/application/plans";
import { ContractQueries } from "../modules/lending/application/contract-queries";
import {
  DecideSubmission,
  GetPublicForm,
  PrescreeningQueries,
  SaveFormTemplate,
  SubmitPrescreening,
} from "../modules/prescreening/application/prescreening-use-cases";
import { ExtendLoan } from "../modules/lending/application/extend-loan";
import { ImportPortfolio } from "../modules/lending/application/import-portfolio";
import { AccountingQueries, RecordCapitalMovement } from "../modules/accounting/application/accounting-use-cases";
import { EarlySettlement } from "../modules/collections/application/early-settlement";
import { ReceiptQueries } from "../modules/collections/application/receipt-queries";
import { ChangePassword, CreatePortalAccess, ResetUserPassword } from "../modules/identity/application/account-use-cases";
import { AuthenticateSession } from "../modules/identity/application/authenticate-session";
import { CreateUser } from "../modules/identity/application/create-user";
import { EmailAccount, PasswordRecovery } from "../modules/identity/application/email-account";
import { InMemoryAccountEmails } from "../modules/identity/infrastructure/memory/in-memory-account-emails";
import { withEmailCopies } from "../modules/marketplace/application/notification-mail";
import { NO_MAILER, type Mailer } from "../shared/application/mail";
import { Login } from "../modules/identity/application/login";
import { PaymentCertificates } from "../modules/certificates/application/certificates";
import { InMemoryCertificateRepository } from "../modules/certificates/infrastructure/memory/in-memory-certificates";
import { ApiKeys } from "../modules/integrations/application/api-keys";
import { InMemoryApiKeyRepository } from "../modules/integrations/infrastructure/memory/in-memory-api-keys";
import { Branding } from "../modules/organizations/application/branding";
import { InMemoryBrandingRepository } from "../modules/organizations/infrastructure/memory/in-memory-branding";
import { AssignPortfolio, CollectorResults, PortfolioAccess, ReassignPortfolio } from "../modules/borrowers/application/portfolio";
import { CompleteTwoFactorLogin, ResetTwoFactor, TwoFactorAccount } from "../modules/identity/application/two-factor";
import { InMemoryTwoFactor } from "../modules/identity/infrastructure/memory/in-memory-two-factor";
import { Logout } from "../modules/identity/application/logout";
import {
  InMemorySessionRepository,
  InMemoryUserRepository,
  ManualInstantClock,
  PlainPasswordHasher,
} from "../modules/identity/infrastructure/memory/in-memory-identity";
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
import { InMemoryPlatformRepository } from "../modules/platform/infrastructure/memory/in-memory-platform";
import {
  AcceptOffer,
  CancelCreditRequest,
  DeleteApplicantAccount,
  ExportApplicantData,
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
import { InMemoryMarketplaceRepository } from "../modules/marketplace/infrastructure/memory/in-memory-marketplace";
import type { Services } from "../http/services";
import { UuidV7Generator } from "../shared/infrastructure/postgres/uuid";
import { createHarness } from "./harness";

/** El sistema completo en memoria: sirve para probar la API HTTP en milisegundos y sin base de datos. */
export function createMemoryServices(options: { today?: string; aprCapBp?: number | null; requireFunds?: boolean; mailer?: Mailer; twoFactorEnforced?: boolean } = {}) {
  const ids = new UuidV7Generator();
  // El plan vive en la plataforma, que se crea después: se le pregunta a través de esta referencia.
  const planRef: { gate: PlanGate } = { gate: NO_PLAN_LIMITS };
  const harness = createHarness({ ...options, ids, plans: { planOf: (organizationId) => planRef.gate.planOf(organizationId) } });
  const users = new InMemoryUserRepository();
  const sessions = new InMemorySessionRepository();
  const instants = new ManualInstantClock();
  const hasher = new PlainPasswordHasher();
  const platform = new InMemoryPlatformRepository(users);
  planRef.gate = platform;
  const billing = new InMemoryBillingRepository(platform, users);
  const notifier = { notify: (items: Array<{ userId: string; kind: string; title: string; body?: string | null; link?: string | null }>, at: Date) => market.addNotifications(items, at) };
  const billingAdmin = new BillingAdmin({ repository: billing, notifier, clock: harness.clock, instants, ids, audit: harness.repositories.audit });
  const mailer = options.mailer ?? NO_MAILER;
  const publicBaseUrl = "http://localhost:3000";
  const accounts = new InMemoryAccountEmails(users);
  const market = withEmailCopies(
    new InMemoryMarketplaceRepository(platform, users, async (organizationId, id) => {
      const found = await harness.repositories.loanRequests.findById(organizationId, id);
      return found ? { status: found.status, decidedOn: found.decidedOn, note: found.decisionNote } : null;
    }),
    { mailer, recipients: (userIds) => accounts.mailRecipients(userIds), publicBaseUrl },
  );
  const emailDeps = { users, accounts, mailer, ids, instants, clock: harness.clock, audit: harness.repositories.audit, publicBaseUrl };
  const lenderName = async (organizationId: string) => (await platform.listOrganizations()).find((organization) => organization.id === organizationId)?.name ?? (await harness.repositories.organizations.findById(organizationId))?.name ?? "Prestamista";
  const certificates = new PaymentCertificates({ repository: new InMemoryCertificateRepository(), repositories: harness.repositories, organizationName: lenderName, requests: market, audit: harness.repositories.audit, clock: harness.clock, instants, ids });
  const apiKeyRepository = new InMemoryApiKeyRepository();
  const twoFactor = new InMemoryTwoFactor();
  const twoFactorDeps = { users, sessions, twoFactor, ids, instants, clock: harness.clock, audit: harness.repositories.audit };
  const createUser = new CreateUser({ users, hasher, ids });

  const services: Services = {
    clock: instants,
    login: new Login({ users, sessions, hasher, clock: instants, ids, organizationGate: platform, organizationDirectory: platform, twoFactor }),
    logout: new Logout({ sessions, clock: instants }),
    // Las pruebas rápidas no obligan a nadie a tener dos pasos (salvo las que lo piden); la verificación real sí lo exige.
    authenticate: new AuthenticateSession({ users, sessions, clock: instants, organizationGate: platform, ...(options.twoFactorEnforced ? { twoFactor } : {}) }),
    createUser: new CreateUser({ users, hasher, ids }),
    createStaffUser: new CreateStaffUser({ createUser: new CreateUser({ users, hasher, ids }), users, plans: platform }),
    changePassword: new ChangePassword({ users, sessions, hasher, clock: instants }),
    resetUserPassword: new ResetUserPassword({ users, sessions, hasher, unitOfWork: harness.unitOfWork, clock: harness.clock, instants }),
    createPortalAccess: new CreatePortalAccess({ users, hasher, ids, unitOfWork: harness.unitOfWork, clock: harness.clock }),
    passwordRecovery: new PasswordRecovery({ ...emailDeps, sessions, hasher }),
    emailAccount: new EmailAccount(emailDeps),
    completeTwoFactorLogin: new CompleteTwoFactorLogin({ ...twoFactorDeps, organizationGate: platform }),
    twoFactorAccount: new TwoFactorAccount({ ...twoFactorDeps, hasher, enforced: options.twoFactorEnforced ?? false }),
    resetTwoFactor: new ResetTwoFactor(twoFactorDeps),
    twoFactor,
    mailEnabled: mailer.enabled,
    users,
    certificates,
    apiKeys: new ApiKeys({ repository: apiKeyRepository, organizationGate: platform, audit: harness.repositories.audit, clock: harness.clock, instants, ids }),
    branding: new Branding({ repository: new InMemoryBrandingRepository(async (organizationId) => (await platform.listOrganizations()).find((organization) => organization.id === organizationId)?.name ?? (await harness.repositories.organizations.findById(organizationId))?.name ?? null), directory: platform, audit: harness.repositories.audit, clock: harness.clock }),
    portfolio: new PortfolioAccess({ repositories: harness.repositories }),
    assignPortfolio: new AssignPortfolio({ unitOfWork: harness.unitOfWork, users, clock: harness.clock }),
    reassignPortfolio: new ReassignPortfolio({ unitOfWork: harness.unitOfWork, users, clock: harness.clock }),
    collectorResults: new CollectorResults({ repositories: harness.repositories, users, clock: harness.clock }),
    createBorrower: harness.createBorrower,
    updateBorrower: harness.updateBorrower,
    borrowerQueries: harness.borrowerQueries,
    simulateLoan: harness.simulateLoan,
    approveLoan: harness.approveLoan,
    disburseLoan: harness.disburseLoan,
    writeOffLoan: harness.writeOffLoan,
    cancellationQueries: harness.cancellationQueries,
    loanQueries: harness.loanQueries,
    contractQueries: new ContractQueries({ unitOfWork: harness.unitOfWork, clock: harness.clock }),
    importPortfolio: harness.importPortfolio,
    extendLoan: harness.extendLoan,
    earlySettlement: harness.earlySettlement,
    logContact: harness.logContact,
    contactQueries: harness.contactQueries,
    exportData: harness.exportData,
    backupData: harness.backupData,
    paymentAccounts: harness.paymentAccounts,
    updateSettings: harness.updateSettings,
    settingsQueries: harness.settingsQueries,
    loanRequests: harness.loanRequests,
    loanRequestQueries: harness.loanRequestQueries,
    riskQueries: harness.riskQueries,
    bankReconciliation: harness.bankReconciliation,
    routeQueries: harness.routeQueries,
    paymentLocationQueries: harness.paymentLocationQueries,
    attachments: harness.attachments,
    attachmentQueries: harness.attachmentQueries,
    interviewChecklist: harness.interviewChecklist,
    borrowerReferences: harness.borrowerReferences,
    referenceQueries: harness.referenceQueries,
    guarantorService: harness.guarantorService,
    guarantorQueries: harness.guarantorQueries,
    paymentAccountQueries: harness.paymentAccountQueries,
    reportPayment: harness.reportPayment,
    paymentReportQueries: harness.paymentReportQueries,
    decidePaymentReport: harness.decidePaymentReport,
    accountingQueries: new AccountingQueries({ repositories: harness.repositories, clock: harness.clock }),
    recordCapitalMovement: new RecordCapitalMovement({ unitOfWork: harness.unitOfWork, clock: harness.clock }),
    registerPayment: harness.registerPayment,
    reversePayment: harness.reversePayment,
    receiptQueries: new ReceiptQueries({ repositories: harness.repositories }),
    accrueLateFees: harness.accrueLateFees,
    getDashboard: harness.getDashboard,
    auditReader: {
      recent: async (organizationId, limit) =>
        (await harness.repositories.audit.recordsOf(organizationId)).slice(-limit).reverse(),
      page: (organizationId, limit, offset) => harness.repositories.audit.page(organizationId, limit, offset),
      verify: async () => ({ valid: true }),
    },
    organizations: harness.repositories.organizations,
    submitLenderApplication: new SubmitLenderApplication({ repository: platform, clock: harness.clock, instants, ids }),
    platformQueries: new PlatformQueries({ repository: platform }),
    verifyLenderApplication: new VerifyLenderApplication({ repository: platform, hasher, clock: harness.clock, instants, ids, audit: harness.repositories.audit }),
    rejectLenderApplication: new RejectLenderApplication({ repository: platform, clock: harness.clock, audit: harness.repositories.audit }),
    setLenderStatus: new SetLenderStatus({ repository: platform, clock: harness.clock, audit: harness.repositories.audit }),
    resetAccountPassword: new ResetAccountPassword({ users, sessions, hasher, clock: harness.clock, instants, audit: harness.repositories.audit }),
    setLenderPlan: new SetLenderPlan({ repository: platform, clock: harness.clock, audit: harness.repositories.audit }),
    planUsage: new PlanUsage({ plans: platform, repositories: harness.repositories, users }),
    setApplicantStatus: new SetApplicantStatus({ repository: market, users, sessions, clock: harness.clock, instants, audit: harness.repositories.audit }),
    exportApplicantData: new ExportApplicantData({ users, repository: market, instants }),
    deleteApplicantAccount: new DeleteApplicantAccount({ repository: market, users, sessions, hasher, clock: harness.clock, instants, audit: harness.repositories.audit }),
    registerApplicant: new RegisterApplicant({ createUser, ids }),
    publishCreditRequest: new PublishCreditRequest({ repository: market, instants, ids }),
    cancelCreditRequest: new CancelCreditRequest({ repository: market }),
    marketplaceQueries: new MarketplaceQueries({ repository: market, instants, certificates }),
    submitOffer: new SubmitOffer({ repository: market, organizations: harness.repositories.organizations, clock: harness.clock, instants, ids }),
    withdrawOffer: new WithdrawOffer({ repository: market }),
    reviseOffer: new ReviseOffer({ repository: market, organizations: harness.repositories.organizations, clock: harness.clock, instants }),
    acceptOffer: new AcceptOffer({ repository: market, users, createBorrower: harness.createBorrower, borrowerQueries: harness.borrowerQueries, loanRequests: harness.loanRequests, loanQueries: harness.loanQueries, clock: harness.clock, instants }),
    notifications: new Notifications({ repository: market }),
    billingAdmin,
    subscriptionNotices: new SubscriptionNotices({ notices: new InMemoryNoticeRepository(billing, users), billing, billingAdmin, notifier, clock: harness.clock, instants, ids, audit: harness.repositories.audit }),
    mySubscription: new MySubscription({ repository: billing, plans: platform, clock: harness.clock }),
    marketMetrics: new MarketMetrics({ repository: market, instants }),
    moderateCreditRequests: new ModerateCreditRequests({ repository: market, clock: harness.clock, instants, audit: harness.repositories.audit }),
    getPublicForm: new GetPublicForm({ repositories: harness.repositories }),
    submitPrescreening: new SubmitPrescreening({ unitOfWork: harness.unitOfWork, clock: harness.clock, ids }),
    prescreeningQueries: new PrescreeningQueries({ repositories: harness.repositories }),
    decideSubmission: new DecideSubmission({ unitOfWork: harness.unitOfWork, clock: harness.clock }),
    saveFormTemplate: new SaveFormTemplate({ unitOfWork: harness.unitOfWork, clock: harness.clock }),
    checkHealth: async () => undefined,
  };
  return { services, harness, users, sessions, instants, platform, market, billing, accounts, twoFactor, apiKeyRepository };
}
