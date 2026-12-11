import { alertEligibility, clientsRange, median, RANKING_MIN_COMPLETED, TRUST_WEIGHTS, trustIndex } from "@app/domain";
import {
  maskNationalId,
  type AlertCheckView,
  type DefaultAlertView,
  type DisputedAlertView,
  type IdentityStatus,
  type LoanAlertStateView,
  type MyAlertView,
  type MyIdentityView,
  type PendingIdentityView,
  type PublicStatsView,
  type RankingEntryView,
  type RankingView,
  type ReviewDisputeRequest,
  type ReviewIdentityRequest,
  type SubmitIdentityRequest,
} from "@app/contracts";
import { ConflictError, NotFoundError, ValidationError } from "../../../shared/application/errors";
import type { Clock, IdGenerator, InstantClock, RequestContext } from "../../../shared/application/ports";
import type { AuditLog } from "../../audit/application/ports";
import { normalizeNationalId } from "../../borrowers/domain/borrower";
import { MAX_ATTACHMENT_BYTES, sniffContentType } from "../../documents/domain/attachment";
import type { DefaultAlertRecord, IdentityPhoto, NationalIdProtector, TrustNotifier, TrustRepository } from "./ports";

const TEGUCIGALPA_OFFSET_MS = 6 * 3_600_000;
/** Fecha (AAAA-MM-DD) de un instante en la hora de Honduras (UTC−6, sin horario de verano). */
function hondurasDay(at: Date): string {
  return new Date(at.getTime() - TEGUCIGALPA_OFFSET_MS).toISOString().slice(0, 10);
}

const OPEN_STATUSES = new Set(["ACTIVE", "DISPUTED"]);

function alertView(alert: DefaultAlertRecord & { borrowerName: string }): DefaultAlertView {
  return {
    id: alert.id,
    loanId: alert.loanId,
    borrowerId: alert.borrowerId,
    borrowerName: alert.borrowerName,
    amountDueCents: alert.amountDueCents,
    daysOverdue: alert.daysOverdue,
    status: alert.status,
    reportedOn: hondurasDay(alert.reportedAt),
    expiresOn: alert.expiresOn,
    disputeReason: alert.disputeReason,
    reviewNote: alert.reviewNote,
  };
}

interface TrustDeps {
  repository: TrustRepository;
  protector: NationalIdProtector;
  notifier: TrustNotifier;
  audit: AuditLog;
  clock: Clock;
  instants: InstantClock;
  ids: IdGenerator;
}

/**
 * La alerta de incumplimiento de la red. El dueño reporta un préstamo castigado o con más de 90 días de atraso; los demás negocios
 * lo ven ANTES de registrar a esa persona (sin saber quién reportó ni el detalle) y deciden ellos: el sistema avisa, no rechaza.
 * La persona lo sabe, puede disputarlo y la alerta se quita sola al pagar.
 */
export class DefaultAlerts {
  constructor(private readonly deps: TrustDeps) {}

  /** Cierra las alertas de préstamos ya pagados y las vencidas. Lo corre el reloj del servidor y cada consulta importante. */
  async sweep(): Promise<number> {
    return this.deps.repository.sweep(this.deps.clock.today(), this.deps.instants.now());
  }

  /** ¿Este DNI tiene alertas abiertas en la red? */
  async check(nationalId: string): Promise<AlertCheckView> {
    await this.sweep();
    const alerts = await this.deps.repository.openAlertsByHash(this.deps.protector.hash(normalizeNationalId(nationalId)));
    const latest = alerts.reduce<Date | null>((last, alert) => (!last || alert.reportedAt > last ? alert.reportedAt : last), null);
    return {
      openAlerts: alerts.length,
      disputed: alerts.filter((alert) => alert.status === "DISPUTED").length,
      lastReportedOn: latest ? hondurasDay(latest) : null,
    };
  }

