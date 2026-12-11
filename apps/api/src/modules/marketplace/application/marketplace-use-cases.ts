import { buildSchedule, calculateScheduleApr, Money } from "@app/domain";
import {
  formatCents,
  type AcceptOfferRequest,
  type ApplicantRegisterRequest,
  type CreditOfferRequest,
  type CreditOfferView,
  type AccountExportView,
  type CertificateSummaryView,
  type CreditRequestRequest,
  type LenderRequestView,
  type MarketCostQuery,
  type MarketCostView,
  MIN_OFFERS_FOR_ESTIMATE,
  type MarketMetricsView,
  type ModerationRequestView,
  type MyCreditRequestView,
  type NotificationView,
} from "@app/contracts";
import { randomBytes } from "node:crypto";
import { ConflictError, NotFoundError, ValidationError } from "../../../shared/application/errors";
import { PLATFORM_ORGANIZATION_ID } from "../../../shared/application/platform";
import type { Clock, IdGenerator, InstantClock, RequestContext } from "../../../shared/application/ports";
import { InvalidUserError } from "../../identity/domain/user";
import { DuplicateUserError, type PasswordHasher, type SessionRepository, type UserRepository } from "../../identity/application/ports";
import type { AuditLog } from "../../audit/application/ports";
import type { CreateUser } from "../../identity/application/create-user";
import type { BorrowerQueries, CreateBorrower } from "../../borrowers/application/borrower-use-cases";
import type { LoanQueries } from "../../lending/application/loan-queries";
import type { LoanRequests } from "../../lending/application/loan-requests";
import { MAX_REQUEST_CENTS } from "../../lending/domain/loan-request";
import type { OrganizationRepository } from "../../organizations/application/ports";
import {
  audienceOf,
  CONSENT_VERSION,
  hondurasDate,
  kindServedBy,
  MIN_REQUEST_CENTS,
  REQUEST_DAYS,
  type CreditOffer,
  type CreditRequest,
  type CreditRequestStatus,
} from "../domain/credit-request";
import type { LenderInfo, MarketplaceRepository } from "./ports";

const DAY_MS = 86_400_000;

function offerView(offer: CreditOffer, lender: LenderInfo | null | undefined): CreditOfferView {
  return {
    id: offer.id,
    requestId: offer.requestId,
    lenderName: lender?.name ?? "Prestamista",
    lenderDepartment: lender?.department ?? null,
    lenderMunicipality: lender?.municipality ?? null,
    lenderVerifiedSince: lender?.verifiedSince ?? null,
    rateBp: offer.rateBp,
    ratePeriod: offer.ratePeriod,
    interestMethod: offer.interestMethod,
    installments: offer.installments,
    paymentFrequency: offer.paymentFrequency,
    aprBp: offer.aprBp,
    firstInstallmentCents: offer.firstInstallmentCents,
    totalToPayCents: offer.totalToPayCents,
    requirements: offer.requirements,
    status: offer.status,
    createdOn: hondurasDate(offer.createdAt),
    revisedOn: offer.revisedAt ? hondurasDate(offer.revisedAt) : null,
  };
}

/**
 * Calcula una oferta con el mismo motor que genera las cuotas y los recibos: TEA, primera cuota y total. Así todas las ofertas
 * se comparan igual, sin importar cómo anuncie su tasa cada prestamista. Respeta el tope de tasa del negocio si lo configuró.
 */
async function priceOffer(
  deps: { organizations: OrganizationRepository; clock: Clock },
  organizationId: string,
  amountCents: number,
  input: CreditOfferRequest,
): Promise<Pick<CreditOffer, "rateBp" | "ratePeriod" | "interestMethod" | "installments" | "paymentFrequency" | "aprBp" | "firstInstallmentCents" | "totalToPayCents" | "requirements">> {
  const terms = {
    principal: Money.fromCents(amountCents),
    rateBp: input.rateBp,
    ratePeriod: input.ratePeriod,
    paymentFrequency: input.paymentFrequency,
    installments: input.installments,
    interestMethod: input.interestMethod,
    startDate: deps.clock.today(),
  };
  const schedule = buildSchedule(terms);
  const aprBp = calculateScheduleApr(terms.principal, terms.startDate, schedule);
  const cap = (await deps.organizations.getSettings(organizationId))?.aprCapBp ?? null;
  if (cap !== null && aprBp > cap) {
    throw new ValidationError("La tasa efectiva anual de la oferta supera el tope legal configurado en tu negocio");
  }
  return {
    rateBp: input.rateBp,
    ratePeriod: input.ratePeriod,
    interestMethod: input.interestMethod,
    installments: input.installments,
    paymentFrequency: input.paymentFrequency,
    aprBp,
    firstInstallmentCents: schedule[0]!.total.toCents(),
    totalToPayCents: schedule.reduce((sum, item) => sum.add(item.total), Money.zero()).toCents(),
    requirements: input.requirements?.trim() || null,
  };
}

