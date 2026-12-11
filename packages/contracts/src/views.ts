/**
 * Lo que la API devuelve. Todo el dinero va en centavos enteros y las fechas como AAAA-MM-DD:
 * la pantalla decide cómo mostrarlos. La API y la web importan estos tipos del mismo lugar.
 */

export type LoanStatusName = "PENDING_SIGNATURE" | "ACTIVE" | "PAID_OFF" | "WRITTEN_OFF" | "CANCELLED";
export type InstallmentStatusName = "PENDING" | "PARTIAL" | "PAID";

export type LateFeeView =
  | { type: "NONE" }
  | { type: "PERCENT_OF_OVERDUE"; rateBp: number }
  | { type: "FIXED_PER_DAY"; amountCents: number }
  | { type: "PERCENT_PER_DAY"; rateBp: number };

// ---------- Clientes ----------

export interface BorrowerView {
  id: string;
  fullName: string;
  nationalIdMasked: string;
  phone: string | null;
  address: string | null;
  status: "ACTIVE" | "INACTIVE" | "BLOCKED";
  privacyConsentOn: string | null;
  createdOn: string;
  /** El cobrador a cargo de este cliente; null = sin cobrador (solo lo ve el dueño). */
  collectorId: string | null;
  /** Código de empleado (empresas que prestan a sus colaboradores). */
  employeeCode: string | null;
}

// ---------- Préstamos ----------

export interface LoanSummaryView {
  id: string;
  code: string;
  borrowerId: string;
  borrowerName: string;
  status: LoanStatusName;
  principalCents: number;
  aprBp: number;
  installments: number;
  /** Lo que falta por pagar (capital, interés y mora devengada). */
  outstandingCents: number;
  nextDueDate: string | null;
  nextDueCents: number;
  daysOverdue: number;
  approvedOn: string;
  disbursedOn: string | null;
}

export interface InstallmentView {
  number: number;
  dueDate: string;
  status: InstallmentStatusName;
  principalDueCents: number;
  interestDueCents: number;
  lateFeeDueCents: number;
  paidCents: number;
  outstandingCents: number;
  isOverdue: boolean;
}

export interface PaymentView {
  id: string;
  amountCents: number;
  method: string;
  reference: string | null;
  receivedOn: string;
  isReversal: boolean;
  reversesPaymentId: string | null;
  reversalReason: string | null;
  reversed: boolean;
  receiptFolio: string | null;
  verificationCode: string | null;
}

export interface LoanDetailView extends LoanSummaryView {
  terms: {
    rateBp: number;
    ratePeriod: string;
    paymentFrequency: string;
    interestMethod: string;
    startDate: string;
  };
  lateFee: { config: LateFeeView; graceDays: number; description: string };
  aprCapOverrideReason: string | null;
  installmentsDetail: InstallmentView[];
  payments: PaymentView[];
  /** Si es una venta a plazos de un artículo del catálogo; null si es un préstamo de dinero. */
  sale: InstallmentSaleView | null;
}

// ---------- Catálogo y venta a plazos ----------

export interface ProductView {
  id: string;
  name: string;
  sku: string | null;
  priceCents: number;
  active: boolean;
  /** Cuántas veces se ha vendido a plazos. */
  salesCount: number;
  /** Lo que le cuesta al negocio; null = no lo sabe. */
  costCents: number | null;
  /** ¿Lleva existencias? Si no, se puede vender sin límite. */
  trackStock: boolean;
  /** Lo que hay en bodega. Solo significa algo si lleva existencias. */
  stockUnits: number;
  /** Lo que se puede vender hoy: bodega menos lo vendido que falta entregar. null si no lleva existencias. */
  availableUnits: number | null;
  /** Ventas ya registradas que todavía no se entregan. */
  pendingDeliveries: number;
}

export interface StockMovementView {
  id: string;
  productId: string;
  kind: "RECEIPT" | "SALE" | "ADJUSTMENT";
  /** Con signo: una entrada suma, una venta resta. */
  units: number;
  /** Código del crédito cuando es una venta entregada. */
  loanCode: string | null;
  note: string | null;
  occurredOn: string;
}

