import { z } from "zod";
import { BUSINESS_TYPES, type BillingModel, type BusinessProfileView, type BusinessType, type ModuleStates } from "./business";
import type { CertificateSummaryView } from "./views";
import { CREDIT_KINDS, applicantProfile, type ApplicantProfile, type CreditKind } from "./request-profile";

// Los mensajes de validación por defecto salen en español.
z.config(z.locales.es());

/**
 * Contratos de la API: lo que la aplicación web puede enviar. La API valida TODO con estos
 * esquemas antes de tocar el negocio, y la web usa los mismos tipos: un solo lugar de verdad.
 */

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "La fecha debe tener el formato AAAA-MM-DD");
const cents = z.number().int("El monto debe ser un entero en centavos").safe();
const positiveCents = cents.positive("El monto debe ser mayor que cero");
const basisPoints = z.number().int().min(0).max(1_000_000);
const text = (max: number) => z.string().trim().max(max);

export const FREQUENCIES = ["WEEKLY", "BIWEEKLY", "MONTHLY"] as const;
export const INTEREST_METHODS = ["FLAT", "DECLINING", "INTEREST_ONLY"] as const;
export const PAYMENT_METHODS = ["CASH", "TRANSFER", "DEPOSIT"] as const;
export const ROLES = ["OWNER", "COLLECTOR", "ACCOUNTANT", "CLIENT", "PLATFORM_ADMIN", "APPLICANT"] as const;
export const LOAN_STATUSES = ["PENDING_SIGNATURE", "ACTIVE", "PAID_OFF", "WRITTEN_OFF", "CANCELLED"] as const;

export type Frequency = (typeof FREQUENCIES)[number];
export type InterestMethod = (typeof INTEREST_METHODS)[number];
export type PaymentMethodName = (typeof PAYMENT_METHODS)[number];
export type RoleName = (typeof ROLES)[number];

// ---------- Sesión ----------

export const loginRequest = z.object({
  login: text(190).min(1, "Escribe tu correo o teléfono"),
  password: z.string().min(1, "Escribe tu contraseña").max(200),
  /** La dirección corta del prestamista por donde entra un cliente (`/l/<prestamista>`). */
  organization: text(60).optional(),
});
export type LoginRequest = z.infer<typeof loginRequest>;

export const changePasswordRequest = z.object({
  currentPassword: z.string().min(1, "Escribe tu contraseña actual").max(200),
  newPassword: z.string().min(10, "La contraseña nueva debe tener al menos 10 caracteres").max(200),
});
export type ChangePasswordRequest = z.infer<typeof changePasswordRequest>;

// ---------- Verificación en dos pasos ----------

/** Lo que responde el inicio de sesión: la sesión, o el reto que se resuelve con el código de la app autenticadora. */
export type LoginResponse = { user: SessionUser } | { twoFactorRequired: true; challenge: string };

/** Segundo paso del inicio de sesión: el reto y el código de 6 dígitos de la app (o uno de respaldo). */
export const twoFactorLoginRequest = z.object({
  challenge: z.string().min(20, "Vuelve a escribir tu contraseña").max(200),
  code: z.string().trim().min(6, "Escribe el código").max(20, "El código es demasiado largo"),
});
export type TwoFactorLoginRequest = z.infer<typeof twoFactorLoginRequest>;

/** Confirmar la configuración con el primer código que muestra la app. */
export const twoFactorConfirmRequest = z.object({ code: z.string().trim().min(6, "Escribe el código de 6 dígitos").max(12) });
/** Desactivarla pide la contraseña y un código: no basta con tener la sesión abierta. */
export const twoFactorDisableRequest = z.object({
  password: z.string().min(1, "Escribe tu contraseña").max(200),
  code: z.string().trim().min(6, "Escribe un código de tu app o de respaldo").max(20),
});

export interface TwoFactorStatusView {
  enabled: boolean;
  /** Su rol la exige: no se puede desactivar y, sin ella, solo puede configurarla. */
  required: boolean;
  backupCodesLeft: number;
}

/** Lo que se muestra para configurar la app: el secreto (para escribirlo) y la dirección que lee el código QR. */
export interface TwoFactorSetupView {
  secret: string;
  otpauthUri: string;
}

// ---------- Correo de la cuenta ----------

/** «¿Olvidaste tu contraseña?»: el correo de la cuenta. La respuesta es la misma exista o no. */
export const passwordResetRequest = z.object({ email: z.string().trim().min(3, "Escribe tu correo").max(190) });
/** El enlace del correo trae el código; la persona elige su contraseña nueva. */
export const passwordResetConfirmRequest = z.object({
  token: z.string().min(20).max(200),
  newPassword: z.string().min(10, "La contraseña nueva debe tener al menos 10 caracteres").max(200),
});
export const emailCodeRequest = z.object({ email: z.string().trim().min(3, "Escribe tu correo").max(190) });
export const emailVerifyRequest = z.object({ code: z.string().trim().regex(/^\d{6}$/, "El código tiene 6 dígitos") });
export const emailNotificationsRequest = z.object({ enabled: z.boolean() });

export interface AccountEmailView {
  email: string | null;
  /** El correo se comprobó (con un código o con el enlace de recuperar la contraseña). */
  verified: boolean;
  /** La persona quiere los avisos también por correo. */
  notifications: boolean;
  /** El sistema tiene configurado un proveedor de correo. */
  mailEnabled: boolean;
}

/** Qué funciones opcionales están encendidas en este servidor (para mostrar u ocultar opciones en la web). */
export interface PublicFeaturesView {
  email: boolean;
}

export const portalAccessRequest = z.object({ email: text(190).optional() });

// ---------- Clientes ----------

export const createBorrowerRequest = z.object({
  fullName: text(200).min(3, "El nombre es muy corto"),
  nationalId: text(20).min(1, "Escribe el DNI"),
  phone: text(30).optional(),
  address: text(300).optional(),
  privacyConsent: z.boolean(),
  /** Código de empleado (empresas que prestan a sus colaboradores). */
  employeeCode: text(30).optional(),
  /** Si el DNI tiene una alerta de incumplimiento en la red, por qué el negocio decide registrarlo igual. */
  alertAcknowledgement: text(300).optional(),
});
export type CreateBorrowerRequest = z.infer<typeof createBorrowerRequest>;