/** Una persona crea su cuenta de solicitante (público). Vive en el negocio «plataforma», no en el de ningún prestamista. */
export class RegisterApplicant {
  constructor(private readonly deps: { createUser: CreateUser; ids: IdGenerator }) {}

  async execute(input: ApplicantRegisterRequest): Promise<{ id: string }> {
    // El campo trampa lo llenan los programas automáticos: se responde «bien» sin crear nada.
    if ((input.website ?? "").trim() !== "") {
      return { id: this.deps.ids.newId() };
    }
    if (!input.acceptTerms) {
      throw new ValidationError("Debes aceptar las condiciones de uso y el aviso de privacidad para crear tu cuenta");
    }
    try {
      const user = await this.deps.createUser.execute({
        organizationId: PLATFORM_ORGANIZATION_ID,
        role: "APPLICANT",
        fullName: input.fullName,
        phone: input.phone,
        password: input.password,
      });
      return { id: user.id };
    } catch (error) {
      if (error instanceof DuplicateUserError) {
        throw new ConflictError("Ya hay una cuenta con ese teléfono. Entra con ella.");
      }
      if (error instanceof InvalidUserError) {
        throw new ValidationError(error.message);
      }
      throw error;
    }
  }
}

/** Quien necesita un crédito publica su solicitud; los prestamistas verificados de su departamento reciben un aviso. */
/** La red de confianza: identidad de quien pide y su alerta de incumplimiento (la implementa el módulo trust). */
export interface IdentityGate {
  assertCanPublish(userId: string): Promise<void>;
  assertSameNationalId(userId: string, nationalId: string): Promise<void>;
  statusesOf(userIds: readonly string[]): Promise<Map<string, "PENDING" | "VERIFIED" | "REJECTED">>;
  purgePhotos(userId: string): Promise<void>;
}

export class PublishCreditRequest {
  constructor(private readonly deps: { repository: MarketplaceRepository; instants: InstantClock; ids: IdGenerator; identities?: IdentityGate }) {}

  /** Devuelve a cuántos negocios se les avisó (puede ser 0: la solicitud queda publicada y la ve quien llegue a la zona). */
  async execute(context: RequestContext, input: CreditRequestRequest): Promise<{ id: string; notifiedBusinesses: number }> {
    // Un DNI, una cuenta, y quien tiene una alerta de incumplimiento activa no publica hasta resolverla.
    await this.deps.identities?.assertCanPublish(context.actorId);
    if (!input.consent) {
      throw new ValidationError("Debes aceptar que un resumen de tu solicitud lo vean prestamistas verificados de tu zona");
    }
    if (input.amountCents < MIN_REQUEST_CENTS || input.amountCents > MAX_REQUEST_CENTS) {
      throw new ValidationError(`El monto debe estar entre ${formatCents(MIN_REQUEST_CENTS)} y ${formatCents(MAX_REQUEST_CENTS)}`);
    }
    const now = this.deps.instants.now();
    await this.deps.repository.expireOverdue(now);
    if (await this.deps.repository.openRequestOfApplicant(context.actorId)) {
      throw new ConflictError("Ya tienes una solicitud abierta. Cancélala o espera sus ofertas para publicar otra.");
    }
    const kind = input.kind ?? "MONEY";
    const request: CreditRequest = {
      id: this.deps.ids.newId(),
      applicantUserId: context.actorId,
      kind,
      itemDescription: kind === "ITEM" ? (input.itemDescription ?? "").trim() : null,
      profile: input.profile ?? null,
      amountCents: input.amountCents,
      installments: input.installments,
      paymentFrequency: input.paymentFrequency,
      purpose: input.purpose?.trim() || null,
      department: input.department,
      municipality: input.municipality?.trim() || null,
      status: "OPEN",
      consentAt: now,
      consentVersion: CONSENT_VERSION,
      createdAt: now,
      expiresAt: new Date(now.getTime() + REQUEST_DAYS * DAY_MS),
      acceptedOfferId: null,
      acceptedOn: null,
      handoffLoanRequestId: null,
    };
    await this.deps.repository.saveRequest(request);
    // El dinero les llega a los prestamistas y el artículo a plazos a las casas comerciales de la zona.
    const lenders = await this.deps.repository.lendersInDepartment(request.department, audienceOf(request.kind));
    const title =
      request.kind === "ITEM"
        ? `Piden «${request.itemDescription}» a plazos (${formatCents(request.amountCents)}) en ${request.department}`
        : `Nueva solicitud de ${formatCents(request.amountCents)} en ${request.department}`;
    await this.deps.repository.addNotifications(
      lenders.flatMap((lender) => lender.ownerUserIds.map((userId) => ({ userId, kind: "NEW_REQUEST", title: title.slice(0, 200), body: request.purpose, link: "/mercado" }))),
      now,
    );
    return { id: request.id, notifiedBusinesses: lenders.length };
  }
}

