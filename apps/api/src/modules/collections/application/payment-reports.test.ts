import { Money } from "@app/domain";
import { describe, expect, it } from "vitest";
import { ConflictError, NotFoundError, ValidationError } from "../../../shared/application/errors";
import { contextOf, createHarness, standardTerms } from "../../../testing/harness";

/** Un préstamo activo de L 10,000 (4 cuotas de L 2,750) del cliente "borrower-1". */
async function setup() {
  const harness = createHarness({ today: "2026-12-01" });
  const loan = await harness.approveLoan.execute(contextOf(), { borrowerId: "borrower-1", terms: standardTerms() });
  await harness.disburseLoan.execute(contextOf(), { loanId: loan.id, method: "CASH" });
  harness.clock.date = "2026-12-16";
  const client = contextOf("org-1", "client-user-1");
  const report = (overrides: object = {}) =>
    harness.reportPayment.execute(client, {
      borrowerId: "borrower-1",
      loanId: loan.id,
      amount: Money.fromLempiras("2750"),
      method: "TRANSFER",
      reference: "BAC-123",
      paidOn: "2026-12-15",
      ...overrides,
    });
  return { harness, loan, client, report };
}

describe("ReportPayment", () => {
  it("queda pendiente y NO cambia ningún saldo", async () => {
    const { harness, loan, report } = await setup();

    const view = await report({ note: "Pagué por el banco" });

    expect(view).toMatchObject({ status: "PENDING", amountCents: 275_000, loanCode: "PR-0001", reference: "BAC-123", note: "Pagué por el banco" });
    const saved = await harness.repositories.loans.findById("org-1", loan.id);
    expect(saved!.balances[0]!.principalPaid.isZero()).toBe(true);
    expect(await harness.repositories.payments.listByLoan("org-1", loan.id)).toHaveLength(0);
    expect(await harness.repositories.ledger.entriesOf("org-1").then((entries) => entries.length)).toBe(1);
  });

  it("solo el dueño del préstamo puede reportar: el de otro cliente 'no existe'", async () => {
    const { report } = await setup();

    await expect(report({ borrowerId: "otro-cliente" })).rejects.toBeInstanceOf(NotFoundError);
  });

  it("valida fecha, monto y que no se reporte más de lo que se debe", async () => {
    const { report } = await setup();

    await expect(report({ paidOn: "2027-01-01" })).rejects.toBeInstanceOf(ValidationError);
    await expect(report({ paidOn: "2026-11-01" })).rejects.toBeInstanceOf(ValidationError);
    await expect(report({ amount: Money.zero() })).rejects.toBeInstanceOf(ValidationError);
    await expect(report({ amount: Money.fromLempiras("999999") })).rejects.toBeInstanceOf(ConflictError);
  });

  it("no permite acumular reportes pendientes sin límite (anti-spam)", async () => {
    const { report } = await setup();
    await report();
    await report();
    await report();

    await expect(report()).rejects.toThrow(/esperando revisión/);
  });

  it("no acepta reportes de préstamos que no están activos", async () => {
    const { harness, client } = await setup();
    const pending = await harness.approveLoan.execute(contextOf(), { borrowerId: "borrower-1", terms: standardTerms() });

    await expect(
      harness.reportPayment.execute(client, { borrowerId: "borrower-1", loanId: pending.id, amount: Money.fromLempiras("100"), method: "CASH", paidOn: "2026-12-15" }),
    ).rejects.toBeInstanceOf(ConflictError);
  });
});