export const updateBorrowerRequest = z
  .object({
    fullName: text(200).min(3),
    phone: text(30).nullable(),
    address: text(300).nullable(),
    status: z.enum(["ACTIVE", "INACTIVE", "BLOCKED"]),
    employeeCode: text(30).nullable(),
  })
  .partial();
export type UpdateBorrowerRequest = z.infer<typeof updateBorrowerRequest>;

export const borrowerSearchQuery = z.object({
  q: text(100).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  offset: z.coerce.number().int().min(0).optional(),
  /** Solo la cartera de ese cobrador, o `none` = los clientes sin cobrador. Quien es cobrador siempre ve solo la suya. */
  collector: z.union([z.literal("none"), z.uuid()]).optional(),
});

// ---------- Constancia de pagos ----------

/** El código que la persona recibió con su constancia (letras y números, sin guiones). */
export const attachCertificateRequest = z.object({ code: text(24).min(8, "Escribe el código completo de tu constancia") });
export type AttachCertificateRequest = z.infer<typeof attachCertificateRequest>;

// ---------- Marca del prestamista ----------

/** El color de la marca (#rrggbb) o null para volver a los colores de CrediSmart. */
export const brandColorRequest = z.object({ color: text(7).nullable() });
export const brandLogoRequest = z.object({
  filename: text(120).min(1, "Falta el nombre del archivo"),
  /** El logo en base64 (PNG o JPG, hasta 256 KB). */
  dataBase64: z.string().min(8, "Falta el archivo").max(400_000),
});

// ---------- Claves de API para otros sistemas ----------

/** Para qué sistema es la clave («Contabilidad», «Hoja de cobros»). */
export const createApiKeyRequest = z.object({ name: text(60).min(2, "Ponle un nombre de al menos 2 letras") });
export type CreateApiKeyRequest = z.infer<typeof createApiKeyRequest>;

// ---------- Cartera de los cobradores ----------

/** El dueño asigna clientes a un cobrador (o los deja sin cobrador con `collectorId: null`). */
export const assignPortfolioRequest = z.object({
  borrowerIds: z.array(z.uuid()).min(1, "Elige al menos un cliente").max(500, "Elige hasta 500 clientes por vez"),
  collectorId: z.uuid().nullable(),
});
export type AssignPortfolioRequest = z.infer<typeof assignPortfolioRequest>;

/** Toda la cartera de un cobrador pasa a otro (o queda sin cobrador). */
export const reassignPortfolioRequest = z.object({ toCollectorId: z.uuid().nullable() });
export type ReassignPortfolioRequest = z.infer<typeof reassignPortfolioRequest>;

export const collectorResultsQuery = z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "El mes debe ser AAAA-MM").optional() });

// ---------- Préstamos ----------

export const lateFeeConfig = z.discriminatedUnion("type", [
  z.object({ type: z.literal("NONE") }),
  z.object({ type: z.literal("PERCENT_OF_OVERDUE"), rateBp: basisPoints }),
  z.object({ type: z.literal("FIXED_PER_DAY"), amountCents: positiveCents }),
  z.object({ type: z.literal("PERCENT_PER_DAY"), rateBp: basisPoints }),
]);
export type LateFeeConfigRequest = z.infer<typeof lateFeeConfig>;

export const loanTerms = z.object({
  principalCents: positiveCents,
  rateBp: basisPoints,
  ratePeriod: z.enum(FREQUENCIES),
  paymentFrequency: z.enum(FREQUENCIES),
  installments: z.number().int().min(1).max(360),
  interestMethod: z.enum(INTEREST_METHODS).default("FLAT"),
  startDate: isoDate,
});
export type LoanTermsRequest = z.infer<typeof loanTerms>;

export const simulateLoanRequest = z.object({ terms: loanTerms });
export type SimulateLoanRequest = z.infer<typeof simulateLoanRequest>;

export const approveLoanRequest = z.object({
  borrowerId: z.uuid(),
  terms: loanTerms,
  lateFee: lateFeeConfig.default({ type: "NONE" }),
  graceDays: z.number().int().min(0).max(60).default(0),
  /** Solo hace falta si la tasa efectiva anual supera el tope legal configurado. */
  aprCapOverride: z
    .object({ confirmed: z.boolean(), reason: text(500).min(5, "Explica el motivo (mínimo 5 caracteres)") })
    .optional(),
});
export type ApproveLoanRequest = z.infer<typeof approveLoanRequest>;

export const disburseLoanRequest = z.object({ method: z.enum(PAYMENT_METHODS) });
export type DisburseLoanRequest = z.infer<typeof disburseLoanRequest>;

// ---------- Catálogo y venta a plazos (casas comerciales) ----------

export const productRequest = z.object({
  name: text(120).min(2, "Escribe el nombre del artículo (mínimo 2 letras)"),
  /** Código interno del negocio (opcional). */
  sku: text(40).optional(),
  priceCents: positiveCents.max(10_000_000_000, "El precio es demasiado alto"),
  /** Lo que le cuesta el artículo al negocio (opcional; null o ausente = no lo sabe). Sirve para el margen. */
  costCents: cents.min(0, "El costo no puede ser negativo").max(10_000_000_000, "El costo es demasiado alto").nullable().optional(),
  /** Si el negocio lleva existencias de este artículo: sin existencias no se puede vender. */
  trackStock: z.boolean().optional(),
});
export type ProductRequest = z.infer<typeof productRequest>;

export const updateProductRequest = productRequest.partial().extend({ active: z.boolean().optional() });
export type UpdateProductRequest = z.infer<typeof updateProductRequest>;

export const STOCK_MOVEMENT_KINDS = ["RECEIPT", "SALE", "ADJUSTMENT"] as const;
export type StockMovementKind = (typeof STOCK_MOVEMENT_KINDS)[number];
export const STOCK_MOVEMENT_LABELS: Record<StockMovementKind, string> = { RECEIPT: "Entrada", SALE: "Venta entregada", ADJUSTMENT: "Ajuste" };

/**
 * Mover las existencias a mano: una entrada (llegó mercadería) o un ajuste (conteo, daño, pérdida), que puede sumar o restar y exige
 * un motivo. Las salidas por venta las hace solo el sistema al entregar el artículo.
 */