export class CancelCreditRequest {
  constructor(private readonly deps: { repository: MarketplaceRepository }) {}

  async execute(context: RequestContext, requestId: string): Promise<void> {
    const request = await this.deps.repository.findRequest(requestId);
    // Solo la persona que la publicó; para cualquier otra, la solicitud «no existe».
    if (!request || request.applicantUserId !== context.actorId) {
      throw new NotFoundError("Solicitud", requestId);
    }
    if (request.status !== "OPEN") {
      throw new ConflictError("Esta solicitud ya no está abierta");
    }
    await this.deps.repository.cancelRequest(requestId);
  }
}

export class MarketplaceQueries {
  constructor(
    private readonly deps: {
      repository: MarketplaceRepository;
      instants: InstantClock;
      certificates?: { summariesFor(requestIds: readonly string[]): Promise<Map<string, CertificateSummaryView>> };
      identities?: Pick<IdentityGate, "statusesOf">;
      /** Índice de Confianza de cada negocio (módulo trust). */
      trustScores?: (organizationIds: readonly string[]) => Promise<Map<string, number>>;
    },
  ) {}

  /** Las solicitudes de quien pidió crédito, con las ofertas recibidas ordenadas de la más barata a la más cara (por TEA). */
  async myRequests(context: RequestContext): Promise<MyCreditRequestView[]> {
    const { repository } = this.deps;
    await repository.expireOverdue(this.deps.instants.now());
    const requests = await repository.requestsOfApplicant(context.actorId);
    // Todo en lote: una consulta para las ofertas y otra para los prestamistas, sin importar cuántas solicitudes haya.
    const allOffers = (await repository.offersOfRequests(requests.map((request) => request.id))).filter((offer) => offer.status !== "WITHDRAWN");
    const lenders = await repository.lenderInfos(allOffers.map((offer) => offer.lenderOrganizationId));
    const certificates = (await this.deps.certificates?.summariesFor(requests.map((request) => request.id))) ?? new Map<string, CertificateSummaryView>();
    const scores = (await this.deps.trustScores?.(allOffers.map((offer) => offer.lenderOrganizationId))) ?? new Map<string, number>();
    const views: MyCreditRequestView[] = [];
    for (const request of requests) {
      const offers = allOffers.filter((offer) => offer.requestId === request.id);
      const withNames = offers
        .map((offer) => ({ ...offerView(offer, lenders.get(offer.lenderOrganizationId)), lenderTrustScore: scores.get(offer.lenderOrganizationId) ?? null }))
        .sort((first, second) => first.aprBp - second.aprBp);
      const accepted = withNames.find((offer) => offer.status === "ACCEPTED");
      const acceptedOffer = offers.find((offer) => offer.status === "ACCEPTED");
      const handoff =
        request.handoffLoanRequestId && acceptedOffer ? await repository.handoffStatus(acceptedOffer.lenderOrganizationId, request.handoffLoanRequestId) : null;
      views.push({
        id: request.id,
        kind: request.kind,
        itemDescription: request.itemDescription,
        profile: request.profile,
        certificate: certificates.get(request.id) ?? null,
        amountCents: request.amountCents,
        installments: request.installments,
        paymentFrequency: request.paymentFrequency,
        purpose: request.purpose,
        department: request.department,
        municipality: request.municipality,
        status: request.status,
        createdOn: hondurasDate(request.createdAt),
        expiresOn: hondurasDate(request.expiresAt),
        offers: withNames,
        acceptedLenderName: accepted?.lenderName ?? null,
        handoff,
      });
    }
    return views;
  }

