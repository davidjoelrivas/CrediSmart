import {
  acceptOfferRequest,
  accountingReportQuery,
  addPaymentAccountRequest,
  addReferenceRequest,
  applicantRegisterRequest,
  approveLoanRequest,
  borrowerSearchQuery,
  capitalMovementRequest,
  changePasswordRequest,
  closeCreditRequestRequest,
  createBorrowerRequest,
  createLoanRequestRequest,
  createUserRequest,
  creditOfferRequest,
  creditRequestRequest,
  generateInvoicesRequest,
  INVOICE_FILTERS,
  payInvoiceRequest,
  setPlanPricesRequest,
  voidInvoiceRequest,
  decideLoanRequestRequest,
  decidePaymentReportRequest,
  decideSubmissionRequest,
  deleteAccountRequest,
  disburseLoanRequest,
  extendLoanRequest,
  importPortfolioRequest,
  lenderApplicationRequest,
  loanListQuery,
  loginRequest,
  logContactRequest,
  markNotificationsRequest,
  pageQuery,
  portalAccessRequest,
  prescreeningFormRequest,
  publicApplyRequest,
  reconcileStatementRequest,
  registerPaymentRequest,
  rejectLenderApplicationRequest,
  reportPaymentRequest,
  reversePaymentRequest,
  saveChecklistRequest,
  searchAccountsQuery,
  setGuarantorRequest,
  setLenderPlanRequest,
  settleLoanRequest,
  simulateLoanRequest,
  updateBorrowerRequest,
  updateSettingsRequest,
  uploadAttachmentRequest,
  writeOffLoanRequest,
} from "@app/contracts";
import { z, type ZodType } from "zod";

/** Lo que la documentación dice de cada ruta. Los permisos NO van aquí: salen del código que los verifica. */
export interface RouteDoc {
  tag: string;
  summary: string;
  body?: ZodType;
  query?: ZodType;
  /** Rutas sin sesión, a propósito. Una ruta sin protección que no esté marcada aquí hace fallar la prueba. */
  public?: true;
  /** Qué devuelve cuando no es JSON (PDF, CSV, archivos). */
  produces?: string;
}

const statusQuery = <T extends string>(values: readonly [T, ...T[]]) => z.object({ status: z.enum(values).optional() }).extend(pageQuery.shape);
const uploadWithoutKind = uploadAttachmentRequest.omit({ kind: true });