  /**
   * Antes de registrar un cliente: si su DNI tiene alertas activas, el negocio debe escribir por qué sigue. La decisión es suya
   * (aprobar o rechazar a una persona siempre lo decide un humano), pero queda constancia en la red y en su bitácora.
   */
  async guardNewBorrower(context: RequestContext, nationalId: string, acknowledgement: string | undefined): Promise<void> {
    const check = await this.check(nationalId);
    const active = check.openAlerts - check.disputed;
    if (active === 0) {
      return;
    }
    const reason = acknowledgement?.trim() ?? "";
    if (reason.length < 5) {
      throw new ConflictError(
        `Este DNI tiene ${active === 1 ? "una alerta" : `${active} alertas`} de incumplimiento en la red CrediSmart. Si decides registrarlo, escribe por qué sigues adelante.`,
      );
    }
    const now = this.deps.instants.now();
    await this.deps.repository.saveAcknowledgement({
      id: this.deps.ids.newId(),
      organizationId: context.organizationId,
      nationalIdHash: this.deps.protector.hash(normalizeNationalId(nationalId)),
      actorId: context.actorId,
      reason: reason.slice(0, 300),
      at: now,
    });
    await this.deps.audit.record({
      organizationId: context.organizationId,
      actorId: context.actorId,
      action: "DEFAULT_ALERT_ACKNOWLEDGED",
      entity: "borrower",
      entityId: context.organizationId,
      on: this.deps.clock.today(),
      details: { activeAlerts: active, reason: reason.slice(0, 300) },
    });
  }

  /**
   * Anti-suplantación: si un negocio registra un cliente con un DNI que pertenece a una cuenta del mercado, a esa cuenta le llega
   * un aviso. Si no fue ella, se entera de inmediato. No se avisa cuando es la misma persona quien entrega su DNI (al aceptar una oferta).
   */
  async notifyIdentityOwner(context: RequestContext, nationalId: string): Promise<void> {
    const identity = await this.deps.repository.identityByHash(this.deps.protector.hash(normalizeNationalId(nationalId)));
    if (!identity || identity.userId === context.actorId) {
      return;
    }
    const businessName = (await this.deps.repository.organizationName(context.organizationId)) ?? "Un negocio";
    await this.deps.notifier.addNotifications(
      [
        {
          userId: identity.userId,
          kind: "IDENTITY_USED",
          title: `${businessName} registró un crédito con tu DNI`,
          body: "Si no fuiste tú, avísanos de inmediato desde «Mi identidad» o escribe a soporte de CrediSmart.",
          link: "/mercado",
        },
      ],
      this.deps.instants.now(),
    );
  }

  /** Lo que el dueño ve en la ficha del préstamo. */
  async loanState(context: RequestContext, loanId: string): Promise<LoanAlertStateView> {
    await this.sweep();
    const snapshot = await this.deps.repository.loanSnapshot(context.organizationId, loanId);
    if (!snapshot) {
      throw new NotFoundError("Préstamo", loanId);
    }
    const open = await this.deps.repository.openAlertOfLoan(context.organizationId, loanId);
    if (open) {
      return { alert: alertView({ ...open, borrowerName: snapshot.borrowerName }), eligible: false, reason: "Este préstamo ya está reportado en la red" };
    }
    const eligibility = alertEligibility({ ...snapshot, loanStatus: snapshot.status, today: this.deps.clock.today() });
    return { alert: null, eligible: eligibility.eligible, reason: eligibility.eligible ? null : eligibility.reason };
  }