/** Una línea del reporte de costo y margen: un artículo con lo vendido y entregado. */
export interface CatalogReportLineView {
  productId: string;
  name: string;
  sku: string | null;
  unitsSold: number;
  revenueCents: number;
  /** Costo de lo vendido, solo de las unidades con costo conocido. */
  costCents: number;
  unitsWithoutCost: number;
  marginCents: number;
  marginBp: number | null;
  trackStock: boolean;
  stockUnits: number;
  /** Lo que vale lo que hay en bodega al costo; null si no lleva existencias o no se sabe el costo. */
  stockValueCents: number | null;
}

export interface CatalogReportView {
  lines: CatalogReportLineView[];
  totals: { unitsSold: number; revenueCents: number; costCents: number; unitsWithoutCost: number; marginCents: number; marginBp: number | null; stockValueCents: number };
}

export interface InstallmentSaleView {
  productId: string;
  /** Nombre del artículo tal como se vendió (aunque después cambie en el catálogo). */
  itemName: string;
  priceCents: number;
  downPaymentCents: number;
  financedCents: number;
  /** Fecha de entrega; null mientras no se entrega. */
  deliveredOn: string | null;
  downPaymentMethod: string | null;
}

// ---------- Planilla de deducciones ----------

/** Una línea de la planilla: lo que se le deduce a un colaborador por un crédito. */
export interface PayrollRowView {
  loanId: string;
  loanCode: string;
  borrowerId: string;
  borrowerName: string;
  employeeCode: string | null;
  /** Números de las cuotas que vencen hasta la fecha de pago y siguen pendientes. */
  installments: number[];
  principalCents: number;
  interestCents: number;
  lateFeeCents: number;
  amountCents: number;
  /** Ya se aplicó en la planilla de esa fecha (no se vuelve a cobrar). */
  applied: boolean;
  /** El recibo del pago de planilla, si ya se aplicó. */
  receiptFolio: string | null;
}

export interface PayrollPreviewView {
  payDate: string;
  rows: PayrollRowView[];
  /** Lo que falta aplicar en esa fecha. */
  pendingCount: number;
  pendingCents: number;
  /** Lo ya aplicado en esa fecha. */
  appliedCount: number;
  appliedCents: number;
  /** Se puede aplicar solo si la fecha de pago ya llegó. */
  canApply: boolean;
}

export interface PayrollApplyResultView {
  payDate: string;
  /** Pagos registrados ahora (cada uno con su recibo). */
  applied: number;
  appliedCents: number;
  /** Los que ya estaban aplicados en esa fecha y no se tocaron. */
  alreadyApplied: number;
}

/** Una planilla ya aplicada (historial). */
export interface PayrollRunView {
  payDate: string;
  count: number;
  totalCents: number;
  /** Cuándo se aplicó por última vez algo de esa fecha. */
  lastAppliedAt: string;
}

export interface SimulationView {
  schedule: Array<{
    number: number;
    dueDate: string;
    principalCents: number;
    interestCents: number;
    totalCents: number;
  }>;
  totalInterestCents: number;
  totalToPayCents: number;
  aprBp: number;
  aprCapBp: number | null;
  exceedsAprCap: boolean;
}

// ---------- Tablero ----------

export interface OverdueLoanView {
  loanId: string;
  loanCode: string;
  borrowerId: string;
  borrowerName: string;
  daysOverdue: number;
  overdueCents: number;
}

export interface UpcomingInstallmentView {
  loanId: string;
  loanCode: string;
  borrowerName: string;
  installmentNumber: number;
  dueDate: string;
  amountCents: number;
}

export interface RecentPaymentView {
  paymentId: string;
  loanCode: string;
  borrowerName: string;
  amountCents: number;
  method: string;
  receivedOn: string;
  isReversal: boolean;
}

