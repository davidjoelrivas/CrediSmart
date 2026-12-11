import { pageOf, slicePage } from "../paging";
import {
  assignPortfolioRequest,
  collectorResultsQuery,
  reassignPortfolioRequest,
  DEFAULT_PAGE_SIZE,
  accountingReportQuery,
  approveLoanRequest,
  capitalMovementRequest,
  borrowerSearchQuery,
  decideSubmissionRequest,
  createBorrowerRequest,
  decidePaymentReportRequest,
  disburseLoanRequest,
  extendLoanRequest,
  EXPORT_KINDS,
  importPortfolioRequest,
  logContactRequest,
  loanListQuery,
  addPaymentAccountRequest,
  writeOffLoanRequest,
  updateSettingsRequest,
  createLoanRequestRequest,
  decideLoanRequestRequest,
  reconcileStatementRequest,
  uploadAttachmentRequest,
  addReferenceRequest,
  saveChecklistRequest,
  setGuarantorRequest,
  portalAccessRequest,
  prescreeningFormRequest,
  publicApplyRequest,
  type PaymentResult,
  registerPaymentRequest,
  reportPaymentRequest,
  reversePaymentRequest,
  settleLoanRequest,
  simulateLoanRequest,
  updateBorrowerRequest,
} from "@app/contracts";
import { Money } from "@app/domain";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { ForbiddenError, NotFoundError } from "../../shared/application/errors";
import type { Permission } from "../../modules/identity/domain/user";
import type { OwnerType } from "../../modules/documents/domain/attachment";
import { renderCancellationPdf } from "../../modules/lending/infrastructure/cancellation-pdf";
import { renderContractPdf } from "../../modules/lending/infrastructure/contract-pdf";
import { renderReceiptPdf } from "../../modules/collections/infrastructure/receipt-pdf";
import type { AppConfig } from "../config";
import { approveInputOf, simulationView, termsFromRequest } from "../presenters";
import { authorize, contextOf, requireSession } from "../security";
import type { Services } from "../services";

const idParams = z.object({ id: z.uuid() });

/** Un archivo de 2 MB en base64 pesa unos 2.8 MB; este tope solo se abre en las rutas de subida. */
const UPLOAD_OPTIONS = { bodyLimit: 3_300_000, config: { rateLimit: { max: 30, timeWindow: "1 minute" } } };
const uploadWithoutKind = uploadAttachmentRequest.omit({ kind: true });

/** Qué permiso hace falta para ver o quitar un archivo, según a qué pertenece. */
const FILE_PERMISSIONS: Record<OwnerType, { view: Permission; remove: Permission | null }> = {
  BORROWER: { view: "borrowers:read", remove: "borrowers:write" },
  LOAN: { view: "loans:read", remove: "loans:approve" },
  PAYMENT_REPORT: { view: "payments:register", remove: null },
};
const codeParams = z.object({ code: z.string().min(6).max(64) });

