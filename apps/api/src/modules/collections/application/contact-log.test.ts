import { Money } from "@app/domain";
import { describe, expect, it } from "vitest";
import { ConflictError, NotFoundError, ValidationError } from "../../../shared/application/errors";
import { contextOf, createHarness, standardTerms } from "../../../testing/harness";

/** Un préstamo activo de L 10,000 (4 cuotas quincenales de L 2,750) con el día en 2026-12-20, ya atrasado. */
async function setup() {
  const harness = createHarness({ today: "2026-12-01" });
  const loan = await harness.approveLoan.execute(contextOf(), { borrowerId: "borrower-1", terms: standardTerms() });
  await harness.disburseLoan.execute(contextOf(), { loanId: loan.id, method: "CASH" });
  harness.clock.date = "2026-12-20";
  const log = (input: object = {}) =>
    harness.logContact.execute(contextOf("org-1", "collector-1"), {
      loanId: loan.id,
      channel: "CALL",
      outcome: "NO_ANSWER",
      ...input,
    });
  return { harness, loan, log };
}

describe("LogContact", () => {
  it("registra quién contactó, por qué medio y qué pasó", async () => {
    const { harness, loan, log } = await setup();

    const view = await log({ channel: "WHATSAPP", outcome: "SPOKE", note: "Dice que cobra el viernes" });

    expect(view).toMatchObject({ loanCode: "PR-0001", channel: "WHATSAPP", outcome: "SPOKE", note: "Dice que cobra el viernes", promiseStatus: null, createdOn: "2026-12-20" });
    const saved = await harness.repositories.contacts.list("org-1", { loanId: loan.id });
    expect(saved).toHaveLength(1);
    expect(saved[0]!.contactedBy).toBe("collector-1");
  });

  it("una promesa necesita fecha futura y monto; los otros resultados no los llevan", async () => {
    const { log } = await setup();

    await expect(log({ outcome: "PROMISED" })).rejects.toBeInstanceOf(ValidationError);
    await expect(log({ outcome: "PROMISED", promisedOn: "2026-12-25" })).rejects.toThrow(/monto/);
    await expect(log({ outcome: "PROMISED", promisedOn: "2026-12-10", promisedAmount: Money.fromLempiras("100") })).rejects.toThrow(/pasado/);
    await expect(log({ outcome: "PROMISED", promisedOn: "2026-13-45", promisedAmount: Money.fromLempiras("100") })).rejects.toBeInstanceOf(ValidationError);
    await expect(log({ outcome: "SPOKE", promisedOn: "2026-12-25", promisedAmount: Money.fromLempiras("100") })).rejects.toThrow(/Solo una promesa/);
  });

  it("no registra contactos en préstamos inexistentes ni que no estén activos", async () => {
    const { harness, log } = await setup();
    const pending = await harness.approveLoan.execute(contextOf(), { borrowerId: "borrower-1", terms: standardTerms() });

    await expect(log({ loanId: "no-existe" })).rejects.toBeInstanceOf(NotFoundError);
    await expect(log({ loanId: pending.id })).rejects.toBeInstanceOf(ConflictError);
  });

  it("deja una huella en la bitácora de auditoría", async () => {
    const { harness, log } = await setup();

    await log({ outcome: "PROMISED", promisedOn: "2026-12-24", promisedAmount: Money.fromLempiras("2750") });

    const entry = harness.database.state.audit.find((record) => record.action === "COLLECTION_CONTACT_LOGGED");
    expect(entry).toMatchObject({ actorId: "collector-1", entity: "loan", details: { loanCode: "PR-0001", outcome: "PROMISED", promisedAmountCents: 275_000 } });
  });
});

describe("estado de la promesa", () => {
  it("está pendiente hasta la fecha prometida", async () => {
    const { harness, log } = await setup();
    await log({ outcome: "PROMISED", promisedOn: "2026-12-24", promisedAmount: Money.fromLempiras("2750") });

    const [contact] = await harness.contactQueries.recent(contextOf());

    expect(contact).toMatchObject({ promisedOn: "2026-12-24", promisedAmountCents: 275_000, promiseStatus: "PENDING" });
  });

  it("se cumple si el cliente paga lo prometido a tiempo", async () => {
    const { harness, loan, log } = await setup();
    await log({ outcome: "PROMISED", promisedOn: "2026-12-24", promisedAmount: Money.fromLempiras("2750") });
    harness.clock.date = "2026-12-22";

    await harness.registerPayment.execute(contextOf(), {
      loanId: loan.id,
      amount: Money.fromLempiras("2750"),
      method: "CASH",
      receivedOn: "2026-12-22",
      idempotencyKey: "pago-1",
    });

    const [contact] = await harness.contactQueries.forLoan(contextOf(), loan.id);
    expect(contact!.promiseStatus).toBe("KEPT");
  });

  it("queda incumplida si pasó la fecha y no pagó (o pagó de menos)", async () => {
    const { harness, loan, log } = await setup();
    await log({ outcome: "PROMISED", promisedOn: "2026-12-22", promisedAmount: Money.fromLempiras("2750") });
    harness.clock.date = "2026-12-21";
    await harness.registerPayment.execute(contextOf(), {
      loanId: loan.id,
      amount: Money.fromLempiras("500"),
      method: "CASH",
      receivedOn: "2026-12-21",
      idempotencyKey: "pago-2",
    });
    harness.clock.date = "2026-12-23";

    const [contact] = await harness.contactQueries.recent(contextOf());

    expect(contact!.promiseStatus).toBe("BROKEN");
  });

  it("un pago revertido no cuenta como cumplimiento", async () => {
    const { harness, loan, log } = await setup();
    await log({ outcome: "PROMISED", promisedOn: "2026-12-22", promisedAmount: Money.fromLempiras("2750") });
    harness.clock.date = "2026-12-21";
    const paid = await harness.registerPayment.execute(contextOf(), {
      loanId: loan.id,
      amount: Money.fromLempiras("2750"),
      method: "CASH",
      receivedOn: "2026-12-21",
      idempotencyKey: "pago-3",
    });
    await harness.reversePayment.execute(contextOf(), { paymentId: paid.payment.id, reason: "Cheque sin fondos" });
    harness.clock.date = "2026-12-23";

    const [contact] = await harness.contactQueries.recent(contextOf());

    expect(contact!.promiseStatus).toBe("BROKEN");
  });
});

describe("ContactQueries", () => {
  it("lista el historial del préstamo del más reciente al más antiguo y no mezcla organizaciones", async () => {
    const { harness, loan, log } = await setup();
    await log({ note: "primero" });
    await log({ note: "segundo" });

    const history = await harness.contactQueries.forLoan(contextOf(), loan.id);

    expect(history.map((contact) => contact.note)).toEqual(["segundo", "primero"]);
    expect(await harness.contactQueries.recent(contextOf("org-2", "otro"))).toEqual([]);
    await expect(harness.contactQueries.forLoan(contextOf("org-2", "otro"), loan.id)).rejects.toBeInstanceOf(NotFoundError);
  });
});
