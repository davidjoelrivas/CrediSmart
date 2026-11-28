import { Money } from "@app/domain";
import { describe, expect, it } from "vitest";
import { contextOf, createHarness, standardTerms } from "../../../testing/harness";
import { csvCell } from "./export-data";

describe("csvCell", () => {
  it("escapa comillas, comas y saltos de línea", () => {
    expect(csvCell('Ana "la jefa", Mejía')).toBe('"Ana ""la jefa"", Mejía"');
    expect(csvCell("línea 1\nlínea 2")).toBe('"línea 1\nlínea 2"');
    expect(csvCell(1150.5)).toBe("1150.5");
    expect(csvCell(null)).toBe("");
  });

  it("neutraliza fórmulas: una celda que empieza con = + - @ no se ejecuta en Excel", () => {
    expect(csvCell("=HYPERLINK(\"http://malo\")")).toBe("\"'=HYPERLINK(\"\"http://malo\"\")\"");
    expect(csvCell("+504 9999-0000")).toBe("'+504 9999-0000");
    expect(csvCell("@cmd")).toBe("'@cmd");
    expect(csvCell("-1+1")).toBe("'-1+1");
  });
});

describe("ExportData", () => {
  async function setup() {
    const harness = createHarness({ today: "2026-12-01" });
    await harness.createBorrower.execute(contextOf(), { fullName: "=Cliente Malicioso", nationalId: "0801199012345", phone: "99990000", privacyConsent: true });
    const borrowerId = (await harness.borrowerQueries.search(contextOf(), {}))[0]!.id;
    const loan = await harness.approveLoan.execute(contextOf(), { borrowerId, terms: standardTerms() });
    await harness.disburseLoan.execute(contextOf(), { loanId: loan.id, method: "CASH" });
    await harness.registerPayment.execute(contextOf(), {
      loanId: loan.id,
      amount: Money.fromLempiras("2750"),
      method: "CASH",
      receivedOn: "2026-12-01",
      idempotencyKey: "export-1",
    });
    return { harness, loan };
  }

  it("exporta clientes con el documento enmascarado y sin fórmulas peligrosas", async () => {
    const { harness } = await setup();

    const file = await harness.exportData.execute(contextOf(), "clientes");

    expect(file.filename).toBe("CrediSmart-clientes-2026-12-01.csv");
    expect(file.content.startsWith("﻿Nombre,Documento")).toBe(true);
    expect(file.content).toContain("****-****-12345");
    expect(file.content).not.toContain("0801199012345");
    expect(file.content).toContain("'=Cliente Malicioso");
  });

  it("exporta préstamos con su saldo y estado", async () => {
    const { harness } = await setup();

    const file = await harness.exportData.execute(contextOf(), "prestamos");

    expect(file.content).toContain("PR-0001");
    expect(file.content).toContain("ACTIVE");
    expect(file.content).toContain("10000.00");
  });

  it("exporta pagos con su tipo y no mezcla organizaciones", async () => {
    const { harness } = await setup();

    const own = await harness.exportData.execute(contextOf(), "pagos");
    const other = await harness.exportData.execute(contextOf("org-2", "otro"), "pagos");

    expect(own.content).toContain("2026-12-01,PR-0001");
    expect(own.content).toContain("2750.00");
    expect(own.content).toContain("Pago");
    expect(other.content.trim().split("\r\n")).toHaveLength(1);
  });
});
