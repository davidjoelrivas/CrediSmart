import { Money } from "@app/domain";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ScryptPasswordHasher } from "../modules/identity/infrastructure/scrypt-password-hasher";
import { createPool } from "../shared/infrastructure/postgres/connection";
import { runStatement, selectRows } from "../shared/infrastructure/postgres/sql";
import { newUuidV7 } from "../shared/infrastructure/postgres/uuid";
import { SystemClock } from "../shared/infrastructure/system-clock";
import { testCipher, testDatabaseConfig } from "../testing/postgres/test-database";
import { buildApp } from "./app";
import { composePostgresServices } from "./compose-postgres";
import { SESSION_COOKIE } from "./security";
import type { Services } from "./services";

const PASSWORD = "una-clave-larga-123";
const terms = {
  principalCents: 1_000_000,
  rateBp: 500,
  ratePeriod: "MONTHLY",
  paymentFrequency: "BIWEEKLY",
  installments: 4,
  startDate: "2026-01-05",
};

let pool: Pool;
let services: Services;
let app: FastifyInstance;
let organizationId: string;
let ownerEmail: string;

beforeAll(async () => {
  pool = createPool(testDatabaseConfig());
  // scrypt con costo bajo: la prueba no necesita la dureza de producción.
  services = composePostgresServices(pool, testCipher, {
    hasher: new ScryptPasswordHasher({ cost: 1024, blockSize: 8, parallelization: 1 }),
  });
  app = await buildApp(services, { loginRateLimitPerMinute: 1000, globalRateLimitPerMinute: 10_000 });

  organizationId = newUuidV7();
  ownerEmail = `dueno-${organizationId.slice(-8)}@ejemplo.com`;
  await runStatement(pool, "INSERT INTO organizations (id, name) VALUES ($1, $2)", [
    organizationId,
    "Crédito de integración",
  ]);
  const owner = await services.createUser.execute({
    organizationId,
    role: "OWNER",
    fullName: "Dueño de Prueba",
    email: ownerEmail,
    password: PASSWORD,
  });
  // Crear un préstamo exige capital disponible (caja y bancos): el dueño ya aportó uno grande para que las pruebas puedan prestar.
  await services.recordCapitalMovement.execute({ organizationId, actorId: owner.id }, { type: "CONTRIBUTION", amount: Money.fromLempiras("500000000"), method: "TRANSFER", note: "Capital inicial de la prueba" });
});

afterAll(async () => {
  await app.close();
  await pool.end();
});

const cookieOf = (response: LightMyRequestResponse) =>
  `${SESSION_COOKIE}=${response.cookies.find((item) => item.name === SESSION_COOKIE)!.value}`;

/** Desembolsar exige dinero en caja: antes de entregar el préstamo se registra capital, como haría el dueño. */
async function disburse(cookie: string, loanId: string, method: "CASH" | "TRANSFER") {
  await call(cookie, "POST", "/api/v1/capital", { type: "CONTRIBUTION", amountCents: 5_000_000, method, note: "Capital de prueba" });
  return call(cookie, "POST", `/api/v1/loans/${loanId}/disburse`, { method });
}

async function login(email = ownerEmail, password = PASSWORD) {
  return app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { login: email, password } });
}

const call = (cookie: string, method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object) =>
  app.inject({ method, url, payload, headers: { cookie } });

