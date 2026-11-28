import { isBalanced, loanPrincipalBalance, summarize } from "@app/domain";
import { describe, expect, it } from "vitest";
import { contextOf, createHarness } from "../../../testing/harness";
import { PortfolioImportError, type ImportPortfolioInput, type PortfolioRow } from "./import-portfolio";

/** L 10,000 al 5 % mensual, 4 cuotas quincenales de L 2,750; empezó el 2026-11-01 (hoy es 2026-12-01). */
function row(overrides: Partial<PortfolioRow> = {}): PortfolioRow {
  return {
    line: 2,
    fullName: "María Fernanda López",
    nationalId: "0801-1990-12345",
    phone: "9988-7766",
    principalCents: 1_000_000,
    rateBp: 500,
    ratePeriod: "MONTHLY",
    paymentFrequency: "BIWEEKLY",
    installments: 4,
    interestMethod: "FLAT",
    startDate: "2026-11-01",
    payments: [],
    ...overrides,
  };
}

const input = (rows: PortfolioRow[], overrides: Partial<ImportPortfolioInput> = {}): ImportPortfolioInput => ({
  rows,
  lateFee: { type: "NONE" },
  graceDays: 0,
  dryRun: false,
  ...overrides,
});

function setup() {
  const harness = createHarness({ today: "2026-12-01", seedBorrowers: false });
  return { harness, run: (data: ImportPortfolioInput, org = "org-1") => harness.importPortfolio.execute(contextOf(org), data) };
}

describe("ImportPortfolio: revisión sin guardar (dryRun)", () => {
  it("muestra cómo quedaría cada préstamo sin guardar nada", async () => {
    const { harness, run } = setup();

    const result = await run(input([row({ payments: [{ date: "2026-11-15", amountCents: 275_000 }] })], { dryRun: true }));

    expect(result.imported).toBe(false);
    expect(result.rows[0]).toMatchObject({ ok: true, paidCents: 275_000, outstandingCents: 825_000, outstandingPrincipalCents: 750_000, status: "ACTIVE", borrowerExists: false });
    expect(result.totals).toMatchObject({ loans: 1, newBorrowers: 1, outstandingPrincipalCents: 750_000 });
    expect(await harness.repositories.loans.listByOrganization("org-1")).toHaveLength(0);
    expect(await harness.borrowerQueries.search(contextOf(), {})).toHaveLength(0);
  });

  it("calcula los días de atraso con las cuotas que ya vencieron y nadie pagó", async () => {
    const { run } = setup();

    const result = await run(input([row()], { dryRun: true }));

    // La primera cuota venció el 15 de noviembre; hoy es 1 de diciembre.
    expect(result.rows[0]!.daysOverdue).toBe(16);
    expect(result.rows[0]!.nextDueDate).toBe("2026-11-15");
  });
});

describe("ImportPortfolio: importación", () => {
  it("crea cliente y préstamo activo, aplica los pagos históricos y deja el saldo correcto", async () => {
    const { harness, run } = setup();

    const result = await run(input([row({ payments: [{ date: "2026-11-15", amountCents: 275_000 }, { date: "2026-11-29", amountCents: 275_000 }] })]));

    expect(result.imported).toBe(true);
    const [loan] = await harness.repositories.loans.listByOrganization("org-1");
    expect(loan).toMatchObject({ status: "ACTIVE", code: "PR-0001", approvedOn: "2026-11-01", disbursedOn: "2026-11-01" });
    expect(loan!.balances.slice(0, 2).every((balance) => balance.principalPaid.toCents() === 250_000)).toBe(true);
    expect(loan!.balances[2]!.principalPaid.isZero()).toBe(true);
    const [borrower] = await harness.borrowerQueries.search(contextOf(), {});
    expect(borrower).toMatchObject({ fullName: "María Fernanda López", nationalIdMasked: "****-****-12345", phone: "99887766", privacyConsentOn: null });
    const payments = await harness.repositories.payments.listByLoan("org-1", loan!.id);
    expect(payments).toHaveLength(2);
    expect(payments[0]!.reference).toBe("Importado del cuaderno");
  });

  it("el asiento de apertura refleja solo el capital pendiente y la contabilidad cuadra", async () => {
    const { harness, run } = setup();

    await run(input([row({ payments: [{ date: "2026-11-15", amountCents: 275_000 }] })]));

    const entries = await harness.repositories.ledger.entriesOf("org-1");
    const [loan] = await harness.repositories.loans.listByOrganization("org-1");
    expect(isBalanced(entries)).toBe(true);
    expect(loanPrincipalBalance(entries, loan!.id).toCents()).toBe(750_000);
    expect(summarize(entries).portfolio.toCents()).toBe(750_000);
    // Los pagos del pasado no inventan efectivo ni ingresos: el dinero de hoy se registra con un aporte de capital.
    expect(summarize(entries).cash.toCents()).toBe(0);
  });

  it("un préstamo ya pagado se importa como pagado y sin asiento", async () => {
    const { harness, run } = setup();
    const payments = [
      { date: "2026-11-15", amountCents: 275_000 },
      { date: "2026-11-29", amountCents: 825_000 },
    ];

    const result = await run(input([row({ startDate: "2026-11-01", payments })]));

    const [loan] = await harness.repositories.loans.listByOrganization("org-1");
    expect(result.rows[0]!.status).toBe("PAID_OFF");
    expect(loan).toMatchObject({ status: "PAID_OFF", closedOn: "2026-11-29" });
    expect(await harness.repositories.ledger.entriesOf("org-1")).toHaveLength(0);
  });

  it("reutiliza al cliente si ya existe por su DNI y asigna códigos seguidos", async () => {
    const { harness, run } = setup();
    await run(input([row()]));

    await run(input([row({ principalCents: 500_000, startDate: "2026-11-10", nationalId: "0801199012345" })]));

    expect(await harness.borrowerQueries.search(contextOf(), {})).toHaveLength(1);
    const loans = await harness.repositories.loans.listByOrganization("org-1");
    expect(loans.map((loan) => loan.code)).toEqual(["PR-0001", "PR-0002"]);
  });

  it("guarda la política de mora y la bitácora del lote", async () => {
    const { harness, run } = setup();

    await run(input([row()], { lateFee: { type: "PERCENT_OF_OVERDUE", rateBp: 500 }, graceDays: 3 }));

    const [loan] = await harness.repositories.loans.listByOrganization("org-1");
    expect(loan).toMatchObject({ lateFee: { type: "PERCENT_OF_OVERDUE", rateBp: 500 }, graceDays: 3 });
    const actions = (await harness.repositories.audit.recordsOf("org-1")).map((record) => record.action);
    expect(actions).toEqual(expect.arrayContaining(["LOAN_IMPORTED", "PORTFOLIO_IMPORTED"]));
  });
});