export interface DashboardView {
  asOf: string;
  capital: { cashCents: number; portfolioCents: number; totalCents: number };
  income: {
    interestCents: number;
    lateFeeCents: number;
    netIncomeCents: number;
    collectedThisMonthCents: number;
  };
  loans: { active: number; pendingSignature: number; paidOff: number; total: number };
  risk: {
    outstandingPrincipalCents: number;
    overdueLoans: number;
    overdueAmountCents: number;
    /** Cartera en riesgo (más de 7 / 30 días de atraso) en puntos base. */
    par7Bp: number;
    par30Bp: number;
  };
  /** Qué tan repartido o concentrado está el dinero, y cuánto aguanta la caja. */
  exposure: {
    /** El cliente con más capital pendiente de cobro, o null si no hay préstamos activos. */
    largestBorrowerName: string | null;
    largestBorrowerCents: number;
    /** Esa mayor exposición como parte del capital total, en puntos base. */
    concentrationBp: number;
    /** Cuántos días de desembolsos (al ritmo de los últimos 90 días) cubre la caja; null si no hubo desembolsos recientes. */
    liquidityDays: number | null;
  };
  /** Avisos cuando se pasan los límites que configuró el dueño. Vacío si no hay límites o todo está en orden. */
  alerts: DashboardAlertView[];
  topOverdue: OverdueLoanView[];
  upcoming: UpcomingInstallmentView[];
  recentPayments: RecentPaymentView[];
}

// ---------- Recibos ----------

export interface ReceiptView {
  folio: string;
  issuedOn: string;
  verificationCode: string;
  organizationName: string;
  /** Datos legales del prestamista en una línea (RTN, permiso, dirección, teléfono); null si no los ha configurado. */
  organizationDetails: string | null;
  borrowerName: string;
  loanCode: string;
  amountCents: number;
  method: string;
  reference: string | null;
  receivedOn: string;
  allocation: { lateFeeCents: number; interestCents: number; principalCents: number };
  loanBalanceCents: number;
  voided: boolean;
}

export interface ReceiptVerification {
  valid: boolean;
  voided: boolean;
  folio: string;
  issuedOn: string;
  receivedOn: string;
  amountCents: number;
  organizationName: string;
  borrowerHint: string;
}

// ---------- Otros ----------

export interface PaymentResult {
  paymentId: string;
  replayed: boolean;
  receipt: { folio: number; verificationCode: string };
  loanStatus: LoanStatusName;
}

export interface AuditRecordView {
  actorId: string;
  action: string;
  entity: string;
  entityId: string;
  on: string;
  details: Record<string, string | number | boolean | null>;
}

export interface AuditResponse {
  records: AuditRecordView[];
  /** Qué tramo de la bitácora se devolvió y cuántos registros hay. */
  page?: { total: number; limit: number; offset: number };
  chainValid: boolean;
  brokenAtSequence: number | null;
}

export interface AccrualResult {
  asOf: string;
  loansChecked: number;
  loansUpdated: number;
  installmentsUpdated: number;
}

// ---------- Pagos reportados por el cliente ----------

export interface PaymentReportView {
  id: string;
  loanId: string;
  loanCode: string;
  borrowerName: string;
  amountCents: number;
  method: string;
  reference: string | null;
  paidOn: string;
  note: string | null;
  status: "PENDING" | "APPROVED" | "REJECTED";
  /** Motivo escrito por quien revisó (obligatorio si se rechazó). */
  decisionNote: string | null;
  decidedOn: string | null;
  createdOn: string;
  /** Id del comprobante (foto o PDF) que subió el cliente, si lo hizo. */
  voucherId: string | null;
}

// ---------- Contactos de cobranza y promesas de pago ----------

export type PromiseStatus = "PENDING" | "KEPT" | "BROKEN";

export interface ContactView {
  id: string;
  loanId: string;
  loanCode: string;
  borrowerName: string;
  channel: "CALL" | "WHATSAPP" | "VISIT" | "OTHER";
  outcome: "NO_ANSWER" | "SPOKE" | "PROMISED" | "REFUSED";
  note: string | null;
  promisedOn: string | null;
  promisedAmountCents: number | null;
  /** Solo en promesas: pendiente, cumplida (pagó lo prometido a tiempo) o incumplida. */
  promiseStatus: PromiseStatus | null;
  createdOn: string;
}

// ---------- Liquidación anticipada ----------