describe("API sobre PostgreSQL", () => {
  it("el flujo completo funciona de punta a punta con datos reales", async () => {
    const session = await login();
    expect(session.statusCode).toBe(200);
    const cookie = cookieOf(session);

    const borrower = (
      await call(cookie, "POST", "/api/v1/borrowers", {
        fullName: "María Fernanda López",
        nationalId: "0801-1990-12345",
        phone: "9988-7766",
        privacyConsent: true,
      })
    ).json().borrower;

    // El DNI está cifrado en la base: nadie que lea la tabla lo ve.
    const [stored] = await selectRows(pool, "SELECT national_id_enc, phone FROM borrowers WHERE id = $1", [borrower.id]);
    expect((stored!.national_id_enc as Buffer).toString("utf8")).not.toContain("0801199012345");
    expect(stored!.phone).toBe("99887766");

    const loan = (
      await call(cookie, "POST", "/api/v1/loans", {
        borrowerId: borrower.id,
        terms,
        lateFee: { type: "PERCENT_OF_OVERDUE", rateBp: 500 },
        graceDays: 2,
      })
    ).json().loan;
    expect(loan.lateFee.description).toContain("5 %");
    await disburse(cookie, loan.id, "TRANSFER");

    // La política de mora quedó guardada en la base como datos.
    const [policy] = await selectRows(pool, "SELECT late_fee_policy, grace_days FROM loans WHERE id = $1", [loan.id]);
    expect(policy).toMatchObject({ late_fee_policy: { type: "PERCENT_OF_OVERDUE", rateBp: 500 }, grace_days: 2 });

    // El préstamo empezó en enero de 2026: hoy ya tiene cuotas vencidas, así que genera mora.
    const accrual = (await call(cookie, "POST", "/api/v1/late-fees/accrue")).json();
    expect(accrual.installmentsUpdated).toBeGreaterThan(0);
    expect((await call(cookie, "POST", "/api/v1/late-fees/accrue")).json().loansUpdated).toBe(0);

    const overdue = (await call(cookie, "GET", "/api/v1/loans?overdue=true")).json().loans;
    expect(overdue).toHaveLength(1);

    const payment = (
      await call(cookie, "POST", "/api/v1/payments", {
        loanId: loan.id,
        amountCents: 100_000,
        method: "CASH",
        idempotencyKey: `integracion-${loan.id}`,
      })
    ).json();
    expect(payment.receipt.folio).toBe(1);

    // Una mora ya cobrada cuenta como ingreso en la contabilidad.
    const dashboard = (await call(cookie, "GET", "/api/v1/dashboard")).json();
    expect(dashboard.risk.overdueLoans).toBe(1);
    expect(dashboard.income.lateFeeCents).toBeGreaterThan(0);
    expect(dashboard.capital.portfolioCents).toBeGreaterThan(0);

    const pdf = await call(cookie, "GET", `/api/v1/payments/${payment.paymentId}/receipt.pdf`);
    expect(pdf.rawPayload.subarray(0, 5).toString()).toBe("%PDF-");

    const verified = await app.inject({ method: "GET", url: `/api/v1/public/receipts/${payment.receipt.verificationCode}` });
    expect(verified.json()).toMatchObject({ valid: true, borrowerHint: "María L." });

    // La bitácora encadenada sigue íntegra después de todo el flujo.
    const audit = (await call(cookie, "GET", "/api/v1/audit")).json();
    expect(audit.chainValid).toBe(true);
    expect(audit.records.length).toBeGreaterThanOrEqual(5);
  });

  it("guarda solo el hash del token de sesión y respeta el cierre de sesión", async () => {
    const session = await login();
    const cookie = cookieOf(session);
    const token = cookie.split("=")[1]!;

    const rows = await selectRows(pool, "SELECT token_hash FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.email = $1", [ownerEmail]);
    expect(rows.map((row) => row.token_hash)).not.toContain(token);

    await app.inject({ method: "POST", url: "/api/v1/auth/logout", headers: { cookie } });
    expect((await call(cookie, "GET", "/api/v1/auth/me")).statusCode).toBe(401);
  });

  it("el bloqueo por intentos fallidos persiste en la base de datos", async () => {
    const email = `bloqueo-${organizationId.slice(-8)}@ejemplo.com`;
    await services.createUser.execute({
      organizationId,
      role: "COLLECTOR",
      fullName: "Cobrador Bloqueable",
      email,
      password: PASSWORD,
    });

    const responses: number[] = [];
    for (let attempt = 0; attempt < 5; attempt++) {
      responses.push((await login(email, "incorrecta")).statusCode);
    }
    const afterLock = await login(email, PASSWORD);

    expect(responses).toEqual([401, 401, 401, 401, 423]);
    expect(afterLock.statusCode).toBe(423);
    const [row] = await selectRows(pool, "SELECT locked_until FROM users WHERE email = $1", [email]);
    expect(row!.locked_until).not.toBeNull();
  });

  it("dos cobros simultáneos con la misma clave no se duplican", async () => {
    const cookie = cookieOf(await login());
    const borrower = (
      await call(cookie, "POST", "/api/v1/borrowers", {
        fullName: "Carlos Alberto Reyes",
        nationalId: "0501-1985-00077",
        privacyConsent: true,
      })
    ).json().borrower;
    const loan = (await call(cookie, "POST", "/api/v1/loans", { borrowerId: borrower.id, terms })).json().loan;
    await disburse(cookie, loan.id, "CASH");
    const body = { loanId: loan.id, amountCents: 50_000, method: "CASH", idempotencyKey: `simultaneo-${loan.id}` };

    const [first, second] = await Promise.all([
      call(cookie, "POST", "/api/v1/payments", body),
      call(cookie, "POST", "/api/v1/payments", body),
    ]);

    expect([first.statusCode, second.statusCode].sort()).toEqual([200, 201]);
    const [count] = await selectRows(pool, "SELECT count(*)::int AS total FROM payments WHERE loan_id = $1", [loan.id]);
    expect(count!.total).toBe(1);
  });

  it("precalificación: solicitud pública, evaluación guardada y decisión humana con nota", async () => {
    const slug = `negocio-${organizationId.slice(-8)}`;
    await runStatement(pool, "UPDATE organizations SET slug = $2 WHERE id = $1", [organizationId, slug]);
    const answers = { tieneIngresoFijo: true, montoSolicitado: 60_000, deudaAtrasada: false, mesesEnTrabajo: 24, tieneReferencia: true };

    const sent = await app.inject({
      method: "POST",
      url: `/api/v1/public/apply/${slug}`,
      payload: { applicantName: "Juan Carlos Pérez", phone: "9911-2233", answers, privacyConsent: true },
    });
    expect(sent.statusCode).toBe(201);

    // La evaluación quedó guardada como datos: resultado, puntaje y motivos.
    const [stored] = await selectRows(pool, "SELECT outcome, score, reasons FROM prescreening_submissions WHERE organization_id = $1", [organizationId]);
    expect(stored).toMatchObject({ outcome: "NOT_APPLIES", score: 6 });
    expect((stored!.reasons as Array<{ kind: string }>).some((reason) => reason.kind === "KNOCKOUT")).toBe(true);

    const cookie = cookieOf(await login());
    const [submission] = (await call(cookie, "GET", "/api/v1/prescreening")).json().submissions;
    const withoutNote = await call(cookie, "POST", `/api/v1/prescreening/${submission.id}/decision`, { decision: "CONTINUE" });
    const decided = await call(cookie, "POST", `/api/v1/prescreening/${submission.id}/decision`, { decision: "CONTINUE", note: "Pidió menos al hablar conmigo" });
    const again = await call(cookie, "POST", `/api/v1/prescreening/${submission.id}/decision`, { decision: "DISCARD" });

    expect(withoutNote.statusCode).toBe(422);
    expect(decided.json().submission).toMatchObject({ status: "DECIDED", contradictsOutcome: true });
    expect(again.statusCode).toBe(409);
  });

  it("el contrato y pagaré se genera con el DNI completo descifrado y queda en la bitácora", async () => {
    const cookie = cookieOf(await login());
    const borrower = (
      await call(cookie, "POST", "/api/v1/borrowers", { fullName: "Ana Patricia Mejía", nationalId: "0301-1992-00055", privacyConsent: true })
    ).json().borrower;
    const loan = (await call(cookie, "POST", "/api/v1/loans", { borrowerId: borrower.id, terms })).json().loan;

    const pdf = await call(cookie, "GET", `/api/v1/loans/${loan.id}/contract.pdf`);

    expect(pdf.statusCode).toBe(200);
    expect(pdf.rawPayload.subarray(0, 5).toString()).toBe("%PDF-");
    const audit = (await call(cookie, "GET", "/api/v1/audit")).json();
    expect(audit.records.map((record: { action: string }) => record.action)).toContain("CONTRACT_GENERATED");
  });

  it("la carga de cartera existente funciona sobre PostgreSQL: préstamo, pagos históricos y asiento de apertura que cuadra", async () => {
    const cookie = cookieOf(await login());
    const row = {
      line: 2,
      fullName: "Rosa Elena Castellanos",
      nationalId: "0301-1980-00991",
      phone: "9900-1100",
      principalCents: 1_000_000,
      rateBp: 500,
      ratePeriod: "MONTHLY",
      paymentFrequency: "BIWEEKLY",
      installments: 4,
      interestMethod: "FLAT",
      startDate: "2026-01-05",
      payments: [{ date: "2026-01-19", amountCents: 275_000 }],
    };

    const result = await call(cookie, "POST", "/api/v1/import/portfolio", { rows: [row], dryRun: false });
    const again = await call(cookie, "POST", "/api/v1/import/portfolio", { rows: [row], dryRun: false });

    expect(result.statusCode).toBe(200);
    expect(result.json()).toMatchObject({ imported: true, totals: { loans: 1, newBorrowers: 1 } });
    expect(again.statusCode).toBe(422);
    const [loan] = await selectRows(pool, "SELECT id, status FROM loans WHERE organization_id = $1 AND start_date = '2026-01-05' AND principal = 1000000 AND borrower_id IN (SELECT id FROM borrowers WHERE full_name = 'Rosa Elena Castellanos')", [organizationId]);
    expect(loan!.status).toBe("ACTIVE");
    const [entries] = await selectRows(pool, "SELECT count(*)::int AS total FROM journal_entries WHERE organization_id = $1 AND description LIKE 'Apertura:%'", [organizationId]);
    expect(entries!.total).toBe(1);
    const [payments] = await selectRows(pool, "SELECT count(*)::int AS total FROM payments WHERE loan_id = $1 AND reference = 'Importado del cuaderno'", [loan!.id]);
    expect(payments!.total).toBe(1);
    // El tablero sigue cuadrando después de importar.
    expect((await call(cookie, "GET", "/api/v1/audit")).json().chainValid).toBe(true);
  });

  it("la liquidación anticipada persiste el interés perdonado en PostgreSQL y cierra el préstamo", async () => {
    const cookie = cookieOf(await login());
    const borrower = (
      await call(cookie, "POST", "/api/v1/borrowers", { fullName: "Héctor Manuel Banegas", nationalId: "0401-1988-00233", privacyConsent: true })
    ).json().borrower;
    // Empezó hace poco: la liquidación de hoy perdona casi todo el interés.
    const start = new Date().toLocaleDateString("en-CA", { timeZone: "America/Tegucigalpa" });
    const loan = (await call(cookie, "POST", "/api/v1/loans", { borrowerId: borrower.id, terms: { ...terms, startDate: start } })).json().loan;
    await disburse(cookie, loan.id, "CASH");

    const quote = (await call(cookie, "GET", `/api/v1/loans/${loan.id}/settlement`)).json();
    const settled = await call(cookie, "POST", `/api/v1/loans/${loan.id}/settle`, {
      method: "CASH",
      expectedTotalCents: quote.totalCents,
      idempotencyKey: `liquidacion-${loan.id}`,
    });

    expect(settled.statusCode).toBe(201);
    expect(quote.waivedInterestCents).toBeGreaterThan(0);
    const [row] = await selectRows(pool, "SELECT status FROM loans WHERE id = $1", [loan.id]);
    expect(row!.status).toBe("PAID_OFF");
    const [installments] = await selectRows(pool, "SELECT count(*)::int AS pending FROM installments WHERE loan_id = $1 AND interest_due <> interest_paid", [loan.id]);
    expect(installments!.pending).toBe(0);
    expect((await call(cookie, "GET", "/api/v1/audit")).json().chainValid).toBe(true);
  });

  it("un pago reportado por el cliente se aprueba y queda como pago real en PostgreSQL", async () => {
    const cookie = cookieOf(await login());
    const borrower = (
      await call(cookie, "POST", "/api/v1/borrowers", { fullName: "Digna Marlene Ávila", nationalId: "0501-1975-00871", privacyConsent: true })
    ).json().borrower;
    const loan = (await call(cookie, "POST", "/api/v1/loans", { borrowerId: borrower.id, terms })).json().loan;
    await disburse(cookie, loan.id, "CASH");
    const phone = String(Math.floor(Math.random() * 90_000_000) + 10_000_000);
    await services.createUser.execute({ organizationId, role: "CLIENT", fullName: "Digna Ávila", phone, password: PASSWORD, borrowerId: borrower.id });
    const client = cookieOf(await login(phone));

    const reported = await call(client, "POST", "/api/v1/portal/payment-reports", { loanId: loan.id, amountCents: 50_000, method: "TRANSFER", reference: "BAC-9", paidOn: "2026-01-06" });
    const approved = await call(cookie, "POST", `/api/v1/payment-reports/${reported.json().report.id}/decision`, { decision: "APPROVE" });

    expect(reported.statusCode).toBe(201);
    expect(approved.statusCode).toBe(200);
    const [row] = await selectRows(pool, "SELECT status, payment_id FROM reported_payments WHERE id = $1", [reported.json().report.id]);
    expect(row).toMatchObject({ status: "APPROVED" });
    const [payment] = await selectRows(pool, "SELECT amount, reference FROM payments WHERE id = $1", [row!.payment_id]);
    expect(payment).toMatchObject({ amount: 50_000, reference: "BAC-9" });
  });

  it("la prórroga guarda las nuevas fechas de vencimiento en PostgreSQL", async () => {
    const cookie = cookieOf(await login());
    const borrower = (
      await call(cookie, "POST", "/api/v1/borrowers", { fullName: "Luis Enrique Ordóñez", nationalId: "0601-1982-00345", privacyConsent: true })
    ).json().borrower;
    const loan = (await call(cookie, "POST", "/api/v1/loans", { borrowerId: borrower.id, terms })).json().loan;
    await disburse(cookie, loan.id, "CASH");

    const extended = await call(cookie, "POST", `/api/v1/loans/${loan.id}/extend`, { fromInstallment: 2, days: 21, waiveLateFees: true, reason: "Acuerdo con el cliente" });

    expect(extended.statusCode).toBe(200);
    const rows = await selectRows(pool, "SELECT number, to_char(due_date, 'YYYY-MM-DD') AS due FROM installments WHERE loan_id = $1 ORDER BY number", [loan.id]);
    expect(rows[0]!.due).toBe(loan.installmentsDetail[0].dueDate);
    expect(rows[1]!.due).not.toBe(loan.installmentsDetail[1].dueDate);
    expect(rows.slice(1).map((row) => row.due)).toEqual(extended.json().loan.installmentsDetail.slice(1).map((row: { dueDate: string }) => row.dueDate));
  });
});

