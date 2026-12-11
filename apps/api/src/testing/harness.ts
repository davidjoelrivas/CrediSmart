import type { PlanGate } from "../shared/application/plans";
import { Money, type LoanTerms } from "@app/domain";
import type { VerificationCodeGenerator } from "../modules/collections/application/ports";
import { EarlySettlement } from "../modules/collections/application/early-settlement";
import { ContactQueries, LogContact } from "../modules/collections/application/contact-log";
import { PaymentAccountQueries, PaymentAccounts } from "../modules/organizations/application/payment-accounts";
import { BorrowerReferences, ReferenceQueries } from "../modules/borrowers/application/references";
import { GuarantorQueries, GuarantorService } from "../modules/lending/application/guarantor";
import { InterviewChecklist } from "../modules/prescreening/application/interview-checklist";
import { AttachmentQueries, Attachments } from "../modules/documents/application/attachments";
import { BackupData } from "../modules/reporting/application/backup-data";
import { LoanRequestQueries, LoanRequests } from "../modules/lending/application/loan-requests";
import { RiskQueries } from "../modules/lending/application/risk-queries";
import { SettingsQueries, UpdateSettings } from "../modules/organizations/application/settings";
import { WriteOffLoan } from "../modules/lending/application/write-off-loan";
import { CancellationQueries } from "../modules/lending/application/cancellation-queries";
import { ExportData } from "../modules/reporting/application/export-data";
import { DecidePaymentReport, PaymentReportQueries, ReportPayment } from "../modules/collections/application/payment-reports";
import { BankReconciliation } from "../modules/collections/application/reconciliation";
import { PaymentLocationQueries, RouteQueries } from "../modules/collections/application/route-and-locations";
import { RegisterPayment } from "../modules/collections/application/register-payment";
import { ReversePayment } from "../modules/collections/application/reverse-payment";
import {
  BorrowerQueries,
  CreateBorrower,
  UpdateBorrower,
} from "../modules/borrowers/application/borrower-use-cases";
import { GetDashboard } from "../modules/reporting/application/get-dashboard";
import { AccountingQueries, RecordCapitalMovement } from "../modules/accounting/application/accounting-use-cases";
import { ExtendLoan } from "../modules/lending/application/extend-loan";
import { ImportPortfolio } from "../modules/lending/application/import-portfolio";
import { LoanQueries } from "../modules/lending/application/loan-queries";
import { AccrueLateFees } from "../modules/lending/application/accrue-late-fees";
import { ApproveLoan } from "../modules/lending/application/approve-loan";
import { DisburseLoan } from "../modules/lending/application/disburse-loan";
import { SimulateLoan } from "../modules/lending/application/simulate-loan";
import type { IdGenerator, RequestContext } from "../shared/application/ports";
import {
  FixedClock,
  InMemoryDatabase,
  InMemoryUnitOfWork,
  SequentialIds,
  SequentialVerificationCodes,
  StaticLegalCap,
} from "../shared/infrastructure/memory/in-memory-database";