  /** El dueño reporta el préstamo a la red. */
  async report(context: RequestContext, loanId: string): Promise<DefaultAlertView> {
    await this.sweep();
    const snapshot = await this.deps.repository.loanSnapshot(context.organizationId, loanId);
    if (!snapshot) {
      throw new NotFoundError("Préstamo", loanId);
    }
    if (await this.deps.repository.openAlertOfLoan(context.organizationId, loanId)) {
      throw new ConflictError("Este préstamo ya está reportado en la red");
    }
    const today = this.deps.clock.today();
    const eligibility = alertEligibility({ ...snapshot, loanStatus: snapshot.status, today });
    if (!eligibility.eligible) {
      throw new ValidationError(eligibility.reason);
    }
    const now = this.deps.instants.now();
    const alert: DefaultAlertRecord = {
      id: this.deps.ids.newId(),
      nationalIdHash: snapshot.nationalIdHash,
      organizationId: context.organizationId,
      loanId,
      borrowerId: snapshot.borrowerId,
      amountDueCents: snapshot.outstandingCents,
      daysOverdue: eligibility.daysOverdue,
      status: "ACTIVE",
      reportedBy: context.actorId,
      reportedAt: now,
      expiresOn: eligibility.expiresOn,
      closedAt: null,
      disputeReason: null,
      disputedAt: null,
      reviewNote: null,
      reviewedBy: null,
    };
    await this.deps.repository.saveAlert(alert);
    await this.deps.audit.record({
      organizationId: context.organizationId,
      actorId: context.actorId,
      action: "DEFAULT_ALERT_REPORTED",
      entity: "loan",
      entityId: loanId,
      on: today,
      details: { amountDueCents: alert.amountDueCents, daysOverdue: alert.daysOverdue, expiresOn: alert.expiresOn },
    });
    const identity = await this.deps.repository.identityByHash(snapshot.nationalIdHash);
    if (identity) {
      const name = (await this.deps.repository.organizationName(context.organizationId)) ?? "Un negocio";
      await this.deps.notifier.addNotifications(
        [
          {
            userId: identity.userId,
            kind: "DEFAULT_ALERT",
            title: `${name} reportó un incumplimiento con tu DNI`,
            body: "La alerta se quita sola cuando pagas. Si no corresponde, puedes disputarla desde «Mi identidad».",
            link: "/mercado",
          },
        ],
        now,
      );
    }
    return alertView({ ...alert, borrowerName: snapshot.borrowerName });
  }

  /** El dueño quita su propio reporte (por ejemplo, llegaron a un arreglo fuera del sistema). */
  async withdraw(context: RequestContext, alertId: string, note: string): Promise<void> {
    const alert = await this.deps.repository.findAlert(alertId);
    if (!alert || alert.organizationId !== context.organizationId) {
      throw new NotFoundError("Alerta", alertId);
    }
    if (!OPEN_STATUSES.has(alert.status)) {
      throw new ConflictError("Esta alerta ya está cerrada");
    }
    const cleanNote = note.trim();
    if (cleanNote.length < 5) {
      throw new ValidationError("Escribe por qué quitas la alerta");
    }
    await this.deps.repository.updateAlert({ ...alert, status: "RESOLVED", closedAt: this.deps.instants.now(), reviewNote: cleanNote.slice(0, 500), reviewedBy: context.actorId });
    await this.deps.audit.record({
      organizationId: context.organizationId,
      actorId: context.actorId,
      action: "DEFAULT_ALERT_WITHDRAWN",
      entity: "loan",
      entityId: alert.loanId,
      on: this.deps.clock.today(),
      details: { note: cleanNote.slice(0, 300) },
    });
  }

  async ofOrganization(context: RequestContext): Promise<DefaultAlertView[]> {
    await this.sweep();
    return (await this.deps.repository.alertsOfOrganization(context.organizationId)).map(alertView);
  }

  /** Las alertas sobre el DNI de quien está conectado (cuenta del mercado). */
  async mine(context: RequestContext): Promise<MyAlertView[]> {
    await this.sweep();
    const identity = await this.deps.repository.identityOfUser(context.actorId);
    if (!identity) {
      return [];
    }
    const alerts = await this.deps.repository.alertsByHash(identity.nationalIdHash);
    const views: MyAlertView[] = [];
    for (const alert of alerts) {
      views.push({
        id: alert.id,
        organizationName: (await this.deps.repository.organizationName(alert.organizationId)) ?? "Negocio",
        amountDueCents: alert.amountDueCents,
        status: alert.status,
        reportedOn: hondurasDay(alert.reportedAt),
        expiresOn: alert.expiresOn,
        disputeReason: alert.disputeReason,
        reviewNote: alert.reviewNote,
      });
    }
    return views;
  }

