import { describe, expect, it } from "vitest";
import {
  addPaymentAccountRequest,
  attachCertificateRequest,
  brandColorRequest,
  brandLogoRequest,
  createApiKeyRequest,
  integrationBorrowersQuery,
  integrationLoansQuery,
  rejectNoticeRequest,
  reportPaymentNoticeRequest,
  assignPortfolioRequest,
  borrowerSearchQuery,
  collectorResultsQuery,
  reassignPortfolioRequest,
  addReferenceRequest,
  createLoanRequestRequest,
  decideLoanRequestRequest,
  setGuarantorRequest,
  updateSettingsRequest,
  uploadAttachmentRequest,
  writeOffLoanRequest,
} from "./index";

describe("contratos de las funciones de cierre de R1", () => {
  it("cuentas de cobro: pide banco, titular, número y un tipo válido", () => {
    expect(addPaymentAccountRequest.safeParse({ bankName: "BAC", holderName: "Mauricio", accountNumber: "123", accountType: "SAVINGS" }).success).toBe(true);
    expect(addPaymentAccountRequest.safeParse({ bankName: "", holderName: "Mauricio", accountNumber: "123", accountType: "SAVINGS" }).success).toBe(false);
    expect(addPaymentAccountRequest.safeParse({ bankName: "BAC", holderName: "Mauricio", accountNumber: "123", accountType: "OTRA" }).success).toBe(false);
  });

  it("referencias y fiador: nombre y teléfono obligatorios", () => {
    expect(addReferenceRequest.safeParse({ fullName: "Rosa Pineda", phone: "99112233" }).success).toBe(true);
    expect(addReferenceRequest.safeParse({ fullName: "Ro", phone: "99112233" }).success).toBe(false);
    expect(setGuarantorRequest.safeParse({ fullName: "Julio Banegas", nationalId: "0501198000123", phone: "99551122" }).success).toBe(true);
    expect(setGuarantorRequest.safeParse({ fullName: "Julio Banegas", nationalId: "", phone: "99551122" }).success).toBe(false);
  });

  it("archivos: exige un tipo conocido y no deja pasar un contenido gigante", () => {
    expect(uploadAttachmentRequest.safeParse({ kind: "ID_FRONT", filename: "dni.png", dataBase64: "iVBORw0KGgo=" }).success).toBe(true);
    expect(uploadAttachmentRequest.safeParse({ kind: "PASAPORTE", filename: "dni.png", dataBase64: "iVBORw0KGgo=" }).success).toBe(false);
    expect(uploadAttachmentRequest.safeParse({ kind: "OTHER", filename: "x.png", dataBase64: "A".repeat(2_900_001) }).success).toBe(false);
  });

  it("pedidos de préstamo: monto positivo, de 1 a 52 cuotas y una frecuencia conocida", () => {
    const valid = { amountCents: 800_000, installments: 6, paymentFrequency: "BIWEEKLY" };
    expect(createLoanRequestRequest.safeParse(valid).success).toBe(true);
    expect(createLoanRequestRequest.safeParse({ ...valid, amountCents: 0 }).success).toBe(false);
    expect(createLoanRequestRequest.safeParse({ ...valid, installments: 53 }).success).toBe(false);
    expect(createLoanRequestRequest.safeParse({ ...valid, installments: 1.5 }).success).toBe(false);
    expect(createLoanRequestRequest.safeParse({ ...valid, paymentFrequency: "DIARIO" }).success).toBe(false);
    expect(decideLoanRequestRequest.safeParse({ decision: "APPROVE" }).success).toBe(true);
    expect(decideLoanRequestRequest.safeParse({ decision: "TAL_VEZ" }).success).toBe(false);
  });

  it("configuración: el tope legal es opcional y razonable; los valores iniciales validan sus rangos", () => {
    const base = { name: "Crédito Inteligente" };
    expect(updateSettingsRequest.safeParse(base).success).toBe(true);
    expect(updateSettingsRequest.safeParse({ ...base, aprCapBp: null }).success).toBe(true);
    expect(updateSettingsRequest.safeParse({ ...base, aprCapBp: 50 }).success).toBe(false);
    expect(updateSettingsRequest.safeParse({ name: "ab" }).success).toBe(false);
    const defaults = { rateBp: 500, ratePeriod: "MONTHLY", paymentFrequency: "BIWEEKLY", installments: 4, interestMethod: "FLAT", lateFee: { type: "NONE" }, graceDays: 0 };
    expect(updateSettingsRequest.safeParse({ ...base, loanDefaults: defaults }).success).toBe(true);
    expect(updateSettingsRequest.safeParse({ ...base, loanDefaults: { ...defaults, graceDays: 61 } }).success).toBe(false);
    expect(updateSettingsRequest.safeParse({ ...base, loanDefaults: { ...defaults, lateFee: { type: "FIXED_PER_DAY", amountCents: 0 } } }).success).toBe(false);
  });

  it("castigo: pide un motivo", () => {
    expect(writeOffLoanRequest.safeParse({ reason: "Se fue del país" }).success).toBe(true);
    expect(writeOffLoanRequest.safeParse({ reason: "no" }).success).toBe(false);
  });
});

