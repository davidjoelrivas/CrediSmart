import { describe, expect, it } from "vitest";
import {
  addPaymentAccountRequest,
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
