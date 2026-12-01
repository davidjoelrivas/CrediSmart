import { createHash } from "node:crypto";
import { Money } from "@app/domain";
import { describe, expect, it } from "vitest";
import { contextOf, createHarness, standardTerms } from "../../../testing/harness";
import { BACKUP_FORMAT_VERSION } from "./backup-data";

async function setup() {
  const harness = createHarness({ today: "2026-12-01" });
  await harness.createBorrower.execute(contextOf(), { fullName: "María Fernanda López", nationalId: "0801199012345", phone: "99990000", privacyConsent: true });
  const borrowerId = (await harness.borrowerQueries.search(contextOf(), {}))[0]!.id;
  await harness.recordCapitalMovement.execute(contextOf(), { type: "CONTRIBUTION", amount: Money.fromLempiras("50000"), method: "TRANSFER" });
  const loan = await harness.approveLoan.execute(contextOf(), { borrowerId, terms: standardTerms() });
  await harness.disburseLoan.execute(contextOf(), { loanId: loan.id, method: "CASH" });
  await harness.registerPayment.execute(contextOf(), { loanId: loan.id, amount: Money.fromLempiras("2750"), method: "CASH", receivedOn: "2026-12-01", idempotencyKey: "backup-1" });
  await harness.guarantorService.set(contextOf(), { loanId: loan.id, fullName: "Julio César Banegas", nationalId: "0501198000123", phone: "99551122" });
  await harness.paymentAccounts.add(contextOf(), { bankName: "Banco Atlántida", holderName: "Mauricio Mejía", accountNumber: "1234-5678", accountType: "SAVINGS" });
  return { harness, loan, borrowerId };
}

describe("BackupData", () => {
  it("reúne clientes, préstamos, pagos con su recibo, contabilidad y cuentas, con el dinero en centavos", async () => {
    const { harness, loan } = await setup();

    const file = await harness.backupData.execute(contextOf());
    const backup = JSON.parse(file.content);

    expect(file.filename).toBe("CrediSmart-copia-2026-12-01.json");
    expect(backup).toMatchObject({ app: "CrediSmart", formatVersion: BACKUP_FORMAT_VERSION, exportedOn: "2026-12-01" });
    expect(backup.counts).toEqual({ clients: 3, loans: 1, payments: 1, journalEntries: 3, collectionContacts: 0, paymentAccounts: 1 });
    const stored = backup.data.loans[0];
    expect(stored.code).toBe(loan.code);
    expect(stored.terms.principal).toBe(1_000_000);
    expect(stored.balances).toHaveLength(4);
    expect(backup.data.payments[0]).toMatchObject({ amount: 275_000, receipt: { folio: "REC-000001" } });
    expect(backup.data.journalEntries).toHaveLength(3);
    expect(backup.data.paymentAccounts[0]).toMatchObject({ bankName: "Banco Atlántida", active: true });
  });

  it("no incluye ningún documento de identidad completo, ni el del cliente ni el del fiador", async () => {
    const { harness } = await setup();

    const text = (await harness.backupData.execute(contextOf())).content;

    expect(text).not.toContain("0801199012345");
    expect(text).not.toContain("0501198000123");
    expect(text).toContain("****-****-12345");
    expect(text).toContain("****-****-00123");
  });

  it("la huella SHA-256 permite comprobar que el archivo no cambió", async () => {
    const { harness } = await setup();
    const backup = JSON.parse((await harness.backupData.execute(contextOf())).content);

    const recomputed = createHash("sha256").update(JSON.stringify(backup.data, null, 2)).digest("hex");
    backup.data.payments[0].amount = 1;
    const tampered = createHash("sha256").update(JSON.stringify(backup.data, null, 2)).digest("hex");

    expect(recomputed).toBe(backup.sha256);
    expect(tampered).not.toBe(backup.sha256);
  });

  it("solo incluye los datos de la propia organización", async () => {
    const { harness } = await setup();
    await harness.createBorrower.execute(contextOf("org-2"), { fullName: "Cliente De Otra Organización", nationalId: "0801199099999", privacyConsent: true });

    const backup = JSON.parse((await harness.backupData.execute(contextOf("org-1"))).content);

    expect(JSON.stringify(backup)).not.toContain("Otra Organización");
  });
});