export function registerBusinessRoutes(app: FastifyInstance, services: Services, config: AppConfig): void {
  // Un cobrador ve y toca solo los clientes de su cartera: lo ajeno responde 404, como lo de otro negocio. Los demás roles ven todo.
  const mine = {
    borrower: (request: FastifyRequest, id: string) => services.portfolio.requireBorrower(request.auth!, id),
    loan: (request: FastifyRequest, id: string) => services.portfolio.requireLoan(request.auth!, id),
    payment: (request: FastifyRequest, id: string) => services.portfolio.requirePayment(request.auth!, id),
    report: (request: FastifyRequest, id: string) => services.portfolio.requirePaymentReport(request.auth!, id),
    file: (request: FastifyRequest, id: string) => services.portfolio.requireFile(request.auth!, id),
    /** Deja solo lo de los clientes visibles (sin cambios si la persona ve todo). */
    async only<T>(request: FastifyRequest, items: T[], borrowerIdOf: (item: T) => string): Promise<T[]> {
      const visible = await services.portfolio.visibleBorrowerIds(request.auth!);
      return visible ? items.filter((item) => visible.has(borrowerIdOf(item))) : items;
    },
    /** Lo mismo, para listas que traen el préstamo y no el cliente. */
    async onlyLoans<T>(request: FastifyRequest, items: T[], loanIdOf: (item: T) => string): Promise<T[]> {
      const visible = await services.portfolio.visibleLoanIds(request.auth!);
      return visible ? items.filter((item) => visible.has(loanIdOf(item))) : items;
    },
  };

  // ---------- Tablero ----------
  app.get("/api/v1/dashboard", { preHandler: authorize(services, "reports:read") }, async (request) =>
    services.getDashboard.execute(contextOf(request)),
  );

  // ---------- Clientes ----------
  app.get("/api/v1/borrowers", { preHandler: authorize(services, "borrowers:read") }, async (request) => {
    const query = borrowerSearchQuery.parse(request.query);
    // Clientes acepta hasta 200 por vez (las listas para elegir un cliente); por omisión, una página de 25.
    const page = { limit: query.limit ?? DEFAULT_PAGE_SIZE, offset: query.offset ?? 0 };
    const context = contextOf(request);
    // Un cobrador siempre ve solo su cartera; el dueño puede filtrar por cobrador (o «sin cobrador»).
    const collectorId = services.portfolio.scopeOf(request.auth!) ?? (query.collector === "none" ? null : query.collector);
    const [borrowers, total] = await Promise.all([
      services.borrowerQueries.search(context, { text: query.q, collectorId, limit: page.limit, offset: page.offset }),
      services.borrowerQueries.count(context, query.q, collectorId),
    ]);
    return { borrowers, page: { total, limit: page.limit, offset: page.offset } };
  });

  app.post("/api/v1/borrowers", { preHandler: authorize(services, "borrowers:write") }, async (request, reply) => {
    const { alertAcknowledgement, ...body } = createBorrowerRequest.parse(request.body);
    const context = contextOf(request);
    // Red de confianza: si el DNI tiene una alerta de incumplimiento activa, el negocio decide, pero debe decir por qué sigue.
    await services.defaultAlerts.guardNewBorrower(context, body.nationalId, alertAcknowledgement);
    // Si lo registra un cobrador, el cliente nace en su cartera.
    const borrower = await services.createBorrower.execute(context, { ...body, collectorId: services.portfolio.scopeOf(request.auth!) ?? null });
    // Anti-suplantación: si ese DNI tiene cuenta en el mercado, a esa persona le llega un aviso.
    await services.defaultAlerts.notifyIdentityOwner(context, body.nationalId);
    void reply.status(201);
    return { borrower };
  });

  app.get("/api/v1/borrowers/:id", { preHandler: authorize(services, "borrowers:read") }, async (request) => {
    const { id } = idParams.parse(request.params);
    await mine.borrower(request, id);
    return { borrower: await services.borrowerQueries.get(contextOf(request), id) };
  });

  // Guía de riesgo explicable: solo el historial de pagos de esa persona, con los motivos a la vista. No decide nada.
  app.get("/api/v1/borrowers/:id/risk", { preHandler: authorize(services, "borrowers:read") }, async (request) => {
    const { id } = idParams.parse(request.params);
    await mine.borrower(request, id);
    return { risk: await services.riskQueries.forBorrower(contextOf(request), id) };
  });

  // El dueño da acceso al portal a un cliente: se devuelve la contraseña provisional UNA sola vez.
  app.post("/api/v1/borrowers/:id/portal-access", { preHandler: authorize(services, "users:manage") }, async (request, reply) => {
    const { id } = idParams.parse(request.params);
    const body = portalAccessRequest.parse(request.body ?? {});
    const access = await services.createPortalAccess.execute(contextOf(request), id, body);
    void reply.status(201);
    return { login: access.login, temporaryPassword: access.temporaryPassword };
  });

  app.patch("/api/v1/borrowers/:id", { preHandler: authorize(services, "borrowers:write") }, async (request) => {
    const { id } = idParams.parse(request.params);
    await mine.borrower(request, id);
    const body = updateBorrowerRequest.parse(request.body);
    return { borrower: await services.updateBorrower.execute(contextOf(request), { borrowerId: id, ...body }) };
  });

  // ---------- Préstamos ----------
  app.post("/api/v1/loans/simulate", { preHandler: authorize(services, "loans:simulate") }, async (request) => {
    const body = simulateLoanRequest.parse(request.body);
    const simulation = await services.simulateLoan.execute(contextOf(request), termsFromRequest(body.terms));
    return simulationView(simulation);
  });

  app.get("/api/v1/loans", { preHandler: authorize(services, "loans:read") }, async (request) => {
    const query = loanListQuery.parse(request.query);
    // Los atrasados (Cobranza) se calculan sobre toda la cartera: se devuelven completos, porque sus totales los necesitan.
    const visible = await services.portfolio.visibleBorrowerIds(request.auth!);
    if (query.overdue) {
      const loans = await services.loanQueries.list(contextOf(request), { status: query.status, borrowerId: query.borrowerId, overdueOnly: true, borrowerIds: visible });
      return { loans, page: { total: loans.length, limit: loans.length, offset: 0 } };
    }
    const page = pageOf(request.query);
    const { loans, total } = await services.loanQueries.page(contextOf(request), { status: query.status, borrowerId: query.borrowerId, collectorId: services.portfolio.scopeOf(request.auth!) }, page.limit, page.offset);
    return { loans, page: { total, limit: page.limit, offset: page.offset } };
  });

  app.post("/api/v1/loans", { preHandler: authorize(services, "loans:approve") }, async (request, reply) => {
    const body = approveLoanRequest.parse(request.body);
    const context = contextOf(request);
    const loan = await services.approveLoan.execute(context, approveInputOf(body));
    void reply.status(201);
    return { loan: await services.loanQueries.get(context, loan.id) };
  });

  // Cuánto se puede prestar hoy (para mostrarlo al crear un préstamo).
  app.get("/api/v1/loans/capacity", { preHandler: authorize(services, "loans:approve") }, async (request) => ({
    capacity: await services.loanQueries.capacity(contextOf(request)),
  }));

  app.get("/api/v1/loans/:id", { preHandler: authorize(services, "loans:read") }, async (request) => {
    const { id } = idParams.parse(request.params);
    await mine.loan(request, id);
    return { loan: await services.loanQueries.get(contextOf(request), id) };
  });

  app.get("/api/v1/loans/:id/contract.pdf", { preHandler: authorize(services, "loans:approve") }, async (request, reply) => {
    const { id } = idParams.parse(request.params);
    const contract = await services.contractQueries.forLoan(contextOf(request), id);
    const pdf = await renderContractPdf(contract, await services.branding.forPdf(contextOf(request).organizationId));
    return reply
      .header("content-type", "application/pdf")
      .header("content-disposition", `inline; filename="Contrato-${contract.loanCode}.pdf"`)
      .send(pdf);
  });

  app.get("/api/v1/loans/:id/cancellation.pdf", { preHandler: authorize(services, "loans:read") }, async (request, reply) => {
    const { id } = idParams.parse(request.params);
    await mine.loan(request, id);
    const pdf = await renderCancellationPdf(await services.cancellationQueries.forLoan(contextOf(request), id), await services.branding.forPdf(contextOf(request).organizationId));
    return reply.header("content-type", "application/pdf").header("content-disposition", `inline; filename="Constancia-${id}.pdf"`).send(pdf);
  });

  app.get("/api/v1/loans/:id/settlement", { preHandler: authorize(services, "payments:register") }, async (request) => {
    const { id } = idParams.parse(request.params);
    await mine.loan(request, id);
    return services.earlySettlement.quote(contextOf(request), id);
  });

  app.post("/api/v1/loans/:id/settle", { preHandler: authorize(services, "loans:settle") }, async (request, reply) => {
    const { id } = idParams.parse(request.params);
    const body = settleLoanRequest.parse(request.body);
    const result = await services.earlySettlement.settle(contextOf(request), {
      loanId: id,
      method: body.method,
      expectedTotal: Money.fromCents(body.expectedTotalCents),
      reference: body.reference,
      idempotencyKey: body.idempotencyKey,
    });
    void reply.status(result.replayed ? 200 : 201);
    const response: PaymentResult = {
      paymentId: result.payment.id,
      replayed: result.replayed,
      receipt: { folio: result.receipt.folio, verificationCode: result.receipt.verificationCode },
      loanStatus: result.loan.status,
    };
    return response;
  });

  app.post("/api/v1/loans/:id/extend", { preHandler: authorize(services, "loans:extend") }, async (request) => {
    const { id } = idParams.parse(request.params);
    const body = extendLoanRequest.parse(request.body);
    const context = contextOf(request);
    await services.extendLoan.execute(context, { loanId: id, ...body });
    return { loan: await services.loanQueries.get(context, id) };
  });

  app.post("/api/v1/loans/:id/disburse", { preHandler: authorize(services, "loans:disburse") }, async (request) => {
    const { id } = idParams.parse(request.params);
    const body = disburseLoanRequest.parse(request.body);
    const context = contextOf(request);
    await services.disburseLoan.execute(context, { loanId: id, method: body.method });
    return { loan: await services.loanQueries.get(context, id) };
  });

  // ---------- Archivos adjuntos: documentos del cliente, contrato firmado y comprobantes ----------
  app.get("/api/v1/borrowers/:id/documents", { preHandler: authorize(services, "borrowers:read") }, async (request) => {
    const { id } = idParams.parse(request.params);
    await mine.borrower(request, id);
    return { documents: await services.attachmentQueries.forOwner(contextOf(request), "BORROWER", id) };
  });

  app.post("/api/v1/borrowers/:id/documents", { ...UPLOAD_OPTIONS, preHandler: authorize(services, "borrowers:write") }, async (request, reply) => {
    const { id } = idParams.parse(request.params);
    await mine.borrower(request, id);
    const body = uploadAttachmentRequest.parse(request.body);
    void reply.status(201);
    return { document: await services.attachments.uploadForStaff(contextOf(request), { ownerType: "BORROWER", ownerId: id, ...body }) };
  });

  app.get("/api/v1/loans/:id/signed-contracts", { preHandler: authorize(services, "loans:read") }, async (request) => {
    const { id } = idParams.parse(request.params);
    await mine.loan(request, id);
    return { documents: await services.attachmentQueries.forOwner(contextOf(request), "LOAN", id) };
  });

  app.post("/api/v1/loans/:id/signed-contracts", { ...UPLOAD_OPTIONS, preHandler: authorize(services, "loans:approve") }, async (request, reply) => {
    const { id } = idParams.parse(request.params);
    const body = uploadWithoutKind.parse(request.body);
    void reply.status(201);
    return { document: await services.attachments.uploadForStaff(contextOf(request), { ownerType: "LOAN", ownerId: id, kind: "SIGNED_CONTRACT", ...body }) };
  });

  app.get("/api/v1/files/:id", { preHandler: requireSession(services) }, async (request, reply) => {
    const { id } = idParams.parse(request.params);
    const context = contextOf(request);
    const ownerType = await services.attachmentQueries.ownerTypeOf(context, id);
    if (!ownerType) {
      throw new NotFoundError("Archivo", id);
    }
    if (!request.auth!.permissions.includes(FILE_PERMISSIONS[ownerType].view)) {
      throw new ForbiddenError();
    }
    await mine.file(request, id);
    const file = await services.attachmentQueries.download(context, id);
    return sendFile(reply, file);
  });

  app.delete("/api/v1/files/:id", { preHandler: requireSession(services) }, async (request, reply) => {
    const { id } = idParams.parse(request.params);
    const context = contextOf(request);
    const ownerType = await services.attachmentQueries.ownerTypeOf(context, id);
    if (!ownerType) {
      throw new NotFoundError("Archivo", id);
    }
    const permission = FILE_PERMISSIONS[ownerType].remove;
    if (!permission || !request.auth!.permissions.includes(permission)) {
      throw new ForbiddenError();
    }
    await mine.file(request, id);
    await services.attachments.remove(context, id);
    return reply.status(204).send();
  });

  app.post("/api/v1/portal/payment-reports/:id/voucher", { ...UPLOAD_OPTIONS, preHandler: authorize(services, "payments:report") }, async (request, reply) => {
    const { id } = idParams.parse(request.params);
    const body = uploadWithoutKind.parse(request.body);
    void reply.status(201);
    return { document: await services.attachments.uploadVoucher(contextOf(request), id, body) };
  });

  app.get("/api/v1/portal/payment-reports/:id/voucher", { preHandler: authorize(services, "payments:report") }, async (request, reply) => {
    const { id } = idParams.parse(request.params);
    return sendFile(reply, await services.attachmentQueries.voucherOfMyReport(contextOf(request), id));
  });

  // ---------- Referencias del cliente y fiador del préstamo ----------
  app.get("/api/v1/borrowers/:id/references", { preHandler: authorize(services, "borrowers:read") }, async (request) => {
    const { id } = idParams.parse(request.params);
    await mine.borrower(request, id);
    return { references: await services.referenceQueries.forBorrower(contextOf(request), id) };
  });

  app.post("/api/v1/borrowers/:id/references", { preHandler: authorize(services, "borrowers:write") }, async (request, reply) => {
    const { id } = idParams.parse(request.params);
    await mine.borrower(request, id);
    const body = addReferenceRequest.parse(request.body);
    void reply.status(201);
    return { reference: await services.borrowerReferences.add(contextOf(request), { borrowerId: id, ...body }) };
  });

  app.delete("/api/v1/borrowers/:id/references/:referenceId", { preHandler: authorize(services, "borrowers:write") }, async (request, reply) => {
    const { id, referenceId } = z.object({ id: z.uuid(), referenceId: z.uuid() }).parse(request.params);
    await mine.borrower(request, id);
    await services.borrowerReferences.remove(contextOf(request), id, referenceId);
    return reply.status(204).send();
  });

  app.get("/api/v1/loans/:id/guarantor", { preHandler: authorize(services, "loans:read") }, async (request) => {
    const { id } = idParams.parse(request.params);
    await mine.loan(request, id);
    return { guarantor: await services.guarantorQueries.forLoan(contextOf(request), id) };
  });

  app.put("/api/v1/loans/:id/guarantor", { preHandler: authorize(services, "loans:approve") }, async (request) => {
    const { id } = idParams.parse(request.params);
    const body = setGuarantorRequest.parse(request.body);
    return { guarantor: await services.guarantorService.set(contextOf(request), { loanId: id, ...body }) };
  });

  app.delete("/api/v1/loans/:id/guarantor", { preHandler: authorize(services, "loans:approve") }, async (request, reply) => {
    const { id } = idParams.parse(request.params);
    await services.guarantorService.remove(contextOf(request), id);
    return reply.status(204).send();
  });

  app.post("/api/v1/loans/:id/write-off", { preHandler: authorize(services, "loans:writeoff") }, async (request) => {
    const { id } = idParams.parse(request.params);
    const body = writeOffLoanRequest.parse(request.body);
    const context = contextOf(request);
    await services.writeOffLoan.execute(context, { loanId: id, reason: body.reason });
    return { loan: await services.loanQueries.get(context, id) };
  });

  // ---------- Contactos de cobranza y promesas de pago ----------
  app.get("/api/v1/loans/:id/contacts", { preHandler: authorize(services, "loans:read") }, async (request) => {
    const { id } = idParams.parse(request.params);
    await mine.loan(request, id);
    return { contacts: await services.contactQueries.forLoan(contextOf(request), id) };
  });

  app.post("/api/v1/loans/:id/contacts", { preHandler: authorize(services, "collections:contact") }, async (request, reply) => {
    const { id } = idParams.parse(request.params);
    await mine.loan(request, id);
    const body = logContactRequest.parse(request.body);
    void reply.status(201);
    return {
      contact: await services.logContact.execute(contextOf(request), {
        loanId: id,
        channel: body.channel,
        outcome: body.outcome,
        note: body.note,
        promisedOn: body.promisedOn,
        promisedAmount: body.promisedAmountCents === undefined ? undefined : Money.fromCents(body.promisedAmountCents),
      }),
    };
  });

  // Los contactos más recientes (ya acotados): Cobranza los usa para mostrar el último contacto de cada atrasado, no como lista.
  app.get("/api/v1/contacts", { preHandler: authorize(services, "loans:read") }, async (request) => ({
    contacts: await mine.onlyLoans(request, await services.contactQueries.recent(contextOf(request)), (contact) => contact.loanId),
  }));

  // ---------- Copia de los datos (JSON) ----------
  app.get("/api/v1/backup", { preHandler: authorize(services, "data:export"), config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (request, reply) => {
    const file = await services.backupData.execute(contextOf(request));
    return reply
      .header("content-type", "application/json; charset=utf-8")
      .header("content-disposition", `attachment; filename="${file.filename}"`)
      .header("cache-control", "no-store")
      .send(file.content);
  });

  // ---------- Exportación de datos (CSV) ----------
  app.get("/api/v1/export/:kind", { preHandler: authorize(services, "data:export") }, async (request, reply) => {
    const { kind } = z.object({ kind: z.enum(EXPORT_KINDS) }).parse(request.params);
    const file = await services.exportData.execute(contextOf(request), kind);
    return reply
      .header("content-type", "text/csv; charset=utf-8")
      .header("content-disposition", `attachment; filename="${file.filename}"`)
      .header("cache-control", "no-store")
      .send(file.content);
  });

  // ---------- Contabilidad y capital ----------
  app.get("/api/v1/accounting/report", { preHandler: authorize(services, "accounting:read") }, async (request) => {
    const query = accountingReportQuery.parse(request.query);
    return services.accountingQueries.report(contextOf(request), query);
  });

  app.post("/api/v1/capital", { preHandler: authorize(services, "capital:manage") }, async (request, reply) => {
    const body = capitalMovementRequest.parse(request.body);
    const result = await services.recordCapitalMovement.execute(contextOf(request), {
      type: body.type,
      amount: Money.fromCents(body.amountCents),
      method: body.method,
      date: body.date,
      note: body.note,
    });
    void reply.status(201);
    return result;
  });

  // ---------- Carga de cartera existente ----------
  app.post("/api/v1/import/portfolio", { preHandler: authorize(services, "portfolio:import") }, async (request) => {
    const body = importPortfolioRequest.parse(request.body);
    return services.importPortfolio.execute(contextOf(request), body);
  });

  // ---------- Pagos y recibos ----------
  app.post("/api/v1/payments", { preHandler: authorize(services, "payments:register") }, async (request, reply) => {
    const body = registerPaymentRequest.parse(request.body);
    await mine.loan(request, body.loanId);
    const result = await services.registerPayment.execute(contextOf(request), {
      loanId: body.loanId,
      amount: Money.fromCents(body.amountCents),
      method: body.method,
      reference: body.reference,
      receivedOn: body.receivedOn,
      idempotencyKey: body.idempotencyKey,
      location: body.location,
    });
    void reply.status(result.replayed ? 200 : 201);
    const response: PaymentResult = {
      paymentId: result.payment.id,
      replayed: result.replayed,
      receipt: { folio: result.receipt.folio, verificationCode: result.receipt.verificationCode },
      loanStatus: result.loan.status,
    };
    return response;
  });

  app.post("/api/v1/payments/:id/reverse", { preHandler: authorize(services, "payments:reverse") }, async (request) => {
    const { id } = idParams.parse(request.params);
    const body = reversePaymentRequest.parse(request.body);
    const result = await services.reversePayment.execute(contextOf(request), { paymentId: id, reason: body.reason });
    return { reversalId: result.reversal.id, loanStatus: result.loan.status };
  });

  app.get("/api/v1/payments/:id/receipt", { preHandler: authorize(services, "loans:read") }, async (request) => {
    const { id } = idParams.parse(request.params);
    await mine.payment(request, id);
    return { receipt: await services.receiptQueries.forPayment(contextOf(request), id) };
  });

  app.get("/api/v1/payments/:id/receipt.pdf", { preHandler: authorize(services, "loans:read") }, async (request, reply) => {
    const { id } = idParams.parse(request.params);
    await mine.payment(request, id);
    const receipt = await services.receiptQueries.forPayment(contextOf(request), id);
    const pdf = await renderReceiptPdf(receipt, config.publicBaseUrl, await services.branding.forPdf(contextOf(request).organizationId));
    return reply
      .header("content-type", "application/pdf")
      .header("content-disposition", `inline; filename="${receipt.folio}.pdf"`)
      .send(pdf);
  });

  // ---------- Mora y bitácora ----------
  app.post("/api/v1/late-fees/accrue", { preHandler: authorize(services, "late-fees:run") }, async (request) =>
    services.accrueLateFees.execute(contextOf(request)),
  );

  app.get("/api/v1/audit", { preHandler: authorize(services, "audit:read") }, async (request) => {
    const { organizationId } = contextOf(request);
    const page = pageOf(request.query);
    const [{ records, total }, chain] = await Promise.all([
      services.auditReader.page(organizationId, page.limit, page.offset),
      services.auditReader.verify(organizationId),
    ]);
    return { records, page: { total, limit: page.limit, offset: page.offset }, chainValid: chain.valid, brokenAtSequence: chain.brokenAtSequence ?? null };
  });

  // ---------- Portal del cliente ----------
  app.get("/api/v1/portal/loans", { preHandler: authorize(services, "portal:read") }, async (request) => {
    const borrowerId = request.auth!.borrowerId;
    if (!borrowerId) {
      throw new NotFoundError("Cliente", "(sin vincular)");
    }
    return { loans: await services.loanQueries.list(contextOf(request), { borrowerId }) };
  });

  app.get("/api/v1/portal/loans/:id", { preHandler: authorize(services, "portal:read") }, async (request) => {
    const { id } = idParams.parse(request.params);
    const loan = await services.loanQueries.get(contextOf(request), id);
    // Un cliente solo puede ver sus propios préstamos; para los demás, el préstamo "no existe".
    if (loan.borrowerId !== request.auth!.borrowerId) {
      throw new NotFoundError("Préstamo", id);
    }
    return { loan };
  });

  app.get("/api/v1/portal/payments/:id/receipt.pdf", { preHandler: authorize(services, "portal:read") }, async (request, reply) => {
    const { id } = idParams.parse(request.params);
    const receipt = await services.receiptQueries.forBorrower(contextOf(request), request.auth!.borrowerId ?? "", id);
    const pdf = await renderReceiptPdf(receipt, config.publicBaseUrl, await services.branding.forPdf(contextOf(request).organizationId));
    return reply
      .header("content-type", "application/pdf")
      .header("content-disposition", `inline; filename="${receipt.folio}.pdf"`)
      .send(pdf);
  });

  app.get("/api/v1/portal/loans/:id/contract.pdf", { preHandler: authorize(services, "portal:read") }, async (request, reply) => {
    const { id } = idParams.parse(request.params);
    const loan = await services.loanQueries.get(contextOf(request), id);
    if (loan.borrowerId !== request.auth!.borrowerId) {
      throw new NotFoundError("Préstamo", id);
    }
    const contract = await services.contractQueries.forLoan(contextOf(request), id);
    const pdf = await renderContractPdf(contract, await services.branding.forPdf(contextOf(request).organizationId));
    return reply
      .header("content-type", "application/pdf")
      .header("content-disposition", `inline; filename="Contrato-${contract.loanCode}.pdf"`)
      .send(pdf);
  });

  app.get("/api/v1/portal/loans/:id/cancellation.pdf", { preHandler: authorize(services, "portal:read") }, async (request, reply) => {
    const { id } = idParams.parse(request.params);
    const loan = await services.loanQueries.get(contextOf(request), id);
    if (loan.borrowerId !== request.auth!.borrowerId) {
      throw new NotFoundError("Préstamo", id);
    }
    const pdf = await renderCancellationPdf(await services.cancellationQueries.forLoan(contextOf(request), id), await services.branding.forPdf(contextOf(request).organizationId));
    return reply.header("content-type", "application/pdf").header("content-disposition", `inline; filename="Constancia-${loan.code}.pdf"`).send(pdf);
  });

  // Cuentas del prestamista donde el cliente puede depositar: solo las activas.
  app.get("/api/v1/portal/payment-accounts", { preHandler: authorize(services, "portal:read") }, async (request) => ({
    accounts: await services.paymentAccountQueries.list(contextOf(request), { activeOnly: true }),
  }));

  // ---------- Configuración del negocio ----------
  app.get("/api/v1/settings", { preHandler: authorize(services, "settings:manage") }, async (request) => ({
    settings: await services.settingsQueries.get(contextOf(request)),
  }));

  // Quien crea o simula préstamos solo necesita los valores iniciales, no los datos legales ni el tope.
  app.get("/api/v1/settings/loan-defaults", { preHandler: authorize(services, "loans:simulate") }, async (request) => ({
    loanDefaults: (await services.settingsQueries.get(contextOf(request))).loanDefaults,
  }));

  app.put("/api/v1/settings", { preHandler: authorize(services, "settings:manage") }, async (request) => {
    const body = updateSettingsRequest.parse(request.body);
    return { settings: await services.updateSettings.execute(contextOf(request), body) };
  });

  // ---------- Cuentas para recibir pagos (las administra el dueño) ----------
  app.get("/api/v1/payment-accounts", { preHandler: authorize(services, "accounts:manage") }, async (request) => ({
    accounts: await services.paymentAccountQueries.list(contextOf(request), { activeOnly: false }),
  }));

  app.post("/api/v1/payment-accounts", { preHandler: authorize(services, "accounts:manage") }, async (request, reply) => {
    const body = addPaymentAccountRequest.parse(request.body);
    void reply.status(201);
    return { account: await services.paymentAccounts.add(contextOf(request), body) };
  });

  app.delete("/api/v1/payment-accounts/:id", { preHandler: authorize(services, "accounts:manage") }, async (request, reply) => {
    const { id } = idParams.parse(request.params);
    await services.paymentAccounts.deactivate(contextOf(request), id);
    return reply.status(204).send();
  });

  // ---------- Pedidos de préstamo (el cliente pide, una persona decide) ----------
  app.post("/api/v1/portal/loan-requests", { preHandler: authorize(services, "loans:request") }, async (request, reply) => {
    const body = createLoanRequestRequest.parse(request.body);
    const borrowerId = request.auth!.borrowerId;
    if (!borrowerId) {
      throw new NotFoundError("Cliente", "(sin vincular)");
    }
    void reply.status(201);
    return {
      request: await services.loanRequests.request(contextOf(request), {
        borrowerId,
        amount: Money.fromCents(body.amountCents),
        installments: body.installments,
        paymentFrequency: body.paymentFrequency,
        purpose: body.purpose,
      }),
    };
  });

  app.get("/api/v1/portal/loan-requests", { preHandler: authorize(services, "loans:request") }, async (request) => ({
    requests: await services.loanRequestQueries.mine(contextOf(request)),
  }));

  app.post("/api/v1/portal/loan-requests/:id/cancel", { preHandler: authorize(services, "loans:request") }, async (request, reply) => {
    const { id } = idParams.parse(request.params);
    await services.loanRequests.cancel(contextOf(request), id);
    return reply.status(204).send();
  });

  app.get("/api/v1/loan-requests", { preHandler: authorize(services, "requests:read") }, async (request) => {
    const query = z.object({ status: z.enum(["PENDING", "APPROVED", "REJECTED", "CANCELLED"]).optional() }).parse(request.query);
    const requests = await mine.only(request, await services.loanRequestQueries.forStaff(contextOf(request), query), (item) => item.borrowerId);
    const { items, page } = slicePage(requests, pageOf(request.query));
    return { requests: items, page };
  });

  app.post("/api/v1/loan-requests/:id/decision", { preHandler: authorize(services, "loans:approve") }, async (request) => {
    const { id } = idParams.parse(request.params);
    const body = decideLoanRequestRequest.parse(request.body);
    return { request: await services.loanRequests.decide(contextOf(request), { id, decision: body.decision, note: body.note }) };
  });

  // ---------- Precalificación ----------
  app.get("/api/v1/prescreening", { preHandler: authorize(services, "prescreening:read") }, async (request) => {
    const query = z.object({ status: z.enum(["NEW", "DECIDED"]).optional() }).parse(request.query);
    const { items, page } = slicePage(await services.prescreeningQueries.list(contextOf(request), query), pageOf(request.query));
    return { submissions: items, page };
  });

  // El prestamista registra una solicitud que le llegó por chat o llamada.
  app.post("/api/v1/prescreening", { preHandler: authorize(services, "prescreening:read") }, async (request, reply) => {
    const body = publicApplyRequest.parse(request.body);
    void reply.status(201);
    return services.submitPrescreening.executeForStaff(contextOf(request), body);
  });

  app.get("/api/v1/prescreening/form", { preHandler: authorize(services, "prescreening:read") }, async (request) => ({
    form: await services.prescreeningQueries.formFor(contextOf(request)),
  }));

  app.put("/api/v1/prescreening/form", { preHandler: authorize(services, "prescreening:decide") }, async (request) => {
    const body = prescreeningFormRequest.parse(request.body);
    return {
      form: await services.saveFormTemplate.execute(contextOf(request), {
        questions: body.questions.map((question) => ({ ...question, options: question.options })),
        rules: body.rules,
        thresholds: body.thresholds,
      }),
    };
  });

  app.get("/api/v1/prescreening/:id", { preHandler: authorize(services, "prescreening:read") }, async (request) => {
    const { id } = idParams.parse(request.params);
    return { submission: await services.prescreeningQueries.get(contextOf(request), id) };
  });

  app.get("/api/v1/prescreening/:id/checklist", { preHandler: authorize(services, "prescreening:read") }, async (request) => {
    const { id } = idParams.parse(request.params);
    return { checklist: await services.interviewChecklist.get(contextOf(request), id) };
  });

  app.put("/api/v1/prescreening/:id/checklist", { preHandler: authorize(services, "prescreening:read") }, async (request) => {
    const { id } = idParams.parse(request.params);
    const body = saveChecklistRequest.parse(request.body);
    return { checklist: await services.interviewChecklist.save(contextOf(request), id, body.checked) };
  });

  app.post("/api/v1/prescreening/:id/decision", { preHandler: authorize(services, "prescreening:decide") }, async (request) => {
    const { id } = idParams.parse(request.params);
    const body = decideSubmissionRequest.parse(request.body);
    return {
      submission: await services.decideSubmission.execute(contextOf(request), {
        submissionId: id,
        decision: body.decision,
        note: body.note,
      }),
    };
  });

  // ---------- Solicitud pública (sin sesión) ----------
  const slugParams = z.object({ slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(60) });

  app.get("/api/v1/public/apply/:slug", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } }, async (request) => {
    const { slug } = slugParams.parse(request.params);
    return services.getPublicForm.execute(slug);
  });

  app.post(
    "/api/v1/public/apply/:slug",
    // Cualquiera puede enviar, así que se limita por IP para evitar que alguien llene la bandeja de basura.
    { config: { rateLimit: { max: 10, timeWindow: "1 hour" } } },
    async (request, reply) => {
      const { slug } = slugParams.parse(request.params);
      const body = publicApplyRequest.parse(request.body);
      void reply.status(201);
      return services.submitPrescreening.execute({ slug, ...body });
    },
  );

  // ---------- Pagos reportados por el cliente ----------
  app.post("/api/v1/portal/payment-reports", { preHandler: authorize(services, "payments:report") }, async (request, reply) => {
    const body = reportPaymentRequest.parse(request.body);
    const borrowerId = request.auth!.borrowerId;
    if (!borrowerId) {
      throw new NotFoundError("Cliente", "(sin vincular)");
    }
    void reply.status(201);
    return {
      report: await services.reportPayment.execute(contextOf(request), {
        borrowerId,
        loanId: body.loanId,
        amount: Money.fromCents(body.amountCents),
        method: body.method,
        reference: body.reference,
        paidOn: body.paidOn,
        note: body.note,
      }),
    };
  });

  app.get("/api/v1/portal/payment-reports", { preHandler: authorize(services, "payments:report") }, async (request) => ({
    reports: await services.paymentReportQueries.mine(contextOf(request)),
  }));

  app.get("/api/v1/payment-reports", { preHandler: authorize(services, "payments:register") }, async (request) => {
    const query = z.object({ status: z.enum(["PENDING", "APPROVED", "REJECTED"]).optional() }).parse(request.query);
    const reports = await mine.onlyLoans(request, await services.paymentReportQueries.forStaff(contextOf(request), query), (report) => report.loanId);
    const { items, page } = slicePage(reports, pageOf(request.query));
    return { reports: items, page };
  });

  // Ruta del día de quien cobra: a quién ver hoy, en orden. Solo lectura.
  app.get("/api/v1/route/today", { preHandler: authorize(services, "collections:contact") }, async (request) => ({
    stops: await mine.only(request, await services.routeQueries.today(contextOf(request)), (stop) => stop.borrowerId),
  }));

  // ---------- Cartera de los cobradores ----------
  // El dueño asigna clientes a un cobrador (o los deja sin cobrador).
  app.post("/api/v1/borrowers/assign", { preHandler: authorize(services, "users:manage") }, async (request) => {
    const body = assignPortfolioRequest.parse(request.body);
    return services.assignPortfolio.execute(contextOf(request), body);
  });

  // Toda la cartera de un cobrador pasa a otro (cuando alguien se va o cambia de zona).
  app.post("/api/v1/collectors/:id/reassign", { preHandler: authorize(services, "users:manage") }, async (request) => {
    const { id } = idParams.parse(request.params);
    const body = reassignPortfolioRequest.parse(request.body);
    return services.reassignPortfolio.execute(contextOf(request), { fromCollectorId: id, toCollectorId: body.toCollectorId });
  });

  // Resultados de cada cobrador en un mes: el dueño y el contador.
  app.get("/api/v1/collectors/results", { preHandler: authorize(services, "accounting:read") }, async (request) => {
    const query = collectorResultsQuery.parse(request.query);
    return { results: await services.collectorResults.execute(contextOf(request), query.month) };
  });

  // Dónde se cobró cada pago de un préstamo. Solo el dueño: es información de las personas que cobran.
  app.get("/api/v1/loans/:id/locations", { preHandler: authorize(services, "payments:locate") }, async (request) => {
    const { id } = idParams.parse(request.params);
    return { locations: await services.paymentLocationQueries.forLoan(contextOf(request), id) };
  });

  // Conciliación bancaria: compara el estado de cuenta (CSV) con los pagos y avisos. Solo lectura: no registra nada.
  app.post(
    "/api/v1/reconciliation",
    { bodyLimit: 1_300_000, config: { rateLimit: { max: 20, timeWindow: "1 minute" } }, preHandler: authorize(services, "reconciliation:read") },
    async (request) => {
      const body = reconcileStatementRequest.parse(request.body);
      return { reconciliation: await services.bankReconciliation.execute(contextOf(request), body.csv) };
    },
  );

  app.post("/api/v1/payment-reports/:id/decision", { preHandler: authorize(services, "payments:register") }, async (request) => {
    const { id } = idParams.parse(request.params);
    await mine.report(request, id);
    const body = decidePaymentReportRequest.parse(request.body);
    return {
      report: await services.decidePaymentReport.execute(contextOf(request), { reportId: id, decision: body.decision, note: body.note }),
    };
  });

  // ---------- Verificación pública del QR ----------
  app.get(
    "/api/v1/public/receipts/:code",
    { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } },
    async (request, reply) => {
      const { code } = codeParams.parse(request.params);
      const verification = await services.receiptQueries.verify(code);
      if (!verification) {
        void reply.status(404);
        return { valid: false };
      }
      return verification;
    },
  );
}

/** Entrega un archivo guardado. El tipo es el real (comprobado al subirlo) y el navegador no puede reinterpretarlo. */
function sendFile(reply: FastifyReply, file: { filename: string; contentType: string; content: Buffer }) {
  return reply
    .header("content-type", file.contentType)
    .header("content-disposition", `inline; filename="${file.filename.replace(/["\\]/g, "")}"`)
    .header("x-content-type-options", "nosniff")
    .send(file.content);
}