describe("ImportPortfolio: validaciones (todo o nada)", () => {
  it("si una fila falla no se guarda NINGUNA y se dice qué línea y por qué", async () => {
    const { harness, run } = setup();

    const failure = await run(
      input([
        row({ line: 2 }),
        row({ line: 3, nationalId: "123", fullName: "Carlos Reyes" }),
        row({ line: 4, nationalId: "0501-1985-00077", payments: [{ date: "2027-01-01", amountCents: 1000 }] }),
      ]),
    ).catch((error) => error);

    expect(failure).toBeInstanceOf(PortfolioImportError);
    const rows = (failure as PortfolioImportError).result.rows;
    expect(rows.map((preview) => preview.ok)).toEqual([true, false, false]);
    expect(rows[1]!.errors[0]).toMatch(/13 dígitos/);
    expect(rows[2]!.errors[0]).toMatch(/no futura/);
    expect(await harness.repositories.loans.listByOrganization("org-1")).toHaveLength(0);
    expect(await harness.borrowerQueries.search(contextOf(), {})).toHaveLength(0);
  });

  it("rechaza fechas futuras, montos inválidos y pagos mayores a lo que se debía", async () => {
    const { run } = setup();
    const bad = async (overrides: Partial<PortfolioRow>) => {
      const failure = await run(input([row(overrides)], { dryRun: true })).catch((error) => error);
      return (failure as PortfolioImportError).result.rows[0]!.errors[0];
    };

    expect(await bad({ startDate: "2027-01-01" })).toMatch(/no puede ser futura/);
    expect(await bad({ principalCents: 0 })).toMatch(/mayor que cero/);
    expect(await bad({ installments: 0 })).toBeDefined();
    expect(await bad({ payments: [{ date: "2026-11-15", amountCents: 5_000_000 }] })).toMatch(/supera lo que se debía/);
    expect(await bad({ payments: [{ date: "2026-10-01", amountCents: 1000 }] })).toMatch(/anterior al inicio/);
    expect(await bad({ phone: "123" })).toMatch(/8 dígitos/);
  });

  it("detecta filas repetidas dentro del archivo y préstamos que ya se habían importado", async () => {
    const { run } = setup();

    const repeated = await run(input([row({ line: 2 }), row({ line: 3 })], { dryRun: true })).catch((error) => error);
    expect((repeated as PortfolioImportError).result.rows[1]!.errors[0]).toMatch(/igual a la fila 2/);

    await run(input([row()]));
    const again = await run(input([row({ line: 9 })])).catch((error) => error);
    expect((again as PortfolioImportError).result.rows[0]!.errors[0]).toMatch(/ya lo importaste/);
  });

  it("el cliente existente pero bloqueado no recibe préstamos importados", async () => {
    const { harness, run } = setup();
    const view = await harness.createBorrower.execute(contextOf(), { fullName: "María Fernanda López", nationalId: "0801199012345", privacyConsent: true });
    await harness.updateBorrower.execute(contextOf(), { borrowerId: view.id, status: "BLOCKED" });

    const failure = await run(input([row()], { dryRun: true })).catch((error) => error);

    expect((failure as PortfolioImportError).result.rows[0]!.errors[0]).toMatch(/no está activo/);
  });

  it("no mezcla organizaciones: el mismo DNI en otra organización es otro cliente", async () => {
    const { harness, run } = setup();
    await run(input([row()]), "org-1");

    const second = await run(input([row()]), "org-2");

    expect(second.rows[0]!.borrowerExists).toBe(false);
    expect(await harness.repositories.loans.listByOrganization("org-2")).toHaveLength(1);
  });

  it("pide al menos una fila y limita el tamaño del lote", async () => {
    const { run } = setup();

    await expect(run(input([]))).rejects.toThrow(/no tiene préstamos/);
    await expect(run(input(Array.from({ length: 501 }, (_, index) => row({ line: index + 2 }))))).rejects.toThrow(/hasta 500/);
  });
});