  /** La persona dice que la alerta no corresponde. Queda «en disputa» hasta que la plataforma la revise. */
  async dispute(context: RequestContext, alertId: string, reason: string): Promise<void> {
    const identity = await this.deps.repository.identityOfUser(context.actorId);
    const alert = await this.deps.repository.findAlert(alertId);
    if (!identity || !alert || alert.nationalIdHash !== identity.nationalIdHash) {
      throw new NotFoundError("Alerta", alertId);
    }
    if (alert.status !== "ACTIVE") {
      throw new ConflictError(alert.status === "DISPUTED" ? "Ya disputaste esta alerta: la plataforma la está revisando" : "Esta alerta ya está cerrada");
    }
    await this.deps.repository.updateAlert({ ...alert, status: "DISPUTED", disputeReason: reason.trim().slice(0, 500), disputedAt: this.deps.instants.now() });
  }

  async disputed(): Promise<DisputedAlertView[]> {
    await this.sweep();
    return (await this.deps.repository.disputedAlerts()).map((alert) => ({
      id: alert.id,
      organizationName: alert.organizationName,
      borrowerName: alert.borrowerName,
      amountDueCents: alert.amountDueCents,
      status: alert.status,
      reportedOn: hondurasDay(alert.reportedAt),
      expiresOn: alert.expiresOn,
      disputeReason: alert.disputeReason,
      disputedOn: alert.disputedAt ? hondurasDay(alert.disputedAt) : null,
      reviewNote: alert.reviewNote,
    }));
  }

  /** La plataforma (una persona) decide la disputa: se mantiene o se quita. Se avisa a quien la disputó. */
  async reviewDispute(context: RequestContext, alertId: string, input: ReviewDisputeRequest): Promise<void> {
    const alert = await this.deps.repository.findAlert(alertId);
    if (!alert) {
      throw new NotFoundError("Alerta", alertId);
    }
    if (alert.status !== "DISPUTED") {
      throw new ConflictError("Esta alerta no está en disputa");
    }
    const now = this.deps.instants.now();
    const note = input.note.trim().slice(0, 500);
    await this.deps.repository.updateAlert(
      input.decision === "REMOVE"
        ? { ...alert, status: "REMOVED", closedAt: now, reviewNote: note, reviewedBy: context.actorId }
        : { ...alert, status: "ACTIVE", reviewNote: note, reviewedBy: context.actorId },
    );
    await this.deps.audit.record({
      organizationId: context.organizationId,
      actorId: context.actorId,
      action: input.decision === "REMOVE" ? "DEFAULT_ALERT_REMOVED" : "DEFAULT_ALERT_KEPT",
      entity: "default_alert",
      entityId: alertId,
      on: this.deps.clock.today(),
      details: { note: note.slice(0, 300) },
    });
    const identity = await this.deps.repository.identityByHash(alert.nationalIdHash);
    if (identity) {
      await this.deps.notifier.addNotifications(
        [
          {
            userId: identity.userId,
            kind: "ALERT_REVIEWED",
            title: input.decision === "REMOVE" ? "Quitamos la alerta que disputaste" : "Revisamos tu disputa: la alerta se mantiene",
            body: note,
            link: "/mercado",
          },
        ],
        now,
      );
    }
  }
}

function decodePhoto(base64: string, label: string): IdentityPhoto {
  const bytes = Buffer.from(base64, "base64");
  if (bytes.length === 0 || bytes.length > MAX_ATTACHMENT_BYTES) {
    throw new ValidationError(`La ${label} debe pesar menos de 2 MB`);
  }
  const contentType = sniffContentType(bytes);
  if (contentType !== "image/jpeg" && contentType !== "image/png") {
    throw new ValidationError(`La ${label} debe ser una imagen JPG o PNG`);
  }
  return { bytes, contentType };
}