export const stockMovementRequest = z
  .object({
    kind: z.enum(["RECEIPT", "ADJUSTMENT"]),
    units: z.number().int("Escribe unidades enteras").min(-1_000_000).max(1_000_000),
    note: text(200).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.units === 0) {
      ctx.addIssue({ code: "custom", path: ["units"], message: "Las unidades no pueden ser cero" });
    }
    if (value.kind === "RECEIPT" && value.units < 0) {
      ctx.addIssue({ code: "custom", path: ["units"], message: "Una entrada suma: para restar usa un ajuste" });
    }
    if (value.kind === "ADJUSTMENT" && (value.note ?? "").trim().length < 3) {
      ctx.addIssue({ code: "custom", path: ["note"], message: "Explica el motivo del ajuste (mínimo 3 letras)" });
    }
  });
export type StockMovementRequest = z.infer<typeof stockMovementRequest>;

/** Vender a plazos un artículo del catálogo: lo financiado es el precio menos la prima. La tasa puede ser 0 %. */
export const installmentSaleRequest = z.object({
  productId: z.uuid(),
  borrowerId: z.uuid(),
  downPaymentCents: cents.min(0, "La prima no puede ser negativa"),
  rateBp: basisPoints,
  ratePeriod: z.enum(FREQUENCIES).default("MONTHLY"),
  paymentFrequency: z.enum(FREQUENCIES),
  installments: z.number().int().min(1).max(360),
  interestMethod: z.enum(INTEREST_METHODS).default("FLAT"),
  startDate: isoDate,
  lateFee: lateFeeConfig.default({ type: "NONE" }),
  graceDays: z.number().int().min(0).max(60).default(0),
  aprCapOverride: z
    .object({ confirmed: z.boolean(), reason: text(500).min(5, "Explica el motivo (mínimo 5 caracteres)") })
    .optional(),
});
export type InstallmentSaleRequest = z.infer<typeof installmentSaleRequest>;

/** Entregar el artículo: solo se dice cómo se cobró la prima (si hay prima). */
export const deliverSaleRequest = z.object({ downPaymentMethod: z.enum(PAYMENT_METHODS).default("CASH") });
export type DeliverSaleRequest = z.infer<typeof deliverSaleRequest>;

// ---------- Planilla de deducciones (empresas que prestan a sus colaboradores) ----------

/** La fecha de pago de la planilla: lo que vence hasta ese día es lo que se deduce. */
export const payrollQuery = z.object({ payDate: isoDate });
export type PayrollQuery = z.infer<typeof payrollQuery>;

/** Aplicar la planilla de esa fecha: un pago (con su recibo) por cada colaborador que tenía deducción. */
export const applyPayrollRequest = z.object({ payDate: isoDate });
export type ApplyPayrollRequest = z.infer<typeof applyPayrollRequest>;

export const loanListQuery = z.object({
  status: z.enum(LOAN_STATUSES).optional(),
  borrowerId: z.uuid().optional(),
  overdue: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .optional(),
});

// ---------- Pagos ----------

export const registerPaymentRequest = z.object({
  loanId: z.uuid(),
  amountCents: positiveCents,
  method: z.enum(PAYMENT_METHODS),
  reference: text(120).optional(),
  receivedOn: isoDate.optional(),
  /** La web genera uno por cada intento de cobro: si la solicitud se repite, el pago no se duplica. */
  idempotencyKey: text(100).min(8, "Falta la clave de idempotencia"),
  /** Dónde se cobró. Solo si quien cobra aceptó compartirla en este cobro; nunca es obligatoria. */
  location: z
    .object({
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
      accuracyM: z.number().int().min(0).max(100_000).optional(),
    })
    .optional(),
});
export type RegisterPaymentRequest = z.infer<typeof registerPaymentRequest>;

export const reversePaymentRequest = z.object({
  reason: text(300).min(5, "Explica por qué se revierte (mínimo 5 caracteres)"),
});
export type ReversePaymentRequest = z.infer<typeof reversePaymentRequest>;

// ---------- Usuarios ----------

export const createUserRequest = z.object({
  role: z.enum(["OWNER", "COLLECTOR", "ACCOUNTANT"]),
  fullName: text(160).min(2),
  email: text(190).optional(),
  phone: text(30).optional(),
  password: z.string().min(10, "La contraseña debe tener al menos 10 caracteres").max(200),
});
export type CreateUserRequest = z.infer<typeof createUserRequest>;

// ---------- Precalificación ----------

const answerValue = z.union([z.boolean(), z.number().finite(), text(300)]);

/** Lo que envía una persona desde el enlace público. */
export const publicApplyRequest = z.object({
  applicantName: text(160).min(3, "Escribe tu nombre completo"),
  phone: text(30).min(8, "Escribe tu teléfono"),
  answers: z.record(z.string().max(60), answerValue),
  privacyConsent: z.boolean(),
});
export type PublicApplyRequest = z.infer<typeof publicApplyRequest>;

export const decideSubmissionRequest = z.object({
  decision: z.enum(["CONTINUE", "DISCARD"]),
  note: text(500).optional(),
});
export type DecideSubmissionRequest = z.infer<typeof decideSubmissionRequest>;

const condition = z.discriminatedUnion("op", [
  z.object({ op: z.literal("EQUALS"), value: answerValue }),
  z.object({ op: z.literal("NOT_EQUALS"), value: answerValue }),
  z.object({ op: z.literal("IN"), values: z.array(answerValue).min(1) }),
  z.object({ op: z.literal("AT_LEAST"), value: z.number().finite() }),
  z.object({ op: z.literal("AT_MOST"), value: z.number().finite() }),
]);

const questionKey = z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,59}$/, "La clave solo lleva letras, números y guion bajo");

export const prescreeningFormRequest = z.object({
  questions: z
    .array(
      z.object({
        key: questionKey,
        text: text(200).min(3),
        type: z.enum(["YES_NO", "CHOICE", "NUMBER", "TEXT"]),
        options: z.array(text(80).min(1)).max(20).optional(),
      }),
    )
    .min(1)
    .max(20),
  rules: z
    .array(
      z.discriminatedUnion("kind", [
        z.object({ kind: z.literal("KNOCKOUT"), questionKey, when: condition, reason: text(200).min(3) }),
        z.object({ kind: z.literal("SCORED"), questionKey, when: condition, points: z.number().int(), reason: text(200).min(3) }),
      ]),
    )
    .max(60),
  thresholds: z.object({ appliesMin: z.number().int(), reviewMin: z.number().int() }),
});
export type PrescreeningFormRequest = z.infer<typeof prescreeningFormRequest>;

