import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ACCOUNT_CODES } from "./chart-of-accounts";
import { installmentSaleAmounts, InvalidInstallmentSaleError } from "./installment-sale";
import { capitalContributionEntry, disbursementEntry, paymentEntry, saleDeliveryEntry, writeOffEntry } from "./journal-entry";
import { balanceOf, isBalanced, loanPrincipalBalance, summarize, trialBalance } from "./ledger";
import { Money } from "./money";

const L = (text: string) => Money.fromLempiras(text);

describe("installmentSaleAmounts: precio, prima y lo financiado", () => {
  it("una refrigeradora de L 18,000 con L 3,000 de prima financia L 15,000", () => {
    const sale = installmentSaleAmounts(1_800_000, 300_000);
    expect(sale.price.toCents()).toBe(1_800_000);
    expect(sale.downPayment.toCents()).toBe(300_000);
    expect(sale.financed.toCents()).toBe(1_500_000);
  });

  it("la prima puede ser cero: se financia todo el precio", () => {
    expect(installmentSaleAmounts(500_000, 0).financed.toCents()).toBe(500_000);
  });

  it("rechaza precios sin sentido, primas negativas y primas que pagan todo (eso es una venta de contado)", () => {
    expect(() => installmentSaleAmounts(0, 0)).toThrow(InvalidInstallmentSaleError);
    expect(() => installmentSaleAmounts(10.5, 0)).toThrow(InvalidInstallmentSaleError);
    expect(() => installmentSaleAmounts(100_000, -1)).toThrow(InvalidInstallmentSaleError);
    expect(() => installmentSaleAmounts(100_000, 100_000)).toThrow(/venta de contado/);
    expect(() => installmentSaleAmounts(100_000, 150_000)).toThrow(InvalidInstallmentSaleError);
  });

  it("propiedad: lo financiado más la prima siempre es el precio, y lo financiado nunca es cero ni negativo", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 1_000_000_000 }), fc.integer({ min: 0, max: 1_000_000_000 }), (price, down) => {
        fc.pre(down < price);
        const sale = installmentSaleAmounts(price, down);
        expect(sale.financed.add(sale.downPayment).toCents()).toBe(price);
        expect(sale.financed.toCents()).toBeGreaterThan(0);
      }),
    );
  });
});

describe("saleDeliveryEntry: entregar un artículo vendido a plazos", () => {
  it("con prima: Dr Cartera lo financiado + Dr Caja la prima / Cr Ventas a plazos el precio", () => {
    const entry = saleDeliveryEntry({ date: "2026-12-11", loanId: "v1", financed: L("15000"), downPayment: L("3000"), downPaymentMethod: "CASH" });

    expect(entry.lines.map((line) => [line.accountCode, line.debit.toCents(), line.credit.toCents()])).toEqual([
      [ACCOUNT_CODES.LOAN_PORTFOLIO, 1_500_000, 0],
      [ACCOUNT_CODES.CASH, 300_000, 0],
      [ACCOUNT_CODES.INSTALLMENT_SALES_INCOME, 0, 1_800_000],
    ]);
    expect(isBalanced([entry])).toBe(true);
  });

  it("sin prima no toca caja; con prima por transferencia entra a bancos", () => {
    const sinPrima = saleDeliveryEntry({ date: "2026-12-11", loanId: "v1", financed: L("5000"), downPayment: Money.zero(), downPaymentMethod: "CASH" });
    expect(sinPrima.lines.map((line) => line.accountCode)).toEqual([ACCOUNT_CODES.LOAN_PORTFOLIO, ACCOUNT_CODES.INSTALLMENT_SALES_INCOME]);

    const porBanco = saleDeliveryEntry({ date: "2026-12-11", loanId: "v1", financed: L("5000"), downPayment: L("500"), downPaymentMethod: "TRANSFER" });
    expect(porBanco.lines[1]!.accountCode).toBe(ACCOUNT_CODES.BANK);
  });

  it("a diferencia de un desembolso, la caja nunca baja: no hace falta tener efectivo para vender a plazos", () => {
    const venta = saleDeliveryEntry({ date: "2026-12-11", loanId: "v1", financed: L("15000"), downPayment: L("3000"), downPaymentMethod: "CASH" });
    const prestamo = disbursementEntry({ date: "2026-12-11", loanId: "p1", principal: L("15000"), method: "CASH" });

    expect(summarize([venta]).cash.toCents()).toBe(300_000);
    expect(summarize([prestamo]).cash.toCents()).toBe(-1_500_000);
  });

  it("el ciclo completo cuadra: entrega, cobro de cuotas con interés, y el saldo del crédito queda en cero", () => {
    const entries = [
      saleDeliveryEntry({ date: "2026-12-11", loanId: "v1", financed: L("15000"), downPayment: L("3000"), downPaymentMethod: "CASH" }),
      paymentEntry({ date: "2027-01-11", loanId: "v1", method: "CASH", principal: L("7500"), interest: L("375"), lateFee: Money.zero() }),
      paymentEntry({ date: "2027-02-11", loanId: "v1", method: "TRANSFER", principal: L("7500"), interest: L("375"), lateFee: L("50") }),
    ];

    expect(isBalanced(entries)).toBe(true);
    expect(loanPrincipalBalance(entries, "v1").toCents()).toBe(0);
    const summary = summarize(entries);
    expect(summary.installmentSalesIncome.toCents()).toBe(1_800_000);
    expect(summary.interestIncome.toCents()).toBe(75_000);
    expect(summary.netIncome.toCents()).toBe(1_800_000 + 75_000 + 5_000);
    // Lo cobrado (prima + cuotas) es lo que hay en caja y bancos.
    expect(summary.cash.toCents()).toBe(300_000 + 787_500 + 792_500);
    expect(trialBalance(entries).find((row) => row.accountCode === ACCOUNT_CODES.INSTALLMENT_SALES_INCOME)?.credit.toCents()).toBe(1_800_000);
  });

  it("si no se paga, el castigo saca de la cartera lo que falta, igual que en un préstamo", () => {
    const entries = [
      capitalContributionEntry({ date: "2026-12-01", amount: L("1000"), method: "CASH" }),
      saleDeliveryEntry({ date: "2026-12-11", loanId: "v1", financed: L("6000"), downPayment: Money.zero(), downPaymentMethod: "CASH" }),
      paymentEntry({ date: "2027-01-11", loanId: "v1", method: "CASH", principal: L("2000"), interest: Money.zero(), lateFee: Money.zero() }),
      writeOffEntry({ date: "2027-06-01", loanId: "v1", principal: L("4000") }),
    ];

    expect(isBalanced(entries)).toBe(true);
    expect(loanPrincipalBalance(entries, "v1").toCents()).toBe(0);
    expect(balanceOf(entries, ACCOUNT_CODES.BAD_DEBT_EXPENSE).toCents()).toBe(400_000);
  });
});