/** Arma los casos de uso con adaptadores en memoria para probarlos sin base de datos. */
export function createHarness(
  options: {
    aprCapBp?: number | null;
    today?: string;
    verificationCodes?: VerificationCodeGenerator;
    ids?: IdGenerator;
    /** Si es falso, no se precargan los clientes de prueba (útil para probar el registro de clientes). */
    seedBorrowers?: boolean;
    /** Si es verdadero, desembolsar exige dinero en caja (como en producción). Por defecto, no, para no precargar capital en cada prueba. */
    requireFunds?: boolean;
    /** Si se indica, manda sobre `requireFunds` solo para crear préstamos y pedidos (aprobar). Sirve para probar el desembolso sin capital previo. */
    requireFundsOnApproval?: boolean;
    /** El plan del prestamista (límites de préstamos abiertos). Por defecto, sin límites. */
    plans?: PlanGate;
  } = {},
) {
  const database = new InMemoryDatabase();
  // Clientes de prueba que ya existen en las organizaciones que usan los tests.
  for (const organizationId of options.seedBorrowers === false ? [] : ["org-1", "org-2"]) {
    for (const id of ["b-1", "borrower-1"]) {
      database.state.borrowers.set(`${organizationId}:${id}`, {
        id,
        organizationId,
        fullName: "Cliente de prueba",
        nationalId: "0000000000000",
        phone: null,
        address: null,
        status: "ACTIVE",
        privacyConsentOn: "2026-01-01",
        employeeCode: null,
        collectorId: null,
        createdOn: "2026-01-01",
      });
    }
  }
  const clock = new FixedClock(options.today ?? "2026-12-01");
  const unitOfWork = new InMemoryUnitOfWork(database);
  const ids = options.ids ?? new SequentialIds("loan");
  const legalCap = new StaticLegalCap(options.aprCapBp ?? null, database);
  const verificationCodes = options.verificationCodes ?? new SequentialVerificationCodes();

  const registerPayment = new RegisterPayment({ unitOfWork, clock, ids, verificationCodes });

  return {
    database,
    clock,
    unitOfWork,
    repositories: database.repositories(),
    simulateLoan: new SimulateLoan({ legalCap }),
    approveLoan: new ApproveLoan({ unitOfWork, clock, ids, legalCap, requireFunds: options.requireFundsOnApproval ?? options.requireFunds ?? false, plans: options.plans }),
    disburseLoan: new DisburseLoan({ unitOfWork, clock, requireFunds: options.requireFunds ?? false }),
    writeOffLoan: new WriteOffLoan({ unitOfWork, clock }),
    cancellationQueries: new CancellationQueries({ unitOfWork, clock }),
    createBorrower: new CreateBorrower({ unitOfWork, clock, ids }),
    updateBorrower: new UpdateBorrower({ unitOfWork, clock }),
    borrowerQueries: new BorrowerQueries({ repositories: database.repositories() }),
    getDashboard: new GetDashboard({ repositories: database.repositories(), clock }),
    loanQueries: new LoanQueries({ repositories: database.repositories(), clock }),
    importPortfolio: new ImportPortfolio({ unitOfWork, clock, ids, plans: options.plans }),
    extendLoan: new ExtendLoan({ unitOfWork, clock }),
    earlySettlement: new EarlySettlement({ unitOfWork, clock, ids, verificationCodes }),
    accountingQueries: new AccountingQueries({ repositories: database.repositories(), clock }),
    recordCapitalMovement: new RecordCapitalMovement({ unitOfWork, clock }),
    accrueLateFees: new AccrueLateFees({ unitOfWork, clock }),
    registerPayment,
    reversePayment: new ReversePayment({ unitOfWork, clock, ids }),
    logContact: new LogContact({ unitOfWork, clock, ids }),
    contactQueries: new ContactQueries({ repositories: database.repositories(), clock }),
    exportData: new ExportData({ repositories: database.repositories(), clock }),
    backupData: new BackupData({ repositories: database.repositories(), clock }),
    paymentAccounts: new PaymentAccounts({ unitOfWork, clock, ids }),
    updateSettings: new UpdateSettings({ unitOfWork, clock }),
    settingsQueries: new SettingsQueries({ repositories: database.repositories() }),
    loanRequests: new LoanRequests({ unitOfWork, clock, ids, requireFunds: options.requireFundsOnApproval ?? options.requireFunds ?? false }),
    loanRequestQueries: new LoanRequestQueries({ repositories: database.repositories(), clock }),
    riskQueries: new RiskQueries({ repositories: database.repositories(), clock }),
    attachments: new Attachments({ unitOfWork, clock, ids }),
    attachmentQueries: new AttachmentQueries({ repositories: database.repositories() }),
    interviewChecklist: new InterviewChecklist({ unitOfWork, clock }),
    borrowerReferences: new BorrowerReferences({ unitOfWork, clock, ids }),
    referenceQueries: new ReferenceQueries({ repositories: database.repositories() }),
    guarantorService: new GuarantorService({ unitOfWork, clock, ids }),
    guarantorQueries: new GuarantorQueries({ repositories: database.repositories() }),
    paymentAccountQueries: new PaymentAccountQueries({ repositories: database.repositories() }),
    reportPayment: new ReportPayment({ unitOfWork, clock, ids }),
    paymentReportQueries: new PaymentReportQueries({ repositories: database.repositories() }),
    bankReconciliation: new BankReconciliation({ repositories: database.repositories() }),
    routeQueries: new RouteQueries({ repositories: database.repositories(), clock }),
    paymentLocationQueries: new PaymentLocationQueries({ repositories: database.repositories() }),
    decidePaymentReport: new DecidePaymentReport({ unitOfWork, clock, registerPayment }),
  };
}

export const contextOf = (organizationId = "org-1", actorId = "owner-1"): RequestContext => ({
  organizationId,
  actorId,
});

/** L 10,000 al 5 % mensual en 4 cuotas quincenales con interés fijo. */
export function standardTerms(overrides: Partial<LoanTerms> = {}): LoanTerms {
  return {
    principal: Money.fromLempiras("10000"),
    rateBp: 500,
    ratePeriod: "MONTHLY",
    paymentFrequency: "BIWEEKLY",
    installments: 4,
    startDate: "2026-12-01",
    ...overrides,
  };
}