/**
 * La identidad de quien pide crédito en el mercado: un DNI = una cuenta en toda la plataforma, con foto del DNI y una selfie
 * sosteniéndolo que revisa una persona de la plataforma. Sin conexión al RNP nadie puede garantizarlo al 100 %: por eso hay revisión
 * humana y el aviso anti-suplantación.
 */
export class ApplicantIdentities {
  constructor(private readonly deps: TrustDeps & { alerts: DefaultAlerts }) {}

  async submit(context: RequestContext, input: SubmitIdentityRequest): Promise<MyIdentityView> {
    const nationalId = normalizeNationalId(input.nationalId);
    const hash = this.deps.protector.hash(nationalId);
    const owner = await this.deps.repository.identityByHash(hash);
    if (owner && owner.userId !== context.actorId) {
      throw new ConflictError("Ese DNI ya tiene una cuenta en CrediSmart. Si es tuyo y tú no la abriste, escríbenos a soporte.");
    }
    const current = await this.deps.repository.identityOfUser(context.actorId);
    if (current && current.status !== "REJECTED") {
      throw new ConflictError(current.status === "VERIFIED" ? "Tu identidad ya está verificada" : "Tu identidad ya está en revisión");
    }
    if (current && current.nationalIdHash !== hash && (await this.deps.repository.openAlertsByHash(current.nationalIdHash)).length > 0) {
      throw new ConflictError("No puedes cambiar el DNI de una cuenta con alertas abiertas");
    }
    await this.deps.repository.saveIdentity({
      userId: context.actorId,
      nationalIdHash: hash,
      nationalIdEncrypted: this.deps.protector.encrypt(nationalId),
      lastDigits: nationalId.slice(-4),
      documentPhoto: decodePhoto(input.documentPhotoBase64, "foto del DNI"),
      selfiePhoto: decodePhoto(input.selfiePhotoBase64, "selfie"),
      at: this.deps.instants.now(),
    });
    return this.mine(context);
  }

  async mine(context: RequestContext): Promise<MyIdentityView> {
    const identity = await this.deps.repository.identityOfUser(context.actorId);
    const alerts = await this.deps.alerts.mine(context);
    return {
      status: identity?.status ?? null,
      nationalIdMasked: identity ? maskNationalId(identity.lastDigits) : null,
      submittedOn: identity ? hondurasDay(identity.submittedAt) : null,
      reviewNote: identity?.reviewNote ?? null,
      alerts,
      blocked: alerts.some((alert) => alert.status === "ACTIVE"),
    };
  }

  /** Antes de publicar en el mercado: debe haber enviado su identidad y no tener alertas activas. */
  async assertCanPublish(userId: string): Promise<void> {
    const identity = await this.deps.repository.identityOfUser(userId);
    if (!identity || identity.status === "REJECTED") {
      throw new ValidationError("Antes de publicar, verifica tu identidad: tu DNI, una foto del DNI y una selfie sosteniéndolo.");
    }
    await this.deps.alerts.sweep();
    const active = (await this.deps.repository.openAlertsByHash(identity.nationalIdHash)).filter((alert) => alert.status === "ACTIVE");
    if (active.length > 0) {
      throw new ConflictError("Tu DNI tiene una alerta de incumplimiento activa. Ponte al día con ese negocio o disputa la alerta si no corresponde.");
    }
  }

  /** Al aceptar una oferta, el DNI que entrega debe ser el de su identidad (si ya la envió). */
  async assertSameNationalId(userId: string, nationalId: string): Promise<void> {
    const identity = await this.deps.repository.identityOfUser(userId);
    if (identity && identity.nationalIdHash !== this.deps.protector.hash(normalizeNationalId(nationalId))) {
      throw new ValidationError("El DNI no coincide con el de tu identidad en CrediSmart");
    }
  }