  /** Las solicitudes abiertas de la zona de un prestamista. Datos mínimos: nunca el nombre, el teléfono ni el DNI. */
  async lenderRequests(context: RequestContext): Promise<LenderRequestView[]> {
    const { repository } = this.deps;
    const now = this.deps.instants.now();
    await repository.expireOverdue(now);
    const lender = await repository.lenderInfo(context.organizationId);
    const kind = lender ? kindServedBy(lender.businessType) : null;
    if (!lender?.active || !lender.department || kind === null) {
      return [];
    }
    const requests = await repository.openRequestsInDepartment(lender.department, kind, now);
    const allOffers = (await repository.offersOfRequests(requests.map((request) => request.id))).filter((offer) => offer.status !== "WITHDRAWN");
    const certificates = (await this.deps.certificates?.summariesFor(requests.map((request) => request.id))) ?? new Map<string, CertificateSummaryView>();
    const identities = (await this.deps.identities?.statusesOf(requests.map((request) => request.applicantUserId))) ?? new Map<string, "PENDING" | "VERIFIED" | "REJECTED">();
    const views: LenderRequestView[] = [];
    for (const request of requests) {
      const offers = allOffers.filter((offer) => offer.requestId === request.id);
      const mine = offers.find((offer) => offer.lenderOrganizationId === context.organizationId);
      views.push({
        id: request.id,
        kind: request.kind,
        itemDescription: request.itemDescription,
        profile: request.profile,
        certificate: certificates.get(request.id) ?? null,
        amountCents: request.amountCents,
        installments: request.installments,
        paymentFrequency: request.paymentFrequency,
        purpose: request.purpose,
        department: request.department,
        municipality: request.municipality,
        createdOn: hondurasDate(request.createdAt),
        expiresOn: hondurasDate(request.expiresAt),
        offersCount: offers.length,
        myOffer: mine ? offerView(mine, lender) : null,
        applicantIdentity: identities.get(request.applicantUserId) ?? null,
      });
    }
    return views;
  }
}

/** Un prestamista verificado responde a una solicitud de su zona. La TEA y el total los calcula el sistema. */
export class SubmitOffer {
  constructor(
    private readonly deps: { repository: MarketplaceRepository; organizations: OrganizationRepository; clock: Clock; instants: InstantClock; ids: IdGenerator },
  ) {}

  async execute(context: RequestContext, requestId: string, input: CreditOfferRequest): Promise<CreditOfferView> {
    const { repository } = this.deps;
    const now = this.deps.instants.now();
    await repository.expireOverdue(now);
    const lender = await repository.lenderInfo(context.organizationId);
    const request = await repository.findRequest(requestId);
    // Una solicitud cerrada, de otra zona, de otro tipo (dinero o artículo) o de un negocio no activo «no existe» para quien pregunta.
    if (
      !lender?.active ||
      !request ||
      request.status !== "OPEN" ||
      request.expiresAt <= now ||
      lender.department !== request.department ||
      kindServedBy(lender.businessType) !== request.kind
    ) {
      throw new NotFoundError("Solicitud", requestId);
    }
    const existing = await repository.offerOfLender(requestId, context.organizationId);
    if (existing?.status === "SENT") {
      throw new ConflictError("Ya enviaste una oferta a esta solicitud. Si quieres cambiarla, usa «Corregir oferta».");
    }
    const priced = await priceOffer(this.deps, context.organizationId, request.amountCents, input);
    // Si la había retirado, se vuelve a enviar la misma oferta con las condiciones nuevas (una por prestamista y solicitud).
    const offer: CreditOffer = existing
      ? { ...existing, ...priced, offeredBy: context.actorId, status: "SENT", revisedAt: now }
      : { id: this.deps.ids.newId(), requestId, lenderOrganizationId: context.organizationId, offeredBy: context.actorId, ...priced, status: "SENT", createdAt: now, revisedAt: null };
    if (existing) {
      await repository.reviseOffer(offer);
    } else {
      await repository.saveOffer(offer);
    }
    await repository.addNotifications(
      [{ userId: request.applicantUserId, kind: "NEW_OFFER", title: `${lender.name} te envió una oferta`, body: `Tasa efectiva anual: ${(offer.aprBp / 100).toFixed(2)} %`, link: "/mercado" }],
      now,
    );
    return offerView(offer, lender);
  }
}