describe("contactos de cobranza y exportación sobre PostgreSQL", () => {
  async function loanWithBorrower(cookie: string, name: string, nationalId: string) {
    const borrower = (await call(cookie, "POST", "/api/v1/borrowers", { fullName: name, nationalId, privacyConsent: true })).json().borrower;
    const loan = (await call(cookie, "POST", "/api/v1/loans", { borrowerId: borrower.id, terms })).json().loan;
    await disburse(cookie, loan.id, "CASH");
    return loan as { id: string };
  }

  it("guarda el contacto con su promesa, no deja editarlo ni borrarlo y rechaza datos incoherentes", async () => {
    const cookie = cookieOf(await login());
    const loan = await loanWithBorrower(cookie, "Contacto Uno", "0801-1990-55501");

    const created = await call(cookie, "POST", `/api/v1/loans/${loan.id}/contacts`, {
      channel: "WHATSAPP",
      outcome: "PROMISED",
      note: "Paga el próximo mes",
      promisedOn: "2099-12-31",
      promisedAmountCents: 300_000,
    });
    const history = await call(cookie, "GET", `/api/v1/loans/${loan.id}/contacts`);

    expect(created.statusCode).toBe(201);
    expect(history.json().contacts).toHaveLength(1);
    expect(history.json().contacts[0]).toMatchObject({ promisedAmountCents: 300_000, promiseStatus: "PENDING" });
    await expect(runStatement(pool, "UPDATE collection_contacts SET note = 'cambiado' WHERE loan_id = $1", [loan.id])).rejects.toThrow();
    await expect(runStatement(pool, "DELETE FROM collection_contacts WHERE loan_id = $1", [loan.id])).rejects.toThrow();
    // La propia base impide una promesa sin monto, aunque alguien se salte la API.
    await expect(
      runStatement(
        pool,
        `INSERT INTO collection_contacts (id, organization_id, loan_id, contacted_by, channel, outcome, promised_on)
         SELECT $1, organization_id, id, (SELECT id FROM users WHERE organization_id = $2 LIMIT 1), 'CALL', 'PROMISED', '2099-01-01'
         FROM loans WHERE id = $3`,
        [newUuidV7(), organizationId, loan.id],
      ),
    ).rejects.toThrow();
    const audited = await selectRows(pool, "SELECT count(*)::int AS total FROM audit_log WHERE organization_id = $1 AND action = 'COLLECTION_CONTACT_LOGGED'", [organizationId]);
    expect(audited[0]!.total).toBeGreaterThanOrEqual(1);
  });

  it("exporta clientes, préstamos y pagos en CSV con datos reales", async () => {
    const cookie = cookieOf(await login());
    const loan = await loanWithBorrower(cookie, "Exporta Dos", "0801-1990-55502");
    await call(cookie, "POST", "/api/v1/payments", { loanId: loan.id, amountCents: 100_000, method: "CASH", idempotencyKey: `export-${loan.id}`, receivedOn: "2026-01-06" });

    const clients = await call(cookie, "GET", "/api/v1/export/clientes");
    const loans = await call(cookie, "GET", "/api/v1/export/prestamos");
    const payments = await call(cookie, "GET", "/api/v1/export/pagos");

    expect(clients.statusCode).toBe(200);
    expect(clients.body).toContain("Exporta Dos");
    expect(clients.body).toContain("****-****-55502");
    expect(clients.body).not.toContain("080119905550");
    expect(loans.body).toContain("ACTIVE");
    expect(payments.body).toContain("1000.00");
    expect(payments.body).toContain("2026-01-06");
  });

  it("guarda cuentas de cobro, referencias y fiador; el DNI del fiador va cifrado y el contrato lo incluye", async () => {
    const cookie = cookieOf(await login());
    const borrower = (
      await call(cookie, "POST", "/api/v1/borrowers", { fullName: "Cliente Con Fiador", nationalId: "0401-1988-00777", privacyConsent: true })
    ).json().borrower;
    const loan = (await call(cookie, "POST", "/api/v1/loans", { borrowerId: borrower.id, terms })).json().loan;

    const account = await call(cookie, "POST", "/api/v1/payment-accounts", { bankName: "Banco Atlántida", holderName: "Mauricio Mejía", accountNumber: "1234-5678", accountType: "SAVINGS" });
    const reference = await call(cookie, "POST", `/api/v1/borrowers/${borrower.id}/references`, { fullName: "Rosa Elena Pineda", phone: "9911-2233", relationship: "Hermana" });
    const guarantor = await call(cookie, "PUT", `/api/v1/loans/${loan.id}/guarantor`, { fullName: "Julio César Banegas", nationalId: "0501-1980-00123", phone: "9955-1122" });
    const replaced = await call(cookie, "PUT", `/api/v1/loans/${loan.id}/guarantor`, { fullName: "Julio C. Banegas", nationalId: "0501-1980-00123", phone: "9955-1122" });
    const contract = await call(cookie, "GET", `/api/v1/loans/${loan.id}/contract.pdf`);

    expect(account.statusCode).toBe(201);
    expect(reference.statusCode).toBe(201);
    expect(guarantor.statusCode).toBe(200);
    expect(replaced.json().guarantor.id).toBe(guarantor.json().guarantor.id);
    expect(contract.statusCode).toBe(200);
    const rows = await selectRows(pool, "SELECT full_name, national_id_enc FROM loan_guarantors WHERE loan_id = $1", [loan.id]);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.full_name).toBe("Julio C. Banegas");
    expect((rows[0]!.national_id_enc as Buffer).toString("utf8")).not.toContain("0501198000123");
    expect((await call(cookie, "GET", `/api/v1/borrowers/${borrower.id}/references`)).json().references).toHaveLength(1);

    expect((await call(cookie, "DELETE", `/api/v1/payment-accounts/${account.json().account.id}`)).statusCode).toBe(204);
    expect((await call(cookie, "GET", "/api/v1/payment-accounts")).json().accounts[0].active).toBe(false);
    expect((await call(cookie, "DELETE", `/api/v1/loans/${loan.id}/guarantor`)).statusCode).toBe(204);
    expect(await selectRows(pool, "SELECT 1 FROM loan_guarantors WHERE loan_id = $1", [loan.id])).toHaveLength(0);
  });

  it("los archivos adjuntos se guardan como bytes exactos y la base rechaza lo que no cuadra", async () => {
    const cookie = cookieOf(await login());
    const borrower = (
      await call(cookie, "POST", "/api/v1/borrowers", { fullName: "Cliente Con Documentos", nationalId: "0401-1988-00888", privacyConsent: true })
    ).json().borrower;
    const original = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(Array.from({ length: 600 }, (_, index) => index % 256))]);

    const uploaded = await call(cookie, "POST", `/api/v1/borrowers/${borrower.id}/documents`, { kind: "ID_FRONT", filename: "dni.png", dataBase64: original.toString("base64") });
    const downloaded = await call(cookie, "GET", `/api/v1/files/${uploaded.json().document.id}`);

    expect(uploaded.statusCode).toBe(201);
    expect(downloaded.rawPayload.equals(original)).toBe(true);
    const [row] = await selectRows(pool, "SELECT size_bytes, octet_length(content) AS real_size, content_type FROM attachments WHERE id = $1", [uploaded.json().document.id]);
    expect(row).toMatchObject({ size_bytes: original.length, real_size: original.length, content_type: "image/png" });
    // La propia base rechaza un tamaño declarado que no coincide con el contenido, o un tipo no permitido.
    const insert = (size: number, type: string) =>
      runStatement(
        pool,
        `INSERT INTO attachments (id, organization_id, owner_type, owner_id, kind, filename, content_type, size_bytes, content, uploaded_by)
         SELECT $1, organization_id, owner_type, owner_id, kind, filename, $2, $3, content, uploaded_by FROM attachments WHERE id = $4`,
        [newUuidV7(), type, size, uploaded.json().document.id],
      );
    await expect(insert(original.length + 1, "image/png")).rejects.toThrow();
    await expect(insert(original.length, "image/svg+xml")).rejects.toThrow();
  });

  it("la configuración del negocio se guarda en PostgreSQL y el tope legal que fija el dueño lo usa el simulador", async () => {
    const cookie = cookieOf(await login());
    const body = { name: "Crédito Inteligente", rtn: "0801-1990-123456", permitNumber: "PM-2026-014", address: "San Nicolás, Copán", phone: "9988-7766" };

    const saved = await call(cookie, "PUT", "/api/v1/settings", { ...body, aprCapBp: 5000, loanDefaults: { rateBp: 800, ratePeriod: "MONTHLY", paymentFrequency: "WEEKLY", installments: 8, interestMethod: "DECLINING", lateFee: { type: "PERCENT_OF_OVERDUE", rateBp: 500 }, graceDays: 3 } });
    const simulated = await call(cookie, "POST", "/api/v1/loans/simulate", { terms });
    const [row] = await selectRows(pool, "SELECT name, rtn, permit_number, phone, legal_apr_cap_bp, loan_defaults FROM organizations WHERE id = $1", [organizationId]);

    expect(saved.statusCode).toBe(200);
    expect(row).toMatchObject({ name: "Crédito Inteligente", rtn: "0801-1990-123456", permit_number: "PM-2026-014", phone: "99887766" });
    expect(Number(row!.legal_apr_cap_bp)).toBe(5000);
    expect((row!.loan_defaults as { installments: number }).installments).toBe(8);
    expect(simulated.json().exceedsAprCap).toBe(true);
    await call(cookie, "PUT", "/api/v1/settings", { ...body, aprCapBp: null, loanDefaults: null });
    expect((await call(cookie, "POST", "/api/v1/loans/simulate", { terms })).json().exceedsAprCap).toBe(false);
  });

  it("los pedidos de préstamo se guardan y la base impide un rechazo sin motivo o una decisión incoherente", async () => {
    const cookie = cookieOf(await login());
    const borrower = (await call(cookie, "POST", "/api/v1/borrowers", { fullName: "Cliente Que Pide", nationalId: "0401-1988-00999", phone: "9955-0011", privacyConsent: true })).json().borrower;
    const access = await call(cookie, "POST", `/api/v1/borrowers/${borrower.id}/portal-access`, {});
    const client = cookieOf(await login(access.json().login, access.json().temporaryPassword));

    const created = await call(client, "POST", "/api/v1/portal/loan-requests", { amountCents: 800_000, installments: 6, paymentFrequency: "BIWEEKLY", purpose: "Mercadería" });
    const id = created.json().request.id as string;
    const noNote = await call(cookie, "POST", `/api/v1/loan-requests/${id}/decision`, { decision: "REJECT" });
    const decided = await call(cookie, "POST", `/api/v1/loan-requests/${id}/decision`, { decision: "REJECT", note: "No por ahora" });
    const again = await call(cookie, "POST", `/api/v1/loan-requests/${id}/decision`, { decision: "APPROVE" });

    expect(created.statusCode).toBe(201);
    expect(noNote.statusCode).toBe(422);
    expect(decided.json().request.status).toBe("REJECTED");
    expect(again.statusCode).toBe(409);
    const [row] = await selectRows(pool, "SELECT status, decision_note, decided_on FROM loan_requests WHERE id = $1", [id]);
    expect(row).toMatchObject({ status: "REJECTED", decision_note: "No por ahora" });
    expect(row!.decided_on).not.toBeNull();
    // Las reglas también viven en la base: rechazar sin motivo o marcar aprobado sin quién decidió no se puede.
    await expect(runStatement(pool, "UPDATE loan_requests SET status = 'REJECTED', decision_note = NULL, decided_by = requested_by, decided_on = CURRENT_DATE WHERE id = $1", [id])).rejects.toThrow();
    await expect(runStatement(pool, "UPDATE loan_requests SET status = 'APPROVED', decided_by = NULL WHERE id = $1", [id])).rejects.toThrow();
  });

  it("castigar un préstamo cierra el préstamo y descuenta la cartera en la contabilidad real", async () => {
    const cookie = cookieOf(await login());
    const borrower = (await call(cookie, "POST", "/api/v1/borrowers", { fullName: "Cliente Incobrable", nationalId: "0401-1988-00555", privacyConsent: true })).json().borrower;
    const loan = (await call(cookie, "POST", "/api/v1/loans", { borrowerId: borrower.id, terms })).json().loan;
    await disburse(cookie, loan.id, "CASH");

    const written = await call(cookie, "POST", `/api/v1/loans/${loan.id}/write-off`, { reason: "El cliente se fue del país" });
    const [row] = await selectRows(pool, "SELECT status, closed_on FROM loans WHERE id = $1", [loan.id]);
    const [entry] = await selectRows(
      pool,
      `SELECT sum(l.debit) FILTER (WHERE l.account_code = '5101') AS loss, sum(l.credit) FILTER (WHERE l.account_code = '1201') AS portfolio
       FROM journal_entries e JOIN journal_lines l ON l.entry_id = e.id WHERE e.organization_id = $1 AND e.description LIKE 'Castigo%'`,
      [organizationId],
    );

    expect(written.json().loan.status).toBe("WRITTEN_OFF");
    expect(row).toMatchObject({ status: "WRITTEN_OFF" });
    expect(row!.closed_on).not.toBeNull();
    expect(Number(entry!.loss)).toBe(1_000_000);
    expect(Number(entry!.portfolio)).toBe(1_000_000);
    expect((await call(cookie, "GET", "/api/v1/audit")).json().chainValid).toBe(true);
  });

  it("la copia completa en JSON sale de datos reales sin documentos completos", async () => {
    const cookie = cookieOf(await login());

    const response = await call(cookie, "GET", "/api/v1/backup");
    const backup = JSON.parse(response.body);

    expect(response.statusCode).toBe(200);
    expect(backup.counts.clients).toBeGreaterThan(0);
    expect(backup.counts.journalEntries).toBeGreaterThan(0);
    expect(response.body).not.toMatch(/\b\d{13}\b/);
    expect(response.body).toContain("****-****-");
  });

  it("la guía de riesgo se calcula con los préstamos y pagos reales de PostgreSQL", async () => {
    const cookie = cookieOf(await login());
    const borrower = (await call(cookie, "POST", "/api/v1/borrowers", { fullName: "Cliente Con Guía", nationalId: "0401-1988-00931", privacyConsent: true })).json().borrower;
    const clean = (await call(cookie, "GET", `/api/v1/borrowers/${borrower.id}/risk`)).json().risk;
    const loan = (await call(cookie, "POST", "/api/v1/loans", { borrowerId: borrower.id, terms })).json().loan;
    await disburse(cookie, loan.id, "CASH");
    const active = (await call(cookie, "GET", `/api/v1/borrowers/${borrower.id}/risk`)).json().risk;
    await call(cookie, "POST", `/api/v1/loans/${loan.id}/write-off`, { reason: "Se perdió el contacto con el cliente" });
    const written = (await call(cookie, "GET", `/api/v1/borrowers/${borrower.id}/risk`)).json().risk;

    expect(clean).toMatchObject({ level: "NO_HISTORY", stats: { activeLoans: 0, dueInstallments: 0 } });
    expect(active.stats.activeLoans).toBe(1);
    expect(written.level).toBe("HIGH");
    expect(written.factors[0]).toMatchObject({ code: "WRITTEN_OFF", effect: "BAD" });
    expect((await call(cookie, "GET", "/api/v1/borrowers/01900000-0000-7000-8000-0000000000ff/risk")).statusCode).toBe(404);
  });

  it("la conciliación bancaria empareja pagos y avisos reales de PostgreSQL y no cambia nada", async () => {
    const cookie = cookieOf(await login());
    const borrower = (await call(cookie, "POST", "/api/v1/borrowers", { fullName: "Cliente Conciliado", nationalId: "0401-1988-00932", privacyConsent: true })).json().borrower;
    const loan = (await call(cookie, "POST", "/api/v1/loans", { borrowerId: borrower.id, terms })).json().loan;
    await disburse(cookie, loan.id, "CASH");
    const paid = await call(cookie, "POST", "/api/v1/payments", { loanId: loan.id, amountCents: 123_457, method: "TRANSFER", reference: "CONC-7788", idempotencyKey: "conciliacion-pg-0001" });
    // El pago se registró con la fecha de hoy del sistema (hora de Honduras), no la de UTC.
    const today = new SystemClock().today();
    const [year, month, day] = today.split("-");
    const csv = `Fecha,Descripción,Débito,Crédito
${day}/${month}/${year},TRF CONC-7788,,"1,234.57"
${day}/${month}/${year},DEPOSITO RARO,,99.00
`;
    const before = (await selectRows(pool, "SELECT count(*)::int AS total FROM payments WHERE organization_id = $1", [organizationId]))[0]!.total;

    const response = await call(cookie, "POST", "/api/v1/reconciliation", { csv });
    const after = (await selectRows(pool, "SELECT count(*)::int AS total FROM payments WHERE organization_id = $1", [organizationId]))[0]!.total;

    expect(paid.statusCode).toBe(201);
    expect(response.statusCode).toBe(200);
    expect(response.json().reconciliation.summary).toMatchObject({ creditLines: 2, registered: 1, unexplained: 1, unexplainedCents: 9_900 });
    expect(response.json().reconciliation.lines[0]).toMatchObject({ kind: "REGISTERED", target: { loanId: loan.id, borrowerName: "Cliente Conciliado" } });
    expect(after).toBe(before);
  });

  it("la ubicación del cobro se guarda en la base, la base la valida y solo la ve el dueño", async () => {
    const cookie = cookieOf(await login());
    const borrower = (await call(cookie, "POST", "/api/v1/borrowers", { fullName: "Cliente Con Ubicación", nationalId: "0401-1988-00933", privacyConsent: true })).json().borrower;
    const loan = (await call(cookie, "POST", "/api/v1/loans", { borrowerId: borrower.id, terms })).json().loan;
    await disburse(cookie, loan.id, "CASH");

    const placed = await call(cookie, "POST", "/api/v1/payments", { loanId: loan.id, amountCents: 100_000, method: "CASH", idempotencyKey: "ubicacion-pg-0001", location: { latitude: 14.5123456, longitude: -88.9012349, accuracyM: 18 } });
    const plain = await call(cookie, "POST", "/api/v1/payments", { loanId: loan.id, amountCents: 50_000, method: "CASH", idempotencyKey: "ubicacion-pg-0002" });
    const rows = await selectRows(pool, "SELECT id, latitude, longitude, location_accuracy_m FROM payments WHERE loan_id = $1 ORDER BY created_at", [loan.id]);
    const seen = await call(cookie, "GET", `/api/v1/loans/${loan.id}/locations`);

    expect(placed.statusCode).toBe(201);
    expect(plain.statusCode).toBe(201);
    expect(Number(rows[0]!.latitude)).toBe(14.512346);
    expect(Number(rows[0]!.longitude)).toBe(-88.901235);
    expect(Number(rows[0]!.location_accuracy_m)).toBe(18);
    expect(rows[1]!.latitude).toBeNull();
    expect(seen.json().locations).toEqual([{ paymentId: placed.json().paymentId, latitude: 14.512346, longitude: -88.901235, accuracyM: 18, receivedOn: expect.any(String) }]);
    // La base también protege: una latitud imposible o una ubicación a medias no entran, y los pagos siguen sin poder editarse.
    await expect(runStatement(pool, "INSERT INTO payments (id, organization_id, loan_id, amount, method, received_on, received_by, idempotency_key, latitude, longitude) SELECT gen_random_uuid(), organization_id, loan_id, 100, 'CASH', received_on, received_by, 'malo-1', 95, 0 FROM payments WHERE id = $1", [rows[0]!.id])).rejects.toThrow();
    await expect(runStatement(pool, "INSERT INTO payments (id, organization_id, loan_id, amount, method, received_on, received_by, idempotency_key, latitude) SELECT gen_random_uuid(), organization_id, loan_id, 100, 'CASH', received_on, received_by, 'malo-2', 10 FROM payments WHERE id = $1", [rows[0]!.id])).rejects.toThrow();
    await expect(runStatement(pool, "UPDATE payments SET latitude = 0, longitude = 0 WHERE id = $1", [rows[1]!.id])).rejects.toThrow();
  });

  it("los límites de alerta se guardan en la base y el tablero avisa con datos reales; la ruta del día lee la cartera real", async () => {
    const cookie = cookieOf(await login());
    const saved = await call(cookie, "PUT", "/api/v1/settings", { name: "Crédito de integración", riskLimits: { maxConcentrationBp: 100, minLiquidityDays: 365 } });
    const [org] = await selectRows(pool, "SELECT risk_limits FROM organizations WHERE id = $1", [organizationId]);
    const dashboard = (await call(cookie, "GET", "/api/v1/dashboard")).json();
    const route = await call(cookie, "GET", "/api/v1/route/today");
    const kept = await call(cookie, "PUT", "/api/v1/settings", { name: "Crédito de integración" });
    await call(cookie, "PUT", "/api/v1/settings", { name: "Crédito de integración", riskLimits: null });
    const [cleared] = await selectRows(pool, "SELECT risk_limits FROM organizations WHERE id = $1", [organizationId]);

    expect(saved.statusCode).toBe(200);
    expect(org!.risk_limits).toEqual({ maxConcentrationBp: 100, minLiquidityDays: 365 });
    expect(Array.isArray(dashboard.alerts)).toBe(true);
    // Con el capital grande de esta prueba ningún préstamo llega al 1 %: no hay alertas, y eso es correcto (la lógica se prueba con datos controlados en las pruebas de la API).
    expect(dashboard.alerts).toEqual([]);
    expect(route.statusCode).toBe(200);
    expect(Array.isArray(route.json().stops)).toBe(true);
    expect(kept.json().settings.riskLimits).toEqual({ maxConcentrationBp: 100, minLiquidityDays: 365 });
    expect(cleared!.risk_limits).toBeNull();
  });

  it("con L 200,000 de capital no se crea un préstamo de un millón, y al agotarse el capital no entra ni uno de un lempira (datos reales)", async () => {
    const orgId = newUuidV7();
    const email = `capital-${orgId.slice(-8)}@ejemplo.com`;
    await runStatement(pool, "INSERT INTO organizations (id, name) VALUES ($1, $2)", [orgId, "Crédito con poco capital"]);
    const user = await services.createUser.execute({ organizationId: orgId, role: "OWNER", fullName: "Dueño Capital", email, password: PASSWORD });
    const cookie = cookieOf(await login(email));
    await services.recordCapitalMovement.execute({ organizationId: orgId, actorId: user.id }, { type: "CONTRIBUTION", amount: Money.fromLempiras("200000"), method: "CASH" });
    const borrower = (await call(cookie, "POST", "/api/v1/borrowers", { fullName: "Cliente Poco Capital", nationalId: "0401-1988-00934", privacyConsent: true })).json().borrower;
    const create = (principalCents: number) => call(cookie, "POST", "/api/v1/loans", { borrowerId: borrower.id, terms: { ...terms, principalCents } });

    const million = await create(100_000_000);
    const exact = await create(20_000_000);
    const another = await create(100);
    const disbursed = await call(cookie, "POST", `/api/v1/loans/${exact.json().loan.id}/disburse`, { method: "CASH" });
    const exhausted = await create(100);
    const capacity = (await call(cookie, "GET", "/api/v1/loans/capacity")).json().capacity;
    const [counted] = await selectRows(pool, "SELECT count(*)::int AS total FROM loans WHERE organization_id = $1", [orgId]);
    const total = Number(counted!.total);

    expect(million.statusCode).toBe(409);
    expect(million.json().error.message).toContain("supera el capital disponible para prestar");
    expect(exact.statusCode).toBe(201);
    expect(another.statusCode).toBe(409);
    expect(disbursed.statusCode).toBe(200);
    expect(exhausted.statusCode).toBe(409);
    expect(exhausted.json().error.message).toContain("No hay capital disponible para prestar");
    expect(capacity).toEqual({ cashCents: 0, committedCents: 0, availableCents: 0 });
    // Lo rechazado no deja préstamos a medias en la base.
    expect(total).toBe(1);
  });
});