describe("cartera de los cobradores", () => {
  const id = "01900000-0000-7000-8000-000000000001";

  it("asignar: de 1 a 500 clientes, a un cobrador o a nadie (null)", () => {
    expect(assignPortfolioRequest.safeParse({ borrowerIds: [id], collectorId: id }).success).toBe(true);
    expect(assignPortfolioRequest.safeParse({ borrowerIds: [id], collectorId: null }).success).toBe(true);
    expect(assignPortfolioRequest.safeParse({ borrowerIds: [], collectorId: id }).success).toBe(false);
    expect(assignPortfolioRequest.safeParse({ borrowerIds: Array.from({ length: 501 }, () => id), collectorId: id }).success).toBe(false);
    expect(assignPortfolioRequest.safeParse({ borrowerIds: ["no-es-un-id"], collectorId: id }).success).toBe(false);
    expect(assignPortfolioRequest.safeParse({ borrowerIds: [id] }).success).toBe(false);
  });

  it("reasignar: a un cobrador o a nadie (null)", () => {
    expect(reassignPortfolioRequest.safeParse({ toCollectorId: id }).success).toBe(true);
    expect(reassignPortfolioRequest.safeParse({ toCollectorId: null }).success).toBe(true);
    expect(reassignPortfolioRequest.safeParse({ toCollectorId: "alguien" }).success).toBe(false);
  });

  it("buscar clientes de una cartera: un cobrador, «none» o nada", () => {
    expect(borrowerSearchQuery.parse({ collector: "none" }).collector).toBe("none");
    expect(borrowerSearchQuery.parse({ collector: id }).collector).toBe(id);
    expect(borrowerSearchQuery.parse({}).collector).toBeUndefined();
    expect(borrowerSearchQuery.safeParse({ collector: "todos" }).success).toBe(false);
  });

  it("resultados: el mes es AAAA-MM", () => {
    expect(collectorResultsQuery.parse({ month: "2026-12" }).month).toBe("2026-12");
    expect(collectorResultsQuery.parse({}).month).toBeUndefined();
    for (const month of ["2026-13", "2026-00", "diciembre", "2026-1"]) {
      expect(collectorResultsQuery.safeParse({ month }).success).toBe(false);
    }
  });
});

describe("pagar la suscripción, marca y constancia", () => {
  const notice = { paidOn: "2026-12-05", method: "TRANSFER", reference: "TRX-889900" };

  it("aviso de pago: fecha, forma y referencia; el comprobante es opcional", () => {
    expect(reportPaymentNoticeRequest.safeParse(notice).success).toBe(true);
    expect(reportPaymentNoticeRequest.safeParse({ ...notice, method: "DEPOSIT", note: "Desde la cuenta de la empresa", voucher: { filename: "c.png", dataBase64: "iVBORw0KGgo=" } }).success).toBe(true);
    expect(reportPaymentNoticeRequest.safeParse({ ...notice, reference: "x" }).success).toBe(false);
    expect(reportPaymentNoticeRequest.safeParse({ ...notice, method: "CARD" }).success).toBe(false);
    expect(reportPaymentNoticeRequest.safeParse({ ...notice, paidOn: "ayer" }).success).toBe(false);
    expect(rejectNoticeRequest.safeParse({ note: "no" }).success).toBe(false);
    expect(rejectNoticeRequest.safeParse({ note: "No aparece en el banco" }).success).toBe(true);
  });

  it("marca: el color es texto o null; el logo trae nombre y archivo", () => {
    expect(brandColorRequest.safeParse({ color: "#1a237e" }).success).toBe(true);
    expect(brandColorRequest.safeParse({ color: null }).success).toBe(true);
    expect(brandColorRequest.safeParse({}).success).toBe(false);
    expect(brandLogoRequest.safeParse({ filename: "logo.png", dataBase64: "iVBORw0KGgo=" }).success).toBe(true);
    expect(brandLogoRequest.safeParse({ filename: "", dataBase64: "iVBORw0KGgo=" }).success).toBe(false);
    expect(brandLogoRequest.safeParse({ filename: "logo.png", dataBase64: "x".repeat(400_001) }).success).toBe(false);
  });

  it("constancia: el código tiene al menos 8 caracteres", () => {
    expect(attachCertificateRequest.safeParse({ code: "ABCD EFGH 2345" }).success).toBe(true);
    expect(attachCertificateRequest.safeParse({ code: "corto" }).success).toBe(false);
  });

  it("clave de API: pide un nombre de 2 a 60 letras", () => {
    expect(createApiKeyRequest.safeParse({ name: "Contabilidad" }).success).toBe(true);
    expect(createApiKeyRequest.safeParse({ name: "x" }).success).toBe(false);
    expect(createApiKeyRequest.safeParse({ name: "x".repeat(61) }).success).toBe(false);
    expect(createApiKeyRequest.safeParse({}).success).toBe(false);
  });

  it("integración: las listas se piden por páginas con tope y solo con filtros conocidos", () => {
    expect(integrationLoansQuery.parse({})).toEqual({ limit: 25, offset: 0 });
    expect(integrationLoansQuery.safeParse({ status: "ACTIVE", limit: "100" }).success).toBe(true);
    expect(integrationLoansQuery.safeParse({ limit: "101" }).success).toBe(false);
    expect(integrationLoansQuery.safeParse({ status: "cualquiera" }).success).toBe(false);
    expect(integrationLoansQuery.safeParse({ borrowerId: "no-es-uuid" }).success).toBe(false);
    expect(integrationBorrowersQuery.parse({ q: "María" })).toEqual({ q: "María", limit: 25, offset: 0 });
  });
});