/**
 * El prestamista corrige su oferta mientras la solicitud siga abierta (por ejemplo, se equivocó en la tasa). El sistema vuelve a
 * calcular todo y avisa a la persona; la oferta queda marcada como corregida para que quien compara lo sepa.
 */
export class ReviseOffer {
  constructor(private readonly deps: { repository: MarketplaceRepository; organizations: OrganizationRepository; clock: Clock; instants: InstantClock }) {}

  async execute(context: RequestContext, offerId: string, input: CreditOfferRequest): Promise<CreditOfferView> {
    const { repository } = this.deps;
    const now = this.deps.instants.now();
    await repository.expireOverdue(now);
    const offer = await repository.findOffer(offerId);
    if (!offer || offer.lenderOrganizationId !== context.organizationId) {
      throw new NotFoundError("Oferta", offerId);
    }
    const request = await repository.findRequest(offer.requestId);
    const lender = await repository.lenderInfo(context.organizationId);
    if (offer.status !== "SENT" || !request || request.status !== "OPEN" || request.expiresAt <= now || !lender?.active) {
      throw new ConflictError("Esta oferta ya no se puede corregir: la solicitud se cerró o la oferta no está vigente");
    }
    const revised: CreditOffer = { ...offer, ...(await priceOffer(this.deps, context.organizationId, request.amountCents, input)), offeredBy: context.actorId, revisedAt: now };
    await repository.reviseOffer(revised);
    await repository.addNotifications(
      [{ userId: request.applicantUserId, kind: "OFFER_REVISED", title: `${lender.name} corrigió su oferta`, body: `Tasa efectiva anual: ${(revised.aprBp / 100).toFixed(2)} %`, link: "/mercado" }],
      now,
    );
    return offerView(revised, lender);
  }
}

export class WithdrawOffer {
  constructor(private readonly deps: { repository: MarketplaceRepository }) {}

  async execute(context: RequestContext, offerId: string): Promise<void> {
    const offer = await this.deps.repository.findOffer(offerId);
    if (!offer || offer.lenderOrganizationId !== context.organizationId) {
      throw new NotFoundError("Oferta", offerId);
    }
    if (offer.status !== "SENT") {
      throw new ConflictError("Esta oferta ya no se puede retirar");
    }
    await this.deps.repository.setOfferStatus(offerId, "WITHDRAWN");
  }
}

/**
 * Quien pidió el crédito elige una oferta y entrega su DNI y dirección SOLO al prestamista elegido. Se crea su cliente y su
 * pedido en el negocio de ese prestamista, y desde ahí sigue el flujo de siempre (aprobación, contrato, desembolso, cobros).
 */
export class AcceptOffer {
  constructor(
    private readonly deps: {
      repository: MarketplaceRepository;
      users: UserRepository;
      createBorrower: CreateBorrower;
      borrowerQueries: BorrowerQueries;
      loanRequests: LoanRequests;
      loanQueries: LoanQueries;
      clock: Clock;
      instants: InstantClock;
      identities?: Pick<IdentityGate, "assertSameNationalId">;
    },
  ) {}