export interface SettlementQuoteView {
  loanId: string;
  loanCode: string;
  asOf: string;
  principalCents: number;
  overdueInterestCents: number;
  accruedInterestCents: number;
  lateFeeCents: number;
  /** Lo que hay que pagar hoy para cancelar el préstamo. */
  totalCents: number;
  /** Interés de cuotas futuras que se deja de cobrar. */
  waivedInterestCents: number;
}

// ---------- Contabilidad ----------

export interface AccountingReportView {
  from: string | null;
  to: string;
  /** Débitos = créditos en todo el libro hasta la fecha final. Debe ser siempre verdadero. */
  balanced: boolean;
  trialBalance: Array<{
    accountCode: string;
    accountName: string;
    type: "ASSET" | "LIABILITY" | "EQUITY" | "INCOME" | "EXPENSE";
    debitCents: number;
    creditCents: number;
  }>;
  incomeStatement: {
    interestCents: number;
    lateFeeCents: number;
    /** Precio de lo entregado en ventas a plazos (cuenta 4103). */
    installmentSalesCents: number;
    badDebtCents: number;
    operatingCents: number;
    netIncomeCents: number;
  };
  balanceSheet: {
    cashCents: number;
    bankCents: number;
    portfolioCents: number;
    totalAssetsCents: number;
    capitalCents: number;
    withdrawalsCents: number;
    retainedEarningsCents: number;
    totalEquityCents: number;
  };
  journal: Array<{
    date: string;
    description: string;
    lines: Array<{ accountCode: string; accountName: string; debitCents: number; creditCents: number }>;
  }>;
}

// ---------- Carga de cartera existente ----------

export interface ImportRowPreview {
  line: number;
  fullName: string;
  ok: boolean;
  errors: string[];
  borrowerExists: boolean;
  principalCents: number;
  paidCents: number;
  outstandingCents: number;
  outstandingPrincipalCents: number;
  status: "ACTIVE" | "PAID_OFF" | null;
  daysOverdue: number;
  nextDueDate: string | null;
}

export interface ImportPortfolioView {
  dryRun: boolean;
  imported: boolean;
  rows: ImportRowPreview[];
  totals: {
    loans: number;
    newBorrowers: number;
    outstandingPrincipalCents: number;
    outstandingCents: number;
    paidCents: number;
  };
}

// ---------- Precalificación ----------

export type PrescreeningOutcomeName = "APPLIES" | "REVIEW" | "NOT_APPLIES";
export type QuestionTypeName = "YES_NO" | "CHOICE" | "NUMBER" | "TEXT";

export interface QuestionView {
  key: string;
  text: string;
  type: QuestionTypeName;
  options?: string[];
}

/** Lo que ve quien llena la solicitud: solo las preguntas, nunca las reglas ni el puntaje. */
export interface PublicFormView {
  organizationName: string;
  version: number;
  questions: QuestionView[];
}

export interface SubmissionView {
  id: string;
  applicantName: string;
  phone: string;
  receivedOn: string;
  formVersion: number;
  outcome: PrescreeningOutcomeName;
  score: number;
  reasons: Array<{ questionKey: string; kind: "KNOCKOUT" | "SCORED"; reason: string; points: number }>;
  answers: Array<{ key: string; question: string; answer: string }>;
  status: "NEW" | "DECIDED";
  decision: "CONTINUE" | "DISCARD" | null;
  decisionNote: string | null;
  decidedOn: string | null;
  contradictsOutcome: boolean | null;
}

export interface PrescreeningFormView {
  /** Texto del enlace público, o null si la organización todavía no lo tiene. */
  slug: string | null;
  version: number;
  /** Verdadero mientras se usa la plantilla inicial y nadie la ha personalizado. */
  isDefault: boolean;
  definition: {
    questions: QuestionView[];
    rules: unknown[];
    thresholds: { appliesMin: number; reviewMin: number };
  };
}

export const PAYMENT_ACCOUNT_TYPES = ["SAVINGS", "CHECKING", "WALLET"] as const;
export type PaymentAccountTypeName = (typeof PAYMENT_ACCOUNT_TYPES)[number];

/** Cuenta donde el prestamista recibe pagos; el cliente la ve en su portal. */
export interface PaymentAccountView {
  id: string;
  bankName: string;
  holderName: string;
  accountNumber: string;
  accountType: PaymentAccountTypeName;
  active: boolean;
}

