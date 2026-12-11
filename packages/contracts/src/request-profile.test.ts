import { describe, expect, it } from "vitest";
import { creditRequestRequest, marketCostQuery } from "./index";
import { applicantProfile, requestGaps } from "./request-profile";

const profile = {
  purposeCategory: "BUSINESS",
  employment: "SELF_EMPLOYED",
  tenure: "1_TO_3Y",
  incomeRange: "8K_15K",
  hasOtherDebts: false,
  dependents: 1,
  canProvideGuarantor: true,
};
const request = { amountCents: 1_500_000, installments: 6, paymentFrequency: "BIWEEKLY", department: "Copán", consent: true };

describe("solicitud detallada", () => {
  it("acepta la situación por rangos y rechaza valores que no existen", () => {
    expect(applicantProfile.safeParse(profile).success).toBe(true);
    expect(applicantProfile.safeParse({ ...profile, incomeRange: "50000" }).success).toBe(false);
    expect(applicantProfile.safeParse({ ...profile, dependents: -1 }).success).toBe(false);
  });

  it("no acepta una cuota de otras deudas si dice que no tiene", () => {
    expect(applicantProfile.safeParse({ ...profile, otherDebtsMonthlyCents: 50_000 }).success).toBe(false);
    expect(applicantProfile.safeParse({ ...profile, hasOtherDebts: true, otherDebtsMonthlyCents: 50_000 }).success).toBe(true);
  });

  it("un artículo exige decir cuál; sin tipo sigue siendo válida (versión anterior)", () => {
    expect(creditRequestRequest.safeParse(request).success).toBe(true);
    expect(creditRequestRequest.safeParse({ ...request, kind: "ITEM" }).success).toBe(false);
    expect(creditRequestRequest.safeParse({ ...request, kind: "ITEM", itemDescription: "Moto" }).success).toBe(true);
  });

  it("la calculadora convierte los números del enlace y pone dinero si no se dice", () => {
    expect(marketCostQuery.parse({ amountCents: "1000000", installments: "4", paymentFrequency: "MONTHLY" })).toEqual({ amountCents: 1_000_000, installments: 4, paymentFrequency: "MONTHLY", kind: "MONEY" });
    expect(marketCostQuery.safeParse({ amountCents: "10", installments: "4", paymentFrequency: "MONTHLY" }).success).toBe(false);
  });

  it("el fiador solo cuenta como falta si contó su situación", () => {
    expect(requestGaps({ identityVerified: true, hasCertificate: true, hasProfile: false, canProvideGuarantor: false })).toEqual(["Sin datos de su situación"]);
    expect(requestGaps({ identityVerified: true, hasCertificate: true, hasProfile: true, canProvideGuarantor: false })).toEqual(["Sin fiador"]);
  });
});