  async execute(context: RequestContext, offerId: string, input: AcceptOfferRequest): Promise<{ lenderName: string }> {
    const { repository } = this.deps;
    if (!input.consentShare) {
      throw new ValidationError("Debes aceptar entregar tus datos al prestamista que elijas");
    }
    await this.deps.identities?.assertSameNationalId(context.actorId, input.nationalId);
    const now = this.deps.instants.now();
    await repository.expireOverdue(now);
    const offer = await repository.findOffer(offerId);
    const request = offer ? await repository.findRequest(offer.requestId) : null;
    // Solo la persona que publicó la solicitud puede aceptar sus ofertas.
    if (!offer || !request || request.applicantUserId !== context.actorId) {
      throw new NotFoundError("Oferta", offerId);
    }
    if (request.status !== "OPEN" || offer.status !== "SENT") {
      throw new ConflictError("Esta oferta ya no está disponible");
    }
    const lender = await repository.lenderInfo(offer.lenderOrganizationId);
    if (!lender?.active) {
      throw new ConflictError("Este prestamista ya no está disponible. Elige otra oferta.");
    }
    const applicant = await this.deps.users.findById(context.actorId);
    if (!applicant) {
      throw new NotFoundError("Cuenta", context.actorId);
    }
    const lenderContext: RequestContext = { organizationId: offer.lenderOrganizationId, actorId: context.actorId };
    // Antes de entregar nada: el prestamista debe poder prestar ese monto hoy (sin decirle al solicitante cuánto capital tiene).
    const capacity = await this.deps.loanQueries.capacity(lenderContext);
    if (capacity.availableCents < request.amountCents) {
      throw new ConflictError("Este prestamista no puede atender ese monto hoy. Elige otra oferta.");
    }

    let borrowerId: string;
    try {
      borrowerId = (
        await this.deps.createBorrower.execute(lenderContext, {
          fullName: applicant.fullName,
          nationalId: input.nationalId,
          phone: applicant.phone ?? undefined,
          address: input.address,
          privacyConsent: true,
        })
      ).id;
    } catch (error) {
      // Si esa persona ya era cliente de este prestamista, se usa el cliente que ya existe.
      if (!(error instanceof ConflictError)) {
        throw error;
      }
      const found = await this.deps.borrowerQueries.search(lenderContext, { text: input.nationalId });
      if (!found[0]) {
        throw error;
      }
      borrowerId = found[0].id;
    }
    const handoff = await this.deps.loanRequests.request(lenderContext, {
      borrowerId,
      amount: Money.fromCents(request.amountCents),
      installments: offer.installments,
      paymentFrequency: offer.paymentFrequency,
      purpose: `${request.kind === "ITEM" ? `Venta a plazos desde el mercado: ${request.itemDescription}.` : "Mercado de ofertas:"} Oferta aceptada (TEA ${(offer.aprBp / 100).toFixed(2)} %).${request.purpose ? ` ${request.purpose}` : ""}`.slice(0, 300),
    });
    await repository.acceptOffer({ requestId: request.id, offerId, today: this.deps.clock.today(), handoffLoanRequestId: handoff.id });
    const targets = await repository.lendersInDepartment(lender.department ?? request.department, lender.businessType);
    const owners = targets.find((target) => target.organizationId === offer.lenderOrganizationId)?.ownerUserIds ?? [];
    await repository.addNotifications(
      owners.map((userId) => ({
        userId,
        kind: "OFFER_ACCEPTED",
        title: `Aceptaron tu oferta de ${formatCents(request.amountCents)}`,
        body: "Revisa el pedido en «Pedidos de clientes» para aprobarlo.",
        link: "/pedidos",
      })),
      now,
    );
    return { lenderName: lender.name };
  }
}

/** Cuántas ofertas recientes se miran para la calculadora pública (las más nuevas primero). */
const MARKET_COST_SAMPLE = 200;
const MARKET_COST_DAYS = 180;

function spread(values: number[]): { min: number; median: number; max: number } {
  const sorted = [...values].sort((first, second) => first - second);
  const middle = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 === 1 ? sorted[middle]! : Math.round((sorted[middle - 1]! + sorted[middle]!) / 2);
  return { min: sorted[0]!, median, max: sorted[sorted.length - 1]! };
}

/**
 * La calculadora pública de la portada: «¿cuánto me costaría?». No inventa tasas: toma las condiciones de ofertas reales del
 * mercado y las aplica al monto y plazo de la persona con el mismo motor de cuotas. Con pocas ofertas no estima nada.
 */
export class MarketCost {
  constructor(private readonly deps: { repository: MarketplaceRepository; clock: Clock; instants: InstantClock }) {}

  async execute(query: MarketCostQuery): Promise<MarketCostView> {
    const since = new Date(this.deps.instants.now().getTime() - MARKET_COST_DAYS * DAY_MS);
    let terms = await this.deps.repository.recentOfferTerms(query.kind, query.department, since, MARKET_COST_SAMPLE);
    // Si en su departamento todavía hay muy pocas, se mira todo el país.
    if (terms.length < MIN_OFFERS_FOR_ESTIMATE && query.department !== undefined) {
      terms = await this.deps.repository.recentOfferTerms(query.kind, undefined, since, MARKET_COST_SAMPLE);
    }
    if (terms.length < MIN_OFFERS_FOR_ESTIMATE) {
      return { sample: terms.length, totalToPay: null, installment: null, aprBp: null };
    }
    const principal = Money.fromCents(query.amountCents);
    const startDate = this.deps.clock.today();
    const priced = terms.map((term) => {
      const loanTerms = { principal, rateBp: term.rateBp, ratePeriod: term.ratePeriod, interestMethod: term.interestMethod, paymentFrequency: query.paymentFrequency, installments: query.installments, startDate };
      const schedule = buildSchedule(loanTerms);
      return {
        total: schedule.reduce((sum, item) => sum.add(item.total), Money.zero()).toCents(),
        installment: schedule[0]!.total.toCents(),
        apr: calculateScheduleApr(principal, startDate, schedule),
      };
    });
    const total = spread(priced.map((item) => item.total));
    const installment = spread(priced.map((item) => item.installment));
    return {
      sample: terms.length,
      totalToPay: { minCents: total.min, medianCents: total.median, maxCents: total.max },
      installment: { minCents: installment.min, medianCents: installment.median, maxCents: installment.max },
      aprBp: spread(priced.map((item) => item.apr)),
    };
  }
}