/** Persona que puede confirmar quién es el cliente. */
export interface BorrowerReferenceView {
  id: string;
  fullName: string;
  phone: string;
  relationship: string | null;
}

/** Fiador de un préstamo. El DNI siempre sale enmascarado. */
export interface GuarantorView {
  id: string;
  loanId: string;
  fullName: string;
  nationalIdMasked: string;
  phone: string;
  address: string | null;
  relationship: string | null;
}

/** Puntos que se confirman en la entrevista antes de decidir. Lista inicial: el prestamista puede ajustarla con su experiencia. */
export const INTERVIEW_ITEMS = [
  { key: "IDENTITY", label: "Vi su DNI original y coincide con la persona" },
  { key: "INCOME", label: "Confirmé de qué vive y cuánto gana" },
  { key: "ADDRESS", label: "Confirmé dónde vive o trabaja" },
  { key: "REFERENCES", label: "Llamé a sus referencias" },
  { key: "PURPOSE", label: "Sé para qué usará el dinero" },
  { key: "CAPACITY", label: "La cuota cabe en sus ingresos" },
  { key: "PRIVACY", label: "Aceptó el aviso de privacidad" },
] as const;
export type InterviewItemKey = (typeof INTERVIEW_ITEMS)[number]["key"];

export interface InterviewChecklistView {
  submissionId: string;
  items: Array<{ key: InterviewItemKey; label: string; checked: boolean }>;
  checkedCount: number;
  totalCount: number;
  updatedOn: string | null;
}

export const ATTACHMENT_KINDS = ["ID_FRONT", "ID_BACK", "PROOF_OF_ADDRESS", "OTHER", "SIGNED_CONTRACT", "VOUCHER"] as const;
export type AttachmentKindName = (typeof ATTACHMENT_KINDS)[number];

/** Archivo adjunto: nunca lleva el contenido, solo sus datos. El contenido se descarga por separado. */
export interface AttachmentView {
  id: string;
  kind: AttachmentKindName;
  filename: string;
  contentType: "application/pdf" | "image/jpeg" | "image/png";
  sizeBytes: number;
  uploadedOn: string;
}

// ---------- Capital disponible para prestar ----------

export interface LendingCapacityView {
  /** Caja y bancos. */
  cashCents: number;
  /** Ya prometido en préstamos aprobados que todavía no se entregan. */
  committedCents: number;
  /** Lo que realmente se puede prestar hoy (caja y bancos menos lo comprometido). */
  availableCents: number;
}

// ---------- Evaluación de riesgo explicable ----------

export interface RiskFactorView {
  code: string;
  effect: "GOOD" | "NEUTRAL" | "BAD";
  label: string;
  detail: string;
}

/**
 * Guía de riesgo de un cliente a partir de SU propio historial de pagos. No decide nada: la decisión siempre es de una persona.
 * `rules` trae los umbrales exactos que se usaron, para mostrarlos en pantalla.
 */
export interface RiskAssessmentView {
  level: "NO_HISTORY" | "LOW" | "MEDIUM" | "HIGH";
  levelLabel: string;
  factors: RiskFactorView[];
  stats: {
    dueInstallments: number;
    paidOnTime: number;
    paidLate: number;
    unpaidOverdue: number;
    currentDaysOverdue: number;
    worstDaysLate: number;
    activeLoans: number;
    paidOffLoans: number;
    writtenOffLoans: number;
  };
  rules: {
    minHistoryInstallments: number;
    onTimeGraceDays: number;
    mediumOverdueDays: number;
    highOverdueDays: number;
    mediumLatePercent: number;
    highLatePercent: number;
    manyActiveLoans: number;
  };
}

// ---------- Conciliación bancaria ----------

export type ReconciliationKind = "REGISTERED" | "REPORTED" | "UNEXPLAINED" | "AMBIGUOUS";

/** Un pago (registrado) o un aviso de pago, con lo necesario para reconocerlo. */
export interface ReconciliationTargetView {
  id: string;
  loanId: string;
  loanCode: string;
  borrowerName: string;
  amountCents: number;
  date: string;
  reference: string | null;
}