export const extendLoanRequest = z.object({
  fromInstallment: z.number().int().min(1).max(360),
  days: z.number().int().min(1).max(90),
  waiveLateFees: z.boolean().default(false),
  reason: text(300).min(5, "Explica el motivo de la prórroga (mínimo 5 caracteres)"),
});
export type ExtendLoanRequest = z.infer<typeof extendLoanRequest>;

export const reportPaymentRequest = z.object({
  loanId: z.uuid(),
  amountCents: positiveCents,
  method: z.enum(PAYMENT_METHODS),
  reference: text(120).optional(),
  paidOn: isoDate,
  note: text(300).optional(),
});
export type ReportPaymentRequest = z.infer<typeof reportPaymentRequest>;

export const decidePaymentReportRequest = z.object({
  decision: z.enum(["APPROVE", "REJECT"]),
  note: text(300).optional(),
});
export type DecidePaymentReportRequest = z.infer<typeof decidePaymentReportRequest>;

export const CONTACT_CHANNELS = ["CALL", "WHATSAPP", "VISIT", "OTHER"] as const;
export const CONTACT_OUTCOMES = ["NO_ANSWER", "SPOKE", "PROMISED", "REFUSED"] as const;

export const logContactRequest = z.object({
  channel: z.enum(CONTACT_CHANNELS),
  outcome: z.enum(CONTACT_OUTCOMES),
  note: text(500).optional(),
  promisedOn: isoDate.optional(),
  promisedAmountCents: positiveCents.optional(),
});
export type LogContactRequest = z.infer<typeof logContactRequest>;

export const addPaymentAccountRequest = z.object({
  bankName: text(80).min(1, "Escribe el nombre del banco o billetera"),
  holderName: text(120).min(1, "Escribe el nombre del titular"),
  accountNumber: text(40).min(1, "Escribe el número de cuenta"),
  accountType: z.enum(["SAVINGS", "CHECKING", "WALLET"]),
});
export type AddPaymentAccountRequest = z.infer<typeof addPaymentAccountRequest>;

export const addReferenceRequest = z.object({
  fullName: text(200).min(3, "Escribe el nombre completo"),
  phone: text(20).min(8, "El teléfono debe tener 8 dígitos"),
  relationship: text(60).optional(),
});
export type AddReferenceRequest = z.infer<typeof addReferenceRequest>;

export const setGuarantorRequest = z.object({
  fullName: text(200).min(3, "Escribe el nombre completo"),
  nationalId: text(20).min(1, "Escribe el DNI del fiador"),
  phone: text(20).min(8, "El teléfono debe tener 8 dígitos"),
  address: text(300).optional(),
  relationship: text(60).optional(),
});
export type SetGuarantorRequest = z.infer<typeof setGuarantorRequest>;

export const saveChecklistRequest = z.object({
  checked: z.array(z.enum(["IDENTITY", "INCOME", "ADDRESS", "REFERENCES", "PURPOSE", "CAPACITY", "PRIVACY"])).max(20),
});
export type SaveChecklistRequest = z.infer<typeof saveChecklistRequest>;

export const uploadAttachmentRequest = z.object({
  kind: z.enum(["ID_FRONT", "ID_BACK", "PROOF_OF_ADDRESS", "OTHER", "SIGNED_CONTRACT", "VOUCHER"]),
  filename: text(120).min(1, "Falta el nombre del archivo"),
  /** El archivo en base64. Máximo 2 MB ya decodificado (unos 2.8 millones de caracteres). */
  dataBase64: z.string().min(8, "Falta el archivo").max(2_900_000),
});
export type UploadAttachmentRequest = z.infer<typeof uploadAttachmentRequest>;

export const createLoanRequestRequest = z.object({
  amountCents: positiveCents,
  installments: z.number().int().min(1).max(52),
  paymentFrequency: z.enum(["WEEKLY", "BIWEEKLY", "MONTHLY"]),
  purpose: text(300).optional(),
});
export type CreateLoanRequestRequest = z.infer<typeof createLoanRequestRequest>;

export const decideLoanRequestRequest = z.object({
  decision: z.enum(["APPROVE", "REJECT"]),
  note: text(300).optional(),
});
export type DecideLoanRequestRequest = z.infer<typeof decideLoanRequestRequest>;

/** El estado de cuenta del banco como texto CSV (hasta ~400 KB). */
export const reconcileStatementRequest = z.object({ csv: z.string().min(1).max(400_000) });
export type ReconcileStatementRequest = z.infer<typeof reconcileStatementRequest>;

export const loanDefaultsRequest = z.object({
  rateBp: basisPoints,
  ratePeriod: z.enum(FREQUENCIES),
  paymentFrequency: z.enum(FREQUENCIES),
  installments: z.number().int().min(1).max(360),
  interestMethod: z.enum(INTEREST_METHODS),
  lateFee: lateFeeConfig,
  graceDays: z.number().int().min(0).max(60),
});

export const updateSettingsRequest = z.object({
  name: text(160).min(3, "El nombre del negocio debe tener al menos 3 letras"),
  rtn: text(20).optional(),
  permitNumber: text(60).optional(),
  address: text(300).optional(),
  phone: text(30).optional(),
  /** Tope legal de la TEA en puntos base; null o ausente = sin tope. */
  aprCapBp: z.number().int().min(100).max(1_000_000).nullable().optional(),
  loanDefaults: loanDefaultsRequest.nullable().optional(),
  /** Límites para las alertas del tablero. null = sin límites; ausente = se conservan los actuales. */
  riskLimits: z
    .object({
      /** Mayor parte del capital que puede estar en un solo deudor, en puntos base (3000 = 30 %). */
      maxConcentrationBp: z.number().int().min(100).max(10_000).nullable(),
      /** Mínimo de días de desembolsos que debe cubrir la caja. */
      minLiquidityDays: z.number().int().min(1).max(365).nullable(),
    })
    .nullable()
    .optional(),
});
export type UpdateSettingsRequest = z.infer<typeof updateSettingsRequest>;