describe("DecidePaymentReport", () => {
  it("aprobar registra el pago real con recibo, reparte el dinero y deja el reporte aprobado", async () => {
    const { harness, loan, report } = await setup();
    const pending = await report();

    const approved = await harness.decidePaymentReport.execute(contextOf("org-1", "owner-1"), { reportId: pending.id, decision: "APPROVE" });

    expect(approved).toMatchObject({ status: "APPROVED", decidedOn: "2026-12-16" });
    const [payment] = await harness.repositories.payments.listByLoan("org-1", loan.id);
    expect(payment).toMatchObject({ receivedOn: "2026-12-15", reference: "BAC-123", idempotencyKey: `reported:${pending.id}` });
    expect(payment!.amount.toCents()).toBe(275_000);
    expect(await harness.repositories.receipts.findByPaymentId("org-1", payment!.id)).not.toBeNull();
    const saved = await harness.repositories.loans.findById("org-1", loan.id);
    expect(saved!.balances[0]!.principalPaid.toCents()).toBe(250_000);
  });

  it("aprobar dos veces no cobra dos veces", async () => {
    const { harness, loan, report } = await setup();
    const pending = await report();
    await harness.decidePaymentReport.execute(contextOf(), { reportId: pending.id, decision: "APPROVE" });

    await expect(harness.decidePaymentReport.execute(contextOf(), { reportId: pending.id, decision: "APPROVE" })).rejects.toBeInstanceOf(ConflictError);

    expect(await harness.repositories.payments.listByLoan("org-1", loan.id)).toHaveLength(1);
  });

  it("rechazar exige un motivo, que el cliente puede leer, y no mueve dinero", async () => {
    const { harness, loan, client, report } = await setup();
    const pending = await report();

    await expect(harness.decidePaymentReport.execute(contextOf(), { reportId: pending.id, decision: "REJECT" })).rejects.toBeInstanceOf(ValidationError);
    const rejected = await harness.decidePaymentReport.execute(contextOf(), { reportId: pending.id, decision: "REJECT", note: "No veo ese depósito en el banco" });

    expect(rejected).toMatchObject({ status: "REJECTED", decisionNote: "No veo ese depósito en el banco" });
    expect(await harness.repositories.payments.listByLoan("org-1", loan.id)).toHaveLength(0);
    expect((await harness.paymentReportQueries.mine(client))[0]).toMatchObject({ status: "REJECTED", decisionNote: "No veo ese depósito en el banco" });
  });

  it("la bandeja del personal filtra por estado y cada cliente solo ve sus propios reportes", async () => {
    const { harness, report, client } = await setup();
    const first = await report();
    await report();
    await harness.decidePaymentReport.execute(contextOf(), { reportId: first.id, decision: "REJECT", note: "Datos incorrectos" });

    expect(await harness.paymentReportQueries.forStaff(contextOf(), { status: "PENDING" })).toHaveLength(1);
    expect(await harness.paymentReportQueries.forStaff(contextOf())).toHaveLength(2);
    expect(await harness.paymentReportQueries.mine(client)).toHaveLength(2);
    expect(await harness.paymentReportQueries.mine(contextOf("org-1", "otro-usuario"))).toHaveLength(0);
    expect(await harness.paymentReportQueries.forStaff(contextOf("org-2"))).toHaveLength(0);
  });

  it("deja constancia en la bitácora de quién reportó y quién decidió", async () => {
    const { harness, report } = await setup();
    const pending = await report();

    await harness.decidePaymentReport.execute(contextOf("org-1", "owner-9"), { reportId: pending.id, decision: "APPROVE" });

    const records = await harness.repositories.audit.recordsOf("org-1");
    expect(records.map((record) => record.action)).toEqual(expect.arrayContaining(["PAYMENT_REPORTED", "PAYMENT_REGISTERED", "PAYMENT_REPORT_APPROVED"]));
    expect(records.find((record) => record.action === "PAYMENT_REPORT_APPROVED")!.actorId).toBe("owner-9");
  });

  it("un reporte de otra organización no se puede decidir", async () => {
    const { harness, report } = await setup();
    const pending = await report();

    await expect(harness.decidePaymentReport.execute(contextOf("org-2"), { reportId: pending.id, decision: "APPROVE" })).rejects.toBeInstanceOf(NotFoundError);
  });
});