/** La campana: avisos dentro del sistema para cualquier persona con sesión. */
export class Notifications {
  constructor(private readonly deps: { repository: MarketplaceRepository }) {}

  async list(context: RequestContext): Promise<{ unread: number; notifications: NotificationView[] }> {
    const [records, unread] = await Promise.all([this.deps.repository.notificationsOf(context.actorId, 30), this.deps.repository.unreadCount(context.actorId)]);
    return {
      unread,
      notifications: records.map((record) => ({
        id: record.id,
        kind: record.kind,
        title: record.title,
        body: record.body,
        link: record.link,
        read: record.readAt !== null,
        createdAt: record.createdAt.toISOString(),
      })),
    };
  }

  async markRead(context: RequestContext, ids: string[] | undefined, at: Date): Promise<void> {
    await this.deps.repository.markRead(context.actorId, ids, at);
  }
}

/** El solicitante no puede ser tratado como otra clase de cuenta: estas tres operaciones solo aplican a `APPLICANT`. */
async function applicantOf(users: UserRepository, userId: string) {
  const user = await users.findById(userId);
  if (!user || user.role !== "APPLICANT") {
    throw new NotFoundError("Solicitante", userId);
  }
  return user;
}

/**
 * Moderación: el administrador de plataforma suspende (o reactiva) a un solicitante, por ejemplo por abuso. Al suspenderlo se
 * cierran sus sesiones y se cancela su solicitud abierta, para que los prestamistas dejen de verla. Sus datos no se borran.
 */
export class SetApplicantStatus {
  constructor(
    private readonly deps: { repository: MarketplaceRepository; users: UserRepository; sessions: SessionRepository; clock: Clock; instants: InstantClock; audit: AuditLog },
  ) {}

  async execute(context: RequestContext, userId: string, status: "ACTIVE" | "DISABLED"): Promise<void> {
    const user = await applicantOf(this.deps.users, userId);
    if (user.status === status) {
      return;
    }
    await this.deps.users.setStatus(user.id, status);
    if (status === "DISABLED") {
      await this.deps.sessions.revokeAllOfUser(user.id, this.deps.instants.now());
      const open = await this.deps.repository.openRequestOfApplicant(user.id);
      if (open) {
        await this.deps.repository.cancelRequest(open.id);
      }
    }
    await this.deps.audit.record({
      organizationId: context.organizationId,
      actorId: context.actorId,
      action: status === "DISABLED" ? "APPLICANT_SUSPENDED" : "APPLICANT_REACTIVATED",
      entity: "user",
      entityId: user.id,
      on: this.deps.clock.today(),
      details: {},
    });
  }
}

/** La copia de los datos de quien pide crédito: su perfil, sus solicitudes con las ofertas recibidas y sus avisos. */
export class ExportApplicantData {
  constructor(private readonly deps: { users: UserRepository; repository: MarketplaceRepository; instants: InstantClock }) {}

  async execute(context: RequestContext): Promise<AccountExportView> {
    const user = await applicantOf(this.deps.users, context.actorId);
    const queries = new MarketplaceQueries({ repository: this.deps.repository, instants: this.deps.instants });
    const [requests, bell] = await Promise.all([queries.myRequests(context), new Notifications({ repository: this.deps.repository }).list(context)]);
    return {
      generatedAt: this.deps.instants.now().toISOString(),
      profile: { id: user.id, fullName: user.fullName, phone: user.phone, email: user.email },
      requests,
      notifications: bell.notifications,
    };
  }
}

/**
 * Eliminar la cuenta: el solicitante lo decide él mismo, confirmando con su contraseña. Se cancela su solicitud abierta, se
 * borran su nombre, teléfono y avisos, se cierran sus sesiones y la cuenta queda inactiva. Lo que ya entregó a un prestamista
 * al elegir su oferta (su ficha de cliente) es de ese prestamista y se rige por lo que acordaron entre ellos.
 */