export interface ReconciliationLineView {
  row: number;
  date: string;
  description: string;
  amountCents: number;
  kind: ReconciliationKind;
  /** Por qué se emparejó, en español. */
  reasons: string[];
  /** Para REGISTERED es el pago; para REPORTED, el aviso de pago por aprobar. */
  target: ReconciliationTargetView | null;
  /** En una coincidencia dudosa, los avisos o pagos posibles. */
  candidates: Array<ReconciliationTargetView & { source: "REGISTERED" | "REPORTED" }>;
}

/** Resultado de comparar el estado de cuenta del banco con los pagos del sistema. No registra nada por sí solo. */
export interface ReconciliationView {
  periodFrom: string | null;
  periodTo: string | null;
  summary: {
    creditLines: number;
    creditCents: number;
    registered: number;
    reported: number;
    unexplained: number;
    unexplainedCents: number;
    ambiguous: number;
    missingInBank: number;
    debitsIgnored: number;
  };
  lines: ReconciliationLineView[];
  /** Pagos por transferencia o depósito de ese periodo que el banco no muestra. */
  missingInBank: ReconciliationTargetView[];
  skipped: Array<{ row: number; reason: string }>;
}

// ---------- Pedidos de préstamo hechos por el cliente ----------

export type LoanRequestStatusName = "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";

export interface LoanRequestView {
  id: string;
  borrowerId: string;
  borrowerName: string;
  borrowerPhone: string | null;
  amountCents: number;
  installments: number;
  paymentFrequency: "WEEKLY" | "BIWEEKLY" | "MONTHLY";
  purpose: string | null;
  status: LoanRequestStatusName;
  decisionNote: string | null;
  decidedOn: string | null;
  createdOn: string;
  /** Información para quien decide: cuántos préstamos activos tiene hoy el cliente y su mayor atraso en días. */
  activeLoans: number;
  maxDaysOverdue: number;
  /** Guía de riesgo para quien decide. Solo la ve el personal: el cliente recibe `null`. */
  risk: RiskAssessmentView | null;
}

// ---------- Configuración del negocio ----------

/** Valores con los que se abre el formulario de un préstamo nuevo. Cada préstamo conserva sus propias condiciones. */
export interface LoanDefaultsView {
  rateBp: number;
  ratePeriod: "WEEKLY" | "BIWEEKLY" | "MONTHLY";
  paymentFrequency: "WEEKLY" | "BIWEEKLY" | "MONTHLY";
  installments: number;
  interestMethod: "FLAT" | "DECLINING" | "INTEREST_ONLY";
  lateFee: { type: "NONE" } | { type: "PERCENT_OF_OVERDUE"; rateBp: number } | { type: "PERCENT_PER_DAY"; rateBp: number } | { type: "FIXED_PER_DAY"; amountCents: number };
  graceDays: number;
}

export interface SettingsView {
  name: string;
  rtn: string | null;
  permitNumber: string | null;
  address: string | null;
  phone: string | null;
  /** Tope legal de la tasa efectiva anual en puntos base (20 % = 2000), o null si no hay. */
  aprCapBp: number | null;
  loanDefaults: LoanDefaultsView | null;
  /** Límites para las alertas del tablero (cualquiera puede faltar), o null si no hay ninguno. */
  riskLimits: RiskLimitsView | null;
}

export interface RiskLimitsView {
  maxConcentrationBp: number | null;
  minLiquidityDays: number | null;
}

export interface DashboardAlertView {
  code: "CONCENTRATION" | "LIQUIDITY";
  level: "WARNING";
  title: string;
  detail: string;
}

/** Dónde se cobró un pago (solo lo ve el dueño). */
export interface PaymentLocationView {
  paymentId: string;
  latitude: number;
  longitude: number;
  accuracyM: number | null;
  receivedOn: string;
}

/** Una parada de la ruta del día del cobrador. */
export interface RouteStopView {
  loanId: string;
  loanCode: string;
  borrowerId: string;
  borrowerName: string;
  phone: string | null;
  address: string | null;
  /** Lo que ya venció y se debe hoy (cuotas vencidas o que vencen hoy). */
  dueNowCents: number;
  daysOverdue: number;
  /** Lo que se hizo hoy y lo último que prometió, para no insistir dos veces. */
  contactedToday: boolean;
  promisedOn: string | null;
  promisedAmountCents: number | null;
  /** Por qué va en este lugar de la ruta. */
  reason: "PROMISED_TODAY" | "OVERDUE" | "DUE_TODAY";
}