/** Una entrada por ruta, con la forma «MÉTODO /ruta» tal como la registra el servidor. */
export const ROUTE_DOCS: Record<string, RouteDoc> = {
  // Sistema
  "GET /api/v1/health": { tag: "Sistema", summary: "Estado del servicio y de la base de datos", public: true },
  "GET /api/v1/openapi.json": { tag: "Sistema", summary: "Esta documentación (OpenAPI 3.1)", public: true },

  // Cuenta y equipo
  "POST /api/v1/auth/login": { tag: "Cuenta", summary: "Iniciar sesión con correo o teléfono (y el negocio, si el teléfono está en varios)", body: loginRequest, public: true },
  "POST /api/v1/auth/logout": { tag: "Cuenta", summary: "Cerrar la sesión actual", public: true },
  "GET /api/v1/auth/me": { tag: "Cuenta", summary: "Quién soy: nombre, rol y permisos" },
  "POST /api/v1/auth/change-password": { tag: "Cuenta", summary: "Cambiar mi contraseña (cierra mis otras sesiones)", body: changePasswordRequest },
  "GET /api/v1/users": { tag: "Equipo", summary: "Personas del equipo del negocio" },
  "POST /api/v1/users": { tag: "Equipo", summary: "Agregar a alguien al equipo (con el límite de usuarios del plan)", body: createUserRequest },
  "POST /api/v1/users/:id/reset-password": { tag: "Equipo", summary: "Restablecer la contraseña de alguien del equipo o de un cliente del portal" },

  // Tablero, clientes y préstamos
  "GET /api/v1/dashboard": { tag: "Tablero", summary: "Resumen del negocio: capital, intereses, cobrado, vencido y alertas" },
  "GET /api/v1/borrowers": { tag: "Clientes", summary: "Buscar clientes por nombre, teléfono o DNI completo (paginado)", query: borrowerSearchQuery },
  "POST /api/v1/borrowers": { tag: "Clientes", summary: "Registrar un cliente (el DNI se guarda cifrado)", body: createBorrowerRequest },
  "GET /api/v1/borrowers/:id": { tag: "Clientes", summary: "Ficha de un cliente" },
  "PATCH /api/v1/borrowers/:id": { tag: "Clientes", summary: "Corregir datos de un cliente", body: updateBorrowerRequest },
  "GET /api/v1/borrowers/:id/risk": { tag: "Clientes", summary: "Guía de riesgo explicada (orienta; no decide)" },
  "POST /api/v1/borrowers/:id/portal-access": { tag: "Clientes", summary: "Dar acceso al portal a un cliente (contraseña provisional de una sola vez)", body: portalAccessRequest },
  "GET /api/v1/borrowers/:id/references": { tag: "Clientes", summary: "Referencias personales de un cliente" },
  "POST /api/v1/borrowers/:id/references": { tag: "Clientes", summary: "Agregar una referencia personal", body: addReferenceRequest },
  "DELETE /api/v1/borrowers/:id/references/:referenceId": { tag: "Clientes", summary: "Quitar una referencia personal" },
  "GET /api/v1/borrowers/:id/documents": { tag: "Documentos", summary: "Documentos del cliente (DNI, comprobantes)" },
  "POST /api/v1/borrowers/:id/documents": { tag: "Documentos", summary: "Subir un documento del cliente (foto o PDF)", body: uploadAttachmentRequest },
  "GET /api/v1/files/:id": { tag: "Documentos", summary: "Descargar un archivo", produces: "application/octet-stream" },
  "DELETE /api/v1/files/:id": { tag: "Documentos", summary: "Borrar un archivo" },
  "POST /api/v1/loans/simulate": { tag: "Préstamos", summary: "Simular cuotas, total y tasa efectiva anual sin guardar nada", body: simulateLoanRequest },
  "GET /api/v1/loans": { tag: "Préstamos", summary: "Préstamos del negocio por páginas (los atrasados, completos)", query: loanListQuery.extend(pageQuery.shape) },
  "POST /api/v1/loans": { tag: "Préstamos", summary: "Aprobar un préstamo nuevo (capital disponible, tope legal y límite del plan)", body: approveLoanRequest },
  "GET /api/v1/loans/capacity": { tag: "Préstamos", summary: "Cuánto se puede prestar hoy" },
  "GET /api/v1/loans/:id": { tag: "Préstamos", summary: "Detalle de un préstamo con su plan de cuotas y pagos" },
  "GET /api/v1/loans/:id/contract.pdf": { tag: "Préstamos", summary: "Contrato y pagaré en PDF", produces: "application/pdf" },
  "GET /api/v1/loans/:id/cancellation.pdf": { tag: "Préstamos", summary: "Constancia de cancelación en PDF", produces: "application/pdf" },
  "GET /api/v1/loans/:id/settlement": { tag: "Préstamos", summary: "Cuánto cuesta cancelar hoy (liquidación anticipada)" },
  "POST /api/v1/loans/:id/settle": { tag: "Préstamos", summary: "Liquidar el préstamo antes de tiempo", body: settleLoanRequest },
  "POST /api/v1/loans/:id/extend": { tag: "Préstamos", summary: "Reprogramar las cuotas pendientes", body: extendLoanRequest },
  "POST /api/v1/loans/:id/disburse": { tag: "Préstamos", summary: "Entregar el dinero (exige contrato firmado y dinero en caja)", body: disburseLoanRequest },
  "GET /api/v1/loans/:id/signed-contracts": { tag: "Documentos", summary: "Contratos firmados del préstamo" },
  "POST /api/v1/loans/:id/signed-contracts": { tag: "Documentos", summary: "Subir el contrato firmado", body: uploadWithoutKind },
  "GET /api/v1/loans/:id/guarantor": { tag: "Préstamos", summary: "Fiador del préstamo" },
  "PUT /api/v1/loans/:id/guarantor": { tag: "Préstamos", summary: "Agregar o cambiar el fiador", body: setGuarantorRequest },
  "DELETE /api/v1/loans/:id/guarantor": { tag: "Préstamos", summary: "Quitar el fiador" },
  "POST /api/v1/loans/:id/write-off": { tag: "Préstamos", summary: "Castigar un préstamo incobrable (con motivo)", body: writeOffLoanRequest },
  "GET /api/v1/loans/:id/locations": { tag: "Cobranza", summary: "Dónde se cobró cada pago (solo el dueño)" },

  // Cobranza, pagos y contabilidad
  "GET /api/v1/loans/:id/contacts": { tag: "Cobranza", summary: "Contactos de cobranza de un préstamo" },
  "POST /api/v1/loans/:id/contacts": { tag: "Cobranza", summary: "Anotar un contacto de cobranza y la promesa de pago", body: logContactRequest },
  "GET /api/v1/contacts": { tag: "Cobranza", summary: "Contactos más recientes (Cobranza los usa para el último contacto)" },
  "GET /api/v1/route/today": { tag: "Cobranza", summary: "Ruta del día: a quién ver hoy, en orden" },
  "POST /api/v1/late-fees/accrue": { tag: "Cobranza", summary: "Recalcular la mora de hoy" },
  "POST /api/v1/payments": { tag: "Pagos y recibos", summary: "Registrar un pago (mora, interés y capital) con recibo; idempotente", body: registerPaymentRequest },
  "POST /api/v1/payments/:id/reverse": { tag: "Pagos y recibos", summary: "Revertir un pago con motivo (el original no se borra)", body: reversePaymentRequest },
  "GET /api/v1/payments/:id/receipt": { tag: "Pagos y recibos", summary: "Recibo de un pago" },
  "GET /api/v1/payments/:id/receipt.pdf": { tag: "Pagos y recibos", summary: "Recibo en PDF con código QR", produces: "application/pdf" },
  "GET /api/v1/payment-reports": { tag: "Pagos y recibos", summary: "Pagos que avisaron los clientes (paginado)", query: statusQuery(["PENDING", "APPROVED", "REJECTED"]) },
  "POST /api/v1/payment-reports/:id/decision": { tag: "Pagos y recibos", summary: "Aceptar o rechazar un pago avisado", body: decidePaymentReportRequest },
  "POST /api/v1/reconciliation": { tag: "Contabilidad", summary: "Conciliar un estado de cuenta bancario (CSV)", body: reconcileStatementRequest },
  "GET /api/v1/accounting/report": { tag: "Contabilidad", summary: "Estado de resultados y balance general", query: accountingReportQuery },
  "POST /api/v1/capital": { tag: "Contabilidad", summary: "Registrar un aporte o retiro de capital", body: capitalMovementRequest },
  "POST /api/v1/import/portfolio": { tag: "Contabilidad", summary: "Importar la cartera existente (todo o nada; con vista previa)", body: importPortfolioRequest },
  "GET /api/v1/export/:kind": { tag: "Contabilidad", summary: "Exportar clientes, préstamos o pagos en CSV", produces: "text/csv" },
  "GET /api/v1/backup": { tag: "Contabilidad", summary: "Copia completa de los datos del negocio en JSON" },
  "GET /api/v1/audit": { tag: "Bitácora", summary: "Bitácora por páginas, con la verificación de la cadena", query: pageQuery },

  // Configuración
  "GET /api/v1/settings": { tag: "Configuración", summary: "Datos del negocio, tope legal, valores iniciales y límites" },
  "PUT /api/v1/settings": { tag: "Configuración", summary: "Guardar la configuración del negocio", body: updateSettingsRequest },
  "GET /api/v1/settings/loan-defaults": { tag: "Configuración", summary: "Valores iniciales para un préstamo nuevo" },
  "GET /api/v1/payment-accounts": { tag: "Configuración", summary: "Cuentas donde el negocio recibe pagos" },
  "POST /api/v1/payment-accounts": { tag: "Configuración", summary: "Agregar una cuenta para recibir pagos", body: addPaymentAccountRequest },
  "DELETE /api/v1/payment-accounts/:id": { tag: "Configuración", summary: "Dejar de pedir pagos a una cuenta" },
  "GET /api/v1/plan": { tag: "Configuración", summary: "Mi plan: límites y cuánto uso" },

  // Pedidos y precalificación
  "GET /api/v1/loan-requests": { tag: "Pedidos", summary: "Pedidos de préstamo de los clientes (paginado)", query: statusQuery(["PENDING", "APPROVED", "REJECTED", "CANCELLED"]) },
  "POST /api/v1/loan-requests/:id/decision": { tag: "Pedidos", summary: "Aprobar o rechazar un pedido (rechazar exige motivo)", body: decideLoanRequestRequest },
  "GET /api/v1/prescreening": { tag: "Precalificación", summary: "Solicitudes de precalificación (paginado)", query: statusQuery(["NEW", "DECIDED"]) },
  "POST /api/v1/prescreening": { tag: "Precalificación", summary: "Registrar una solicitud que llegó por chat o llamada", body: publicApplyRequest },
  "GET /api/v1/prescreening/form": { tag: "Precalificación", summary: "Las preguntas y reglas del formulario" },
  "PUT /api/v1/prescreening/form": { tag: "Precalificación", summary: "Cambiar las preguntas y reglas del formulario", body: prescreeningFormRequest },
  "GET /api/v1/prescreening/:id": { tag: "Precalificación", summary: "Una solicitud con su resultado explicado" },
  "GET /api/v1/prescreening/:id/checklist": { tag: "Precalificación", summary: "Lista de la entrevista" },
  "PUT /api/v1/prescreening/:id/checklist": { tag: "Precalificación", summary: "Guardar la lista de la entrevista", body: saveChecklistRequest },
  "POST /api/v1/prescreening/:id/decision": { tag: "Precalificación", summary: "Decidir (si contradice al sistema, la nota es obligatoria)", body: decideSubmissionRequest },

  // Portal del cliente
  "GET /api/v1/portal/loans": { tag: "Portal del cliente", summary: "Mis préstamos" },
  "GET /api/v1/portal/loans/:id": { tag: "Portal del cliente", summary: "Detalle de uno de mis préstamos" },
  "GET /api/v1/portal/loans/:id/contract.pdf": { tag: "Portal del cliente", summary: "Mi contrato en PDF", produces: "application/pdf" },
  "GET /api/v1/portal/loans/:id/cancellation.pdf": { tag: "Portal del cliente", summary: "Mi constancia de cancelación en PDF", produces: "application/pdf" },
  "GET /api/v1/portal/payments/:id/receipt.pdf": { tag: "Portal del cliente", summary: "El recibo de uno de mis pagos", produces: "application/pdf" },
  "GET /api/v1/portal/payment-accounts": { tag: "Portal del cliente", summary: "Dónde puedo depositar" },
  "POST /api/v1/portal/payment-reports": { tag: "Portal del cliente", summary: "Avisar que pagué", body: reportPaymentRequest },
  "GET /api/v1/portal/payment-reports": { tag: "Portal del cliente", summary: "Mis avisos de pago" },
  "POST /api/v1/portal/payment-reports/:id/voucher": { tag: "Portal del cliente", summary: "Subir el comprobante de un aviso de pago", body: uploadWithoutKind },
  "GET /api/v1/portal/payment-reports/:id/voucher": { tag: "Portal del cliente", summary: "Ver el comprobante de un aviso de pago", produces: "application/octet-stream" },
  "POST /api/v1/portal/loan-requests": { tag: "Portal del cliente", summary: "Pedir un préstamo nuevo", body: createLoanRequestRequest },
  "GET /api/v1/portal/loan-requests": { tag: "Portal del cliente", summary: "Mis pedidos de préstamo" },
  "POST /api/v1/portal/loan-requests/:id/cancel": { tag: "Portal del cliente", summary: "Cancelar un pedido de préstamo pendiente" },

  // Público (sin sesión)
  "GET /api/v1/public/apply/:slug": { tag: "Público", summary: "Formulario público de un prestamista", public: true },
  "POST /api/v1/public/apply/:slug": { tag: "Público", summary: "Enviar una solicitud de precalificación", body: publicApplyRequest, public: true },
  "GET /api/v1/public/receipts/:code": { tag: "Público", summary: "Verificar un recibo por su código QR (solo lo necesario)", public: true },
  "POST /api/v1/public/lender-applications": { tag: "Público", summary: "Un prestamista pide acceso a la plataforma", body: lenderApplicationRequest, public: true },
  "POST /api/v1/public/applicants": { tag: "Público", summary: "Crear una cuenta de solicitante de crédito", body: applicantRegisterRequest, public: true },

  // Plataforma
  "GET /api/v1/platform/applications": { tag: "Plataforma", summary: "Solicitudes de acceso de prestamistas (paginado; open=true para las por decidir)", query: z.object({ open: z.enum(["true", "false"]).optional() }).extend(pageQuery.shape) },
  "GET /api/v1/platform/applications/:id": { tag: "Plataforma", summary: "Una solicitud de acceso" },
  "POST /api/v1/platform/applications/:id/verify": { tag: "Plataforma", summary: "Verificar: crea el negocio y la cuenta del dueño (contraseña de una sola vez)" },
  "POST /api/v1/platform/applications/:id/reject": { tag: "Plataforma", summary: "Rechazar con motivo", body: rejectLenderApplicationRequest },
  "GET /api/v1/platform/organizations": { tag: "Plataforma", summary: "Prestamistas dentro de la plataforma, con su plan (paginado)", query: pageQuery },
  "POST /api/v1/platform/organizations/:id/suspend": { tag: "Plataforma", summary: "Suspender a un prestamista" },
  "POST /api/v1/platform/organizations/:id/reactivate": { tag: "Plataforma", summary: "Reactivar a un prestamista" },
  "POST /api/v1/platform/organizations/:id/plan": { tag: "Plataforma", summary: "Cambiar el plan de un prestamista (null = piloto)", body: setLenderPlanRequest },
  "GET /api/v1/platform/accounts": { tag: "Plataforma", summary: "Buscar solicitantes y dueños para darles soporte", query: searchAccountsQuery },
  "POST /api/v1/platform/accounts/:id/reset-password": { tag: "Plataforma", summary: "Restablecer la contraseña de un solicitante o dueño" },
  "POST /api/v1/platform/accounts/:id/suspend": { tag: "Plataforma", summary: "Suspender a un solicitante" },
  "POST /api/v1/platform/accounts/:id/reactivate": { tag: "Plataforma", summary: "Reactivar a un solicitante" },
  "GET /api/v1/platform/market/metrics": { tag: "Plataforma", summary: "Métricas agregadas del mercado (sin datos de personas)" },
  "GET /api/v1/platform/market/requests": { tag: "Plataforma", summary: "Solicitudes del mercado para moderar (paginado)", query: statusQuery(["OPEN", "ACCEPTED", "EXPIRED", "CANCELLED"]) },
  "POST /api/v1/platform/market/requests/:id/close": { tag: "Plataforma", summary: "Cerrar una solicitud con un motivo que la persona recibe", body: closeCreditRequestRequest },

  // Mercado de ofertas
  "GET /api/v1/marketplace/requests/mine": { tag: "Mercado", summary: "Mis solicitudes con las ofertas recibidas (ordenadas por TEA) y el seguimiento" },
  "POST /api/v1/marketplace/requests": { tag: "Mercado", summary: "Publicar una solicitud de crédito (con consentimiento)", body: creditRequestRequest },
  "POST /api/v1/marketplace/requests/:id/cancel": { tag: "Mercado", summary: "Cancelar mi solicitud abierta" },
  "POST /api/v1/marketplace/offers/:id/accept": { tag: "Mercado", summary: "Elegir una oferta y entregar mis datos solo a ese prestamista", body: acceptOfferRequest },
  "GET /api/v1/marketplace/account/export": { tag: "Mercado", summary: "Descargar la copia de mis datos" },
  "POST /api/v1/marketplace/account/delete": { tag: "Mercado", summary: "Eliminar mi cuenta (con mi contraseña)", body: deleteAccountRequest },
  "GET /api/v1/marketplace/lender/requests": { tag: "Mercado", summary: "Solicitudes abiertas de mi zona, sin datos personales (paginado)", query: pageQuery },
  "POST /api/v1/marketplace/lender/requests/:id/offers": { tag: "Mercado", summary: "Hacer una oferta (el sistema calcula la TEA)", body: creditOfferRequest },
  "POST /api/v1/marketplace/lender/offers/:id/revise": { tag: "Mercado", summary: "Corregir mi oferta mientras la solicitud esté abierta", body: creditOfferRequest },
  "POST /api/v1/marketplace/lender/offers/:id/withdraw": { tag: "Mercado", summary: "Retirar mi oferta" },

  // Facturación de la suscripción
  "GET /api/v1/public/plan-prices": { tag: "Facturación", summary: "Precio mensual de cada plan (null = por confirmar)", public: true },
  "GET /api/v1/billing": { tag: "Facturación", summary: "Mi suscripción: plan, precio, saldo pendiente y últimas facturas" },
  "GET /api/v1/platform/billing/prices": { tag: "Facturación", summary: "Precios de los planes" },
  "PUT /api/v1/platform/billing/prices": { tag: "Facturación", summary: "Fijar los precios de los planes (null = por confirmar)", body: setPlanPricesRequest },
  "GET /api/v1/platform/billing/summary": { tag: "Facturación", summary: "Por cobrar, vencido y cobrado este mes" },
  "POST /api/v1/platform/billing/generate": { tag: "Facturación", summary: "Emitir las facturas de un mes (no duplica; avisa a cada dueño)", body: generateInvoicesRequest },
  "GET /api/v1/platform/billing/invoices": { tag: "Facturación", summary: "Facturas (paginado; filtro pendientes, vencidas, pagadas o anuladas)", query: z.object({ status: z.enum(INVOICE_FILTERS).optional() }).extend(pageQuery.shape) },
  "POST /api/v1/platform/billing/invoices/:id/pay": { tag: "Facturación", summary: "Registrar el pago de una factura (método y referencia)", body: payInvoiceRequest },
  "POST /api/v1/platform/billing/invoices/:id/void": { tag: "Facturación", summary: "Anular una factura pendiente con motivo", body: voidInvoiceRequest },

  // Avisos
  "GET /api/v1/notifications": { tag: "Avisos", summary: "Mis avisos (la campana) y cuántos no he leído" },
  "POST /api/v1/notifications/read": { tag: "Avisos", summary: "Marcar avisos como leídos (por id, o todos)", body: markNotificationsRequest },
};