  /** El estado de identidad de varias cuentas (para que el prestamista vea el sello en las solicitudes). */
  async statusesOf(userIds: readonly string[]): Promise<Map<string, IdentityStatus>> {
    const statuses = new Map<string, IdentityStatus>();
    for (const userId of new Set(userIds)) {
      const identity = await this.deps.repository.identityOfUser(userId);
      if (identity) statuses.set(userId, identity.status);
    }
    return statuses;
  }

  /** Al eliminar la cuenta se borran las fotos; la huella del DNI se queda (quien tiene una alerta no puede abrir otra cuenta). */
  async purgePhotos(userId: string): Promise<void> {
    await this.deps.repository.purgeIdentityPhotos(userId);
  }

  async pending(): Promise<PendingIdentityView[]> {
    const pending = await this.deps.repository.pendingIdentities();
    const views: PendingIdentityView[] = [];
    for (const identity of pending) {
      views.push({
        userId: identity.userId,
        fullName: identity.fullName,
        phone: identity.phone,
        nationalIdMasked: maskNationalId(identity.lastDigits),
        submittedOn: hondurasDay(identity.submittedAt),
        openAlerts: (await this.deps.repository.openAlertsByHash(identity.nationalIdHash)).length,
      });
    }
    return views;
  }

  async photo(userId: string, which: "document" | "selfie"): Promise<IdentityPhoto> {
    const photo = await this.deps.repository.identityPhoto(userId, which);
    if (!photo) {
      throw new NotFoundError("Foto", userId);
    }
    return photo;
  }

  async review(context: RequestContext, userId: string, input: ReviewIdentityRequest): Promise<void> {
    const identity = await this.deps.repository.identityOfUser(userId);
    if (!identity) {
      throw new NotFoundError("Identidad", userId);
    }
    if (identity.status !== "PENDING") {
      throw new ConflictError("Esta identidad ya fue revisada");
    }
    const note = input.note?.trim() || null;
    if (input.decision === "REJECTED" && !note) {
      throw new ValidationError("Escribe qué debe corregir la persona");
    }
    const now = this.deps.instants.now();
    await this.deps.repository.reviewIdentity({ userId, status: input.decision, note, reviewerId: context.actorId, at: now });
    await this.deps.audit.record({
      organizationId: context.organizationId,
      actorId: context.actorId,
      action: input.decision === "VERIFIED" ? "IDENTITY_VERIFIED" : "IDENTITY_REJECTED",
      entity: "user",
      entityId: userId,
      on: this.deps.clock.today(),
      details: { note },
    });
    await this.deps.notifier.addNotifications(
      [
        {
          userId,
          kind: "IDENTITY_REVIEWED",
          title: input.decision === "VERIFIED" ? "Tu identidad está verificada" : "Revisa tu identidad: falta corregir algo",
          body: note,
          link: "/mercado",
        },
      ],
      now,
    );
  }
}

/** El Índice de Confianza de cada negocio verificado y las calificaciones de quien recibió un préstamo por el mercado. */
export class TrustRanking {
  constructor(private readonly deps: { repository: TrustRepository; instants: InstantClock }) {}