// ---------- Cartera de los cobradores ----------

/** Lo que logra la cartera de un cobrador (o la de «Sin cobrador», con `collectorId` en null). */
export interface CollectorResultView {
  collectorId: string | null;
  collectorName: string;
  /** Falso si la persona ya no está activa pero todavía tiene clientes por reasignar. */
  active: boolean;
  borrowers: number;
  activeLoans: number;
  outstandingCents: number;
  overdueLoans: number;
  overdueCents: number;
  /** Lo cobrado en el mes (pagos menos reversos) de los préstamos de su cartera. */
  collectedCents: number;
}

export interface CollectorResultsView {
  /** AAAA-MM */
  month: string;
  rows: CollectorResultView[];
}

// ---------- Aviso de pago de la suscripción ----------

export interface PaymentNoticeView {
  id: string;
  invoiceId: string;
  organizationId: string;
  organizationName: string;
  /** El mes de la factura (AAAA-MM). */
  period: string;
  amountCents: number;
  method: "TRANSFER" | "DEPOSIT";
  reference: string;
  paidOn: string;
  note: string | null;
  status: "PENDING" | "CONFIRMED" | "REJECTED";
  decidedOn: string | null;
  decisionNote: string | null;
  createdOn: string;
  hasVoucher: boolean;
}

// ---------- Marca del prestamista ----------

export interface BrandingView {
  /** #rrggbb o null (los colores de CrediSmart). */
  color: string | null;
  hasLogo: boolean;
}

/** Lo que ve cualquiera que abre la dirección de un prestamista. */
export interface PublicBrandView extends BrandingView {
  name: string;
}

// ---------- Constancia de pagos ----------

/** Los hechos del historial de pagos de una persona con un prestamista, a la fecha en que se emitió la constancia. */
export interface CertificateStatsView {
  dueInstallments: number;
  paidOnTime: number;
  paidLate: number;
  unpaidOverdue: number;
  worstDaysLate: number;
  paidOffLoans: number;
  writtenOffLoans: number;
}

export type CertificateStatus = "VALID" | "EXPIRED" | "REVOKED";

/** Lo que ve un prestamista o la persona: la constancia y su código. */
export interface CertificateView {
  id: string;
  code: string;
  borrowerId: string;
  borrowerLabel: string;
  lenderName: string;
  issuedOn: string;
  expiresOn: string;
  status: CertificateStatus;
  stats: CertificateStatsView;
}

/** Lo que ve quien verifica un código (cualquiera). Sin DNI, teléfono ni dirección: solo el nombre de pila y la inicial. */
export interface PublicCertificateView {
  valid: boolean;
  status: CertificateStatus;
  borrowerLabel: string;
  lenderName: string;
  issuedOn: string;
  expiresOn: string;
  stats: CertificateStatsView;
}

/** Lo que ve un prestamista del mercado: los hechos y quién los emitió, nunca el nombre de la persona. */
export interface CertificateSummaryView {
  lenderName: string;
  issuedOn: string;
  expiresOn: string;
  stats: CertificateStatsView;
}

// ---------- Claves de API ----------

export interface ApiKeyView {
  id: string;
  name: string;
  /** El comienzo de la clave, para reconocerla en la lista. */
  prefix: string;
  createdOn: string;
  lastUsedOn: string | null;
  /** Fecha en que se revocó; null = activa. */
  revokedOn: string | null;
}

/** Al crear una clave se muestra completa una sola vez: después solo existe su prefijo. */
export interface CreatedApiKeyView {
  apiKey: ApiKeyView;
  secret: string;
}

/** Lo que un sistema conectado ve de un cliente: sin teléfono, dirección ni cobrador, y con la identidad enmascarada. */
export interface IntegrationBorrowerView {
  id: string;
  fullName: string;
  nationalIdMasked: string;
  status: BorrowerView["status"];
  createdOn: string;
}