export const writeOffLoanRequest = z.object({
  reason: text(300).min(5, "Escribe el motivo del castigo"),
});
export type WriteOffLoanRequest = z.infer<typeof writeOffLoanRequest>;

export const EXPORT_KINDS = ["clientes", "prestamos", "pagos"] as const;
export type ExportKindName = (typeof EXPORT_KINDS)[number];

export const settleLoanRequest = z.object({
  method: z.enum(PAYMENT_METHODS),
  reference: text(120).optional(),
  expectedTotalCents: positiveCents,
  idempotencyKey: text(100).min(8, "Falta la clave de idempotencia"),
});
export type SettleLoanRequest = z.infer<typeof settleLoanRequest>;

// ---------- Capital y contabilidad ----------

export const capitalMovementRequest = z.object({
  type: z.enum(["CONTRIBUTION", "WITHDRAWAL"]),
  amountCents: positiveCents,
  method: z.enum(["CASH", "TRANSFER"]),
  date: isoDate.optional(),
  note: text(200).optional(),
});
export type CapitalMovementRequest = z.infer<typeof capitalMovementRequest>;

export const accountingReportQuery = z.object({ from: isoDate.optional(), to: isoDate.optional() });

// ---------- Carga de cartera existente ----------

export const portfolioRow = z.object({
  line: z.number().int().min(1),
  fullName: text(200),
  nationalId: text(30),
  phone: text(30).optional(),
  principalCents: z.number().int().safe(),
  rateBp: basisPoints,
  ratePeriod: z.enum(FREQUENCIES),
  paymentFrequency: z.enum(FREQUENCIES),
  installments: z.number().int().min(1).max(360),
  interestMethod: z.enum(INTEREST_METHODS),
  startDate: isoDate,
  payments: z.array(z.object({ date: isoDate, amountCents: z.number().int().safe() })).max(400),
});

export const importPortfolioRequest = z.object({
  rows: z.array(portfolioRow).min(1).max(500),
  lateFee: lateFeeConfig.default({ type: "NONE" }),
  graceDays: z.number().int().min(0).max(60).default(0),
  dryRun: z.boolean(),
});
export type ImportPortfolioRequest = z.infer<typeof importPortfolioRequest>;
export type PortfolioRowRequest = z.infer<typeof portfolioRow>;

// ---------- Respuestas que la web consume ----------

export interface SessionUser {
  id: string;
  fullName: string;
  role: RoleName;
  email: string | null;
  phone: string | null;
  /** Permisos efectivos: los del rol, menos los de los módulos que el negocio tiene apagados. */
  permissions: string[];
  /** El negocio de la persona (nombre, tipo y módulos). No viene para la plataforma ni para quien pide crédito en el mercado. */
  business?: BusinessProfileView | null;
}

/** Una persona del equipo tal como la ve el dueño, con el estado de su verificación en dos pasos. */
export interface TeamMemberView extends SessionUser {
  twoFactor: boolean;
  /** Una persona inactiva no puede entrar ni recibir clientes, pero puede tener una cartera por reasignar. */
  status: "ACTIVE" | "DISABLED";
}

export interface ApiError {
  error: { code: string; message: string; details?: unknown };
}