  async ranking(filter: { department?: string; kind?: "LENDER" | "COMMERCE" | "EMPLOYER"; limit: number }): Promise<RankingView> {
    const [rows, aprs] = await Promise.all([this.deps.repository.rankingRows(), this.deps.repository.allOfferAprsBp()]);
    const marketMedianAprBp = median(aprs);
    const average = (values: number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null);
    const scored = rows
      .filter((row) => row.completedLoans >= RANKING_MIN_COMPLETED)
      .filter((row) => !filter.department || row.department === filter.department)
      .filter((row) => !filter.kind || row.kind === filter.kind)
      .map((row) => {
        const averageOfferAprBp = average(row.offerAprsBp);
        const averageResponseHours = average(row.responseHours);
        const averageRating = average(row.ratings);
        const index = trustIndex({
          completedLoans: row.completedLoans,
          averageOfferAprBp: averageOfferAprBp === null ? null : Math.round(averageOfferAprBp),
          marketMedianAprBp,
          averageResponseHours,
          acceptedOffers: row.acceptedOffers,
          fulfilledOffers: row.fulfilledOffers,
          averageRating,
        });
        const badges: string[] = [];
        if (row.completedLoans >= 100) badges.push("Más de 100 créditos pagados");
        else if (row.completedLoans >= 20) badges.push("Más de 20 créditos pagados");
        if (averageResponseHours !== null && averageResponseHours <= 2) badges.push("Responde en menos de 2 horas");
        if (averageOfferAprBp !== null && marketMedianAprBp !== null && averageOfferAprBp <= marketMedianAprBp * 0.9) badges.push("Costo por debajo del mercado");
        if (row.acceptedOffers >= 3 && row.fulfilledOffers === row.acceptedOffers) badges.push("Cumple lo que ofrece");
        if (averageRating !== null && averageRating >= 4.5 && row.ratings.length >= 3) badges.push("Clientes satisfechos");
        return {
          row,
          index,
          averageOfferAprBp: averageOfferAprBp === null ? null : Math.round(averageOfferAprBp),
          averageResponseHours: averageResponseHours === null ? null : Math.round(averageResponseHours * 10) / 10,
          averageRating: averageRating === null ? null : Math.round(averageRating * 10) / 10,
          badges,
        };
      })
      .sort((first, second) => second.index.score - first.index.score || second.row.completedLoans - first.row.completedLoans || first.row.name.localeCompare(second.row.name));
    const entries: RankingEntryView[] = scored.slice(0, filter.limit).map((item, position) => ({
      position: position + 1,
      organizationId: item.row.organizationId,
      name: item.row.name,
      slug: item.row.slug,
      kind: item.row.kind,
      department: item.row.department,
      municipality: item.row.municipality,
      verifiedSince: item.row.verifiedSince,
      score: item.index.score,
      parts: item.index.parts,
      completedLoans: item.row.completedLoans,
      clientsRange: clientsRange(item.row.activeClients),
      averageOfferAprBp: item.averageOfferAprBp,
      averageResponseHours: item.averageResponseHours,
      averageRating: item.averageRating,
      ratingsCount: item.row.ratings.length,
      badges: item.badges,
    }));
    return {
      generatedAt: this.deps.instants.now().toISOString(),
      marketMedianAprBp,
      minimumCompleted: RANKING_MIN_COMPLETED,
      weights: { ...TRUST_WEIGHTS },
      entries,
    };
  }

  /** El índice de varios negocios (para mostrarlo junto a cada oferta del mercado). Sin índice si no llega al mínimo. */
  async scoresOf(organizationIds: readonly string[]): Promise<Map<string, number>> {
    const wanted = new Set(organizationIds);
    const scores = new Map<string, number>();
    if (wanted.size === 0) {
      return scores;
    }
    for (const entry of (await this.ranking({ limit: 50 })).entries) {
      if (wanted.has(entry.organizationId)) scores.set(entry.organizationId, entry.score);
    }
    return scores;
  }

  async publicStats(): Promise<PublicStatsView> {
    return this.deps.repository.publicStats();
  }

  /** Quien recibió un préstamo por el mercado califica al negocio (una vez, cuando su pedido ya se aprobó). */
  async rate(context: RequestContext, requestId: string, stars: number): Promise<void> {
    const accepted = await this.deps.repository.acceptedLenderOf(requestId, context.actorId);
    if (!accepted) {
      throw new NotFoundError("Solicitud", requestId);
    }
    if (!accepted.approved) {
      throw new ConflictError("Podrás calificar cuando el negocio apruebe tu pedido");
    }
    if ((await this.deps.repository.ratingOf(requestId)) !== null) {
      throw new ConflictError("Ya calificaste este crédito");
    }
    await this.deps.repository.saveRating({ requestId, organizationId: accepted.organizationId, stars, at: this.deps.instants.now() });
  }

  async ratingOf(requestId: string): Promise<number | null> {
    return this.deps.repository.ratingOf(requestId);
  }
}