export class DeleteApplicantAccount {
  constructor(
    private readonly deps: {
      repository: MarketplaceRepository;
      users: UserRepository;
      sessions: SessionRepository;
      hasher: PasswordHasher;
      clock: Clock;
      instants: InstantClock;
      audit: AuditLog;
      identities?: Pick<IdentityGate, "purgePhotos">;
    },
  ) {}

  async execute(context: RequestContext, password: string): Promise<void> {
    const user = await applicantOf(this.deps.users, context.actorId);
    if (user.status !== "ACTIVE" || !(await this.deps.hasher.verify(password, user.passwordHash))) {
      throw new ValidationError("La contraseña no es correcta");
    }
    const open = await this.deps.repository.openRequestOfApplicant(user.id);
    if (open) {
      await this.deps.repository.cancelRequest(open.id);
    }
    await this.deps.repository.deleteNotificationsOf(user.id);
    await this.deps.identities?.purgePhotos(user.id);
    // La contraseña pasa a ser un valor al azar que nadie conoce: aunque la cuenta se reactivara, no se podría entrar con ella.
    await this.deps.users.setPasswordHash(user.id, await this.deps.hasher.hash(randomBytes(24).toString("base64url")));
    await this.deps.users.anonymize(user.id, `eliminada-${user.id}@cuenta-eliminada.invalid`);
    await this.deps.sessions.revokeAllOfUser(user.id, this.deps.instants.now());
    await this.deps.audit.record({
      organizationId: context.organizationId,
      actorId: user.id,
      action: "APPLICANT_ACCOUNT_DELETED",
      entity: "user",
      entityId: user.id,
      on: this.deps.clock.today(),
      details: {},
    });
  }
}

/** Los números del mercado para operar la plataforma (y mostrar tracción con datos reales). Solo agregados, nunca personas. */
export class MarketMetrics {
  constructor(private readonly deps: { repository: MarketplaceRepository; instants: InstantClock }) {}

  async execute(): Promise<MarketMetricsView> {
    const now = this.deps.instants.now();
    await this.deps.repository.expireOverdue(now);
    const metrics = await this.deps.repository.metrics(now, new Date(now.getTime() - 30 * DAY_MS));
    return { generatedAt: now.toISOString(), ...metrics };
  }
}

/**
 * Moderación: la plataforma revisa las solicitudes publicadas y puede cerrar una que no corresponde (datos personales en el
 * texto, abuso, una que no es un pedido de crédito). La persona recibe el motivo; queda en la bitácora de la plataforma.
 */
export class ModerateCreditRequests {
  constructor(private readonly deps: { repository: MarketplaceRepository; clock: Clock; instants: InstantClock; audit: AuditLog }) {}

  async list(status?: CreditRequestStatus): Promise<ModerationRequestView[]> {
    await this.deps.repository.expireOverdue(this.deps.instants.now());
    const requests = await this.deps.repository.requestsForModeration(status, 200);
    return requests.map((request) => ({
      id: request.id,
      applicantName: request.applicantName,
      amountCents: request.amountCents,
      installments: request.installments,
      paymentFrequency: request.paymentFrequency,
      purpose: request.purpose,
      department: request.department,
      municipality: request.municipality,
      status: request.status,
      createdOn: hondurasDate(request.createdAt),
      expiresOn: hondurasDate(request.expiresAt),
      offersCount: request.offersCount,
    }));
  }

  async close(context: RequestContext, requestId: string, reason: string): Promise<void> {
    const now = this.deps.instants.now();
    await this.deps.repository.expireOverdue(now);
    const request = await this.deps.repository.findRequest(requestId);
    if (!request) {
      throw new NotFoundError("Solicitud", requestId);
    }
    if (request.status !== "OPEN") {
      throw new ConflictError("Esta solicitud ya no está abierta");
    }
    await this.deps.repository.cancelRequest(requestId);
    await this.deps.repository.addNotifications(
      [{ userId: request.applicantUserId, kind: "REQUEST_CLOSED", title: "La plataforma cerró tu solicitud", body: reason, link: "/mercado" }],
      now,
    );
    await this.deps.audit.record({
      organizationId: context.organizationId,
      actorId: context.actorId,
      action: "MARKET_REQUEST_CLOSED",
      entity: "credit_request",
      entityId: requestId,
      on: this.deps.clock.today(),
      details: { reason },
    });
  }
}