/** Formatea centavos como "L 1,250.50" (misma salida que el sistema usa en recibos y reportes). */
function formatAmount(symbol: string, totalCents: number): string {
  const sign = totalCents < 0 ? "-" : "";
  const absolute = Math.abs(totalCents);
  const whole = Math.floor(absolute / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${sign}${symbol} ${whole}.${String(absolute % 100).padStart(2, "0")}`;
}

/** Dinero de los préstamos y de la contabilidad de cada negocio: lempiras. */
export function formatCents(totalCents: number): string {
  return formatAmount("L", totalCents);
}

/**
 * La suscripción que cada prestamista le paga a CrediSmart (precio de los planes, facturas y avisos de pago) se cobra en dólares.
 * Los préstamos de su negocio siguen en lempiras: las dos monedas nunca se mezclan en una misma cifra.
 */
export const BILLING_CURRENCY = "USD";
export function formatUsd(totalCents: number): string {
  return formatAmount("US$", totalCents);
}

/** Precio de un plan para mostrar: sin decimales cuando es un número entero («US$ 25»). */
export function formatUsdPrice(totalCents: number): string {
  return totalCents % 100 === 0 ? `US$ ${Math.floor(Math.abs(totalCents) / 100)}` : formatUsd(totalCents);
}

export * from "./views";
export * from "./trust";
export * from "./request-profile";
export * from "./business";

// ---------- Plataforma: prestamistas que piden acceso ----------

/** Los 18 departamentos de Honduras: la «zona» de un prestamista y de quien pide crédito. */
export const HONDURAS_DEPARTMENTS = [
  "Atlántida",
  "Choluteca",
  "Colón",
  "Comayagua",
  "Copán",
  "Cortés",
  "El Paraíso",
  "Francisco Morazán",
  "Gracias a Dios",
  "Intibucá",
  "Islas de la Bahía",
  "La Paz",
  "Lempira",
  "Ocotepeque",
  "Olancho",
  "Santa Bárbara",
  "Valle",
  "Yoro",
] as const;
export type HondurasDepartment = (typeof HONDURAS_DEPARTMENTS)[number];

export const PORTFOLIO_SIZES = ["1 a 10 préstamos", "11 a 50 préstamos", "51 a 200 préstamos", "Más de 200 préstamos"] as const;
export const LENDER_APPLICATION_STATUSES = ["REQUESTED", "IN_REVIEW", "VERIFIED", "REJECTED"] as const;
export type LenderApplicationStatus = (typeof LENDER_APPLICATION_STATUSES)[number];

/** Lo que escribe un prestamista en «Solicitar acceso» (público, sin sesión). */
export const lenderApplicationRequest = z.object({
  businessName: text(160).min(3, "Escribe el nombre de tu negocio"),
  ownerName: text(160).min(3, "Escribe tu nombre completo"),
  email: text(190).min(5, "Escribe tu correo"),
  phone: text(30).min(8, "Escribe tu teléfono"),
  rtn: text(20).optional(),
  permitNumber: text(60).optional(),
  department: z.enum(HONDURAS_DEPARTMENTS, "Elige tu departamento"),
  municipality: text(80).optional(),
  portfolioSize: z.enum(PORTFOLIO_SIZES).optional(),
  /** Qué es el negocio: prestamista, casa comercial o empresa. Sin dato, prestamista. */
  businessType: z.enum(BUSINESS_TYPES).optional(),
  notes: text(1000).optional(),
  acceptTerms: z.boolean(),
  /** Campo trampa: las personas no lo ven ni lo llenan; si trae algo, es un programa automático. */
  website: text(200).optional(),
});
export type LenderApplicationRequest = z.infer<typeof lenderApplicationRequest>;

export const rejectLenderApplicationRequest = z.object({ note: text(500).min(3, "Explica el motivo del rechazo") });
export type RejectLenderApplicationRequest = z.infer<typeof rejectLenderApplicationRequest>;

export interface LenderApplicationView {
  id: string;
  businessName: string;
  ownerName: string;
  email: string;
  phone: string;
  rtn: string | null;
  permitNumber: string | null;
  department: string;
  municipality: string | null;
  portfolioSize: string | null;
  businessType: BusinessType;
  notes: string | null;
  status: LenderApplicationStatus;
  createdOn: string;
  reviewedOn: string | null;
  reviewNote: string | null;
  organizationId: string | null;
}

/** Un prestamista en la lista del administrador de plataforma: solo datos del negocio y conteos, nunca datos de sus clientes. */
export interface PlatformOrganizationView {
  id: string;
  name: string;
  slug: string | null;
  verificationStatus: "PENDING" | "VERIFIED" | "SUSPENDED";
  department: string | null;
  municipality: string | null;
  createdOn: string;
  staffUsers: number;
  borrowers: number;
  activeLoans: number;
  /** null = piloto, sin límites. */
  plan: LenderPlan | null;
  businessType: BusinessType;
  modules: ModuleStates;
  billingModel: BillingModel;
}

export interface VerifiedLenderView {
  organizationId: string;
  slug: string;
  ownerEmail: string;
  temporaryPassword: string;
}

// ---------- Mercado de ofertas ----------

/** Lo que escribe una persona al crear su cuenta de solicitante (público, sin sesión). */
export const applicantRegisterRequest = z.object({
  fullName: text(160).min(3, "Escribe tu nombre completo"),
  phone: text(30).min(8, "Escribe tu teléfono"),
  password: z.string().min(10, "La contraseña debe tener al menos 10 caracteres").max(200),
  acceptTerms: z.boolean(),
  /** Campo trampa contra programas automáticos. */
  website: text(200).optional(),
});
export type ApplicantRegisterRequest = z.infer<typeof applicantRegisterRequest>;

/** Lo que publica quien pide un crédito. */
export const creditRequestRequest = z
  .object({
    /** Dinero o un artículo a plazos. Sin este dato es dinero (las versiones anteriores de la aplicación no lo mandan). */
    kind: z.enum(CREDIT_KINDS).optional(),
    /** Qué artículo (solo si es un artículo). */
    itemDescription: text(160).optional(),
    /** Su situación (asistente de 4 pasos). Opcional para no romper a quien todavía tiene la versión anterior abierta. */
    profile: applicantProfile.optional(),
    amountCents: positiveCents,
    installments: z.number().int().min(1).max(52),
    paymentFrequency: z.enum(FREQUENCIES),
    purpose: text(300).optional(),
    department: z.enum(HONDURAS_DEPARTMENTS, "Elige tu departamento"),
    municipality: text(80).optional(),
    /** Acepta que un resumen (sin DNI ni nombre completo) lo vean prestamistas verificados de su zona. */
    consent: z.boolean(),
  })
  .refine((request) => request.kind !== "ITEM" || (request.itemDescription ?? "").trim().length >= 3, {
    message: "Escribe qué artículo necesitas",
    path: ["itemDescription"],
  });
export type CreditRequestRequest = z.infer<typeof creditRequestRequest>;

/** La oferta de un prestamista. La tasa efectiva anual y el total los calcula el sistema. */
export const creditOfferRequest = z.object({
  rateBp: z.number().int().min(1).max(20_000),
  ratePeriod: z.enum(FREQUENCIES),
  interestMethod: z.enum(INTEREST_METHODS),
  installments: z.number().int().min(1).max(52),
  paymentFrequency: z.enum(FREQUENCIES),
  requirements: text(300).optional(),
});
export type CreditOfferRequest = z.infer<typeof creditOfferRequest>;

/** Lo que entrega quien acepta una oferta: solo al prestamista elegido. */
export const acceptOfferRequest = z.object({
  nationalId: text(20).min(1, "Escribe tu DNI"),
  address: text(300).min(3, "Escribe tu dirección"),
  consentShare: z.boolean(),
});
export type AcceptOfferRequest = z.infer<typeof acceptOfferRequest>;

/** La calculadora pública: cuánto costaría un crédito con las ofertas reales del mercado. */
export const marketCostQuery = z.object({
  amountCents: z.coerce.number().int().min(50_000).max(500_000_000),
  installments: z.coerce.number().int().min(1).max(52),
  paymentFrequency: z.enum(FREQUENCIES),
  kind: z.enum(CREDIT_KINDS).default("MONEY"),
  department: z.enum(HONDURAS_DEPARTMENTS).optional(),
});
export type MarketCostQuery = z.infer<typeof marketCostQuery>;

export const markNotificationsRequest = z.object({ ids: z.array(z.uuid()).max(100).optional() });

export const OFFER_STATUSES = ["SENT", "ACCEPTED", "DECLINED", "WITHDRAWN"] as const;
export type OfferStatus = (typeof OFFER_STATUSES)[number];
export type CreditRequestStatus = "OPEN" | "ACCEPTED" | "EXPIRED" | "CANCELLED";

export interface CreditOfferView {
  id: string;
  requestId: string;
  lenderName: string;
  lenderDepartment: string | null;
  lenderMunicipality: string | null;
  /** Desde cuándo el prestamista está en la plataforma (AAAA-MM-DD). */
  lenderVerifiedSince: string | null;
  rateBp: number;
  ratePeriod: Frequency;
  interestMethod: InterestMethod;
  installments: number;
  paymentFrequency: Frequency;
  /** Tasa efectiva anual calculada por el sistema, igual para todas las ofertas. */
  aprBp: number;
  firstInstallmentCents: number;
  totalToPayCents: number;
  requirements: string | null;
  status: OfferStatus;
  createdOn: string;
  /** Si el prestamista la corrigió después de enviarla, la fecha (AAAA-MM-DD). */
  revisedOn: string | null;
  /** Índice de Confianza del negocio (0 a 100); null si todavía no tiene suficientes créditos pagados para medirlo. */
  lenderTrustScore?: number | null;
}

/** En qué va el pedido que se creó en el negocio del prestamista elegido. */
export interface HandoffView {
  status: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
  decidedOn: string | null;
  /** El motivo, si lo rechazó. */
  note: string | null;
}

/** Lo que ve quien pidió el crédito: su solicitud y las ofertas que recibió. */
export interface MyCreditRequestView {
  id: string;
  kind: CreditKind;
  itemDescription: string | null;
  profile: ApplicantProfile | null;
  /** La constancia de pagos que adjuntaste a esta solicitud, o null. */
  certificate: CertificateSummaryView | null;
  amountCents: number;
  installments: number;
  paymentFrequency: Frequency;
  purpose: string | null;
  department: string;
  municipality: string | null;
  status: CreditRequestStatus;
  createdOn: string;
  expiresOn: string;
  offers: CreditOfferView[];
  /** Si ya aceptó una oferta: con qué prestamista siguió. */
  acceptedLenderName: string | null;
  /** Qué pasó con su pedido en el negocio del prestamista (null si no hay datos de seguimiento). */
  handoff: HandoffView | null;
}

/** Lo que ve un prestamista de una solicitud de su zona: datos mínimos, nunca el nombre, el teléfono ni el DNI. */
export interface LenderRequestView {
  id: string;
  kind: CreditKind;
  itemDescription: string | null;
  /** Su situación por rangos (sin nombre, teléfono ni DNI). */
  profile: ApplicantProfile | null;
  /** La constancia de pagos que la persona adjuntó (vigente), o null. Sin nombre ni datos personales. */
  certificate: CertificateSummaryView | null;
  amountCents: number;
  installments: number;
  paymentFrequency: Frequency;
  purpose: string | null;
  department: string;
  municipality: string | null;
  createdOn: string;
  expiresOn: string;
  offersCount: number;
  myOffer: CreditOfferView | null;
  /** Estado de la identidad de quien pide (DNI y selfie revisados por la plataforma); null si no la ha enviado. */
  applicantIdentity?: "PENDING" | "VERIFIED" | "REJECTED" | null;
}

export interface NotificationView {
  id: string;
  kind: string;
  title: string;
  body: string | null;
  link: string | null;
  read: boolean;
  createdAt: string;
}

// ---------- Cuentas: soporte de la plataforma y datos personales ----------

/** Una cuenta que el administrador de plataforma puede atender: solicitantes y dueños de prestamistas (nunca otros administradores). */
export interface AccountView {
  id: string;
  fullName: string;
  role: "APPLICANT" | "OWNER";
  organizationName: string;
  email: string | null;
  phone: string | null;
  status: "ACTIVE" | "DISABLED";
}

/** Una cuenta que la plataforma encontró, con el estado de su verificación en dos pasos. */
export type AccountSupportView = AccountView & { twoFactor: boolean };

export const searchAccountsQuery = z.object({ q: text(80).min(2, "Escribe al menos 2 letras") });

/** Contraseña provisional: se muestra UNA sola vez a quien restablece. */
export interface PasswordResetView {
  userId: string;
  fullName: string;
  temporaryPassword: string;
}

/** Para borrar su cuenta, el solicitante confirma con su contraseña. */
export const deleteAccountRequest = z.object({ password: z.string().min(1, "Escribe tu contraseña").max(200) });

/** Todo lo que el sistema guarda de un solicitante, para que se lo lleve (copia de sus datos). */
export interface AccountExportView {
  generatedAt: string;
  profile: { id: string; fullName: string; phone: string | null; email: string | null };
  requests: MyCreditRequestView[];
  notifications: NotificationView[];
}

// ---------- Planes de los prestamistas ----------

export const LENDER_PLANS = ["PRUEBA", "BASICO", "PROFESIONAL", "EMPRESARIAL"] as const;
export type LenderPlan = (typeof LENDER_PLANS)[number];

/** Lo que el sistema aplica de cada plan. null = sin tope. Un prestamista sin plan es piloto: sin límites. */
export const PLAN_LIMITS: Record<LenderPlan, { maxOpenLoans: number | null; maxStaffUsers: number | null }> = {
  PRUEBA: { maxOpenLoans: 3, maxStaffUsers: 1 },
  BASICO: { maxOpenLoans: 50, maxStaffUsers: 2 },
  PROFESIONAL: { maxOpenLoans: 300, maxStaffUsers: 6 },
  EMPRESARIAL: { maxOpenLoans: null, maxStaffUsers: null },
};

export const PLAN_NAMES: Record<LenderPlan, string> = { PRUEBA: "Prueba", BASICO: "Básico", PROFESIONAL: "Profesional", EMPRESARIAL: "Empresarial" };

/** Nombre que se muestra del plan; sin plan, «Piloto». */
export function planName(plan: LenderPlan | null): string {
  return plan ? PLAN_NAMES[plan] : "Piloto (sin límites)";
}

export const setLenderPlanRequest = z.object({ plan: z.enum(LENDER_PLANS).nullable() });

/** Lo que ve el prestamista de su plan: los límites y cuánto usa hoy. */
export interface PlanUsageView {
  plan: LenderPlan | null;
  planName: string;
  maxOpenLoans: number | null;
  maxStaffUsers: number | null;
  openLoans: number;
  staffUsers: number;
}

// ---------- Operación de la plataforma: métricas y moderación del mercado ----------

/** Números agregados del mercado. Nunca datos de una persona: solo conteos y promedios. */
export interface MarketMetricsView {
  generatedAt: string;
  lenders: { verified: number; suspended: number; pendingApplications: number; byPlan: Array<{ plan: LenderPlan | null; count: number }> };
  applicants: { active: number };
  requests: { total: number; open: number; accepted: number; expired: number; cancelled: number; last30Days: number; withOffers: number };
  offers: { total: number; averageAprBp: number | null; acceptedAverageAprBp: number | null; averageHoursToFirstOffer: number | null };
  handoffs: { pending: number; approved: number; rejected: number };
  /** Oferta y demanda por departamento: dónde hay solicitudes sin prestamistas. */
  departments: Array<{ department: string; openRequests: number; verifiedLenders: number }>;
}

/** Una solicitud vista por la plataforma para moderarla. */
export interface ModerationRequestView {
  id: string;
  applicantName: string;
  amountCents: number;
  installments: number;
  paymentFrequency: Frequency;
  purpose: string | null;
  department: string;
  municipality: string | null;
  status: CreditRequestStatus;
  createdOn: string;
  expiresOn: string;
  offersCount: number;
}

export const closeCreditRequestRequest = z.object({ reason: text(300).min(5, "Explica el motivo (la persona lo leerá)") });

// ---------- Paginación de listas ----------

/** Cuántas filas trae una página si no se pide otra cosa: lo justo para que la pantalla no se cargue de más. */
export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;

/** Parámetros de página que aceptan las listas: `limit` (1 a 100, por omisión 25) y `offset` (desde qué fila). */
export const pageQuery = z.object({
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
});
export type PageQuery = z.infer<typeof pageQuery>;

/** Lo que un sistema conectado con una clave de API puede pedir: préstamos (por estado o cliente) y clientes (por texto), por páginas. */
export const integrationLoansQuery = z.object({ status: z.enum(LOAN_STATUSES).optional(), borrowerId: z.uuid().optional() }).extend(pageQuery.shape);
export const integrationBorrowersQuery = z.object({ q: text(100).optional() }).extend(pageQuery.shape);

/** Lo que acompaña a cada lista paginada: cuántas hay en total y qué tramo se devolvió. */
export interface PageInfo {
  total: number;
  limit: number;
  offset: number;
}

// ---------- Facturación de la suscripción ----------

/** Precio mensual de cada plan en centavos; null = «por confirmar» (no se factura). */
export type PlanPricesView = Record<LenderPlan, number | null>;

const priceCents = z.number().int().min(0).max(100_000_000).nullable();
export const setPlanPricesRequest = z.object({ PRUEBA: priceCents, BASICO: priceCents, PROFESIONAL: priceCents, EMPRESARIAL: priceCents });

/** Mes facturado, AAAA-MM. */
export const billingPeriod = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "El mes debe tener la forma AAAA-MM");
export const generateInvoicesRequest = z.object({ period: billingPeriod });

export const INVOICE_PAYMENT_METHODS = ["TRANSFER", "CASH", "CARD", "OTHER"] as const;
export type InvoicePaymentMethod = (typeof INVOICE_PAYMENT_METHODS)[number];
export const payInvoiceRequest = z.object({
  paidOn: z.iso.date("La fecha debe tener la forma AAAA-MM-DD"),
  method: z.enum(INVOICE_PAYMENT_METHODS),
  reference: text(100).optional(),
});
export const voidInvoiceRequest = z.object({ reason: text(300).min(5, "Explica por qué se anula") });

// ---------- Aviso de pago de la suscripción (por transferencia) ----------

export const NOTICE_METHODS = ["TRANSFER", "DEPOSIT"] as const;
export type NoticeMethod = (typeof NOTICE_METHODS)[number];
export const NOTICE_STATUSES = ["PENDING", "CONFIRMED", "REJECTED"] as const;
export type NoticeStatus = (typeof NOTICE_STATUSES)[number];

/** El prestamista avisa que ya pagó una factura: cómo, cuándo, la referencia del banco y, si quiere, el comprobante. */
export const reportPaymentNoticeRequest = z.object({
  paidOn: z.iso.date("La fecha debe tener la forma AAAA-MM-DD"),
  method: z.enum(NOTICE_METHODS),
  reference: text(80).min(3, "Escribe el número de la transferencia o del depósito"),
  note: text(300).optional(),
  voucher: z.object({ filename: text(120).min(1, "Falta el nombre del archivo"), dataBase64: z.string().min(8, "Falta el archivo").max(2_900_000) }).optional(),
});
export type ReportPaymentNoticeRequest = z.infer<typeof reportPaymentNoticeRequest>;
export const rejectNoticeRequest = z.object({ note: text(300).min(5, "Explica por qué no se acepta") });

export const INVOICE_FILTERS = ["PENDING", "OVERDUE", "PAID", "VOID"] as const;
export type InvoiceFilter = (typeof INVOICE_FILTERS)[number];

/** Una línea del detalle de una factura por módulos: «Núcleo» o el nombre de un módulo, con su precio de ese mes. */
export interface InvoiceLineView {
  key: string;
  label: string;
  cents: number;
}

export interface SubscriptionInvoiceView {
  id: string;
  organizationId: string;
  organizationName: string;
  period: string;
  plan: LenderPlan;
  planName: string;
  /** PLAN = el precio de su plan; MODULES = núcleo más módulos, con el detalle en `lines`. */
  billingModel: BillingModel;
  lines: InvoiceLineView[] | null;
  amountCents: number;
  status: "PENDING" | "PAID" | "VOID";
  /** Pendiente y ya pasó la fecha de vencimiento. */
  overdue: boolean;
  issuedOn: string;
  dueOn: string;
  paidOn: string | null;
  paymentMethod: InvoicePaymentMethod | null;
  paymentReference: string | null;
  voidReason: string | null;
}

export interface GenerateInvoicesResult {
  period: string;
  created: number;
  alreadyBilled: number;
  /** Prestamistas piloto (sin plan) o con un plan sin precio o de precio cero: no se les factura. */
  notBillable: number;
  /** De los que no se facturaron, cuántos pagan por módulos y les falta ponerle precio al núcleo o a un módulo. */
  unpriced: number;
}

/** Lo que el administrador ve arriba de la facturación. */
export interface BillingSummaryView {
  pendingCents: number;
  overdueCents: number;
  overdueCount: number;
  paidThisMonthCents: number;
}

/** Lo que el prestamista ve de su suscripción. */
export interface MySubscriptionView {
  plan: LenderPlan | null;
  planName: string;
  billingModel: BillingModel;
  /** Lo que paga por mes: el precio de su plan o, por módulos, el núcleo más lo que tiene encendido. null = por confirmar. */
  monthlyPriceCents: number | null;
  /** El detalle de ese cobro mensual cuando es por módulos. */
  monthlyLines: InvoiceLineView[] | null;
  dueCents: number;
  overdueCount: number;
  invoices: SubscriptionInvoiceView[];
}
