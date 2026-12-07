import type { CertificateStatsView, CertificateSummaryView, CertificateView, PublicCertificateView } from "@app/contracts";
import type { AuditLog } from "../../audit/application/ports";
import { assessBorrowers } from "../../lending/application/risk-queries";
import { ConflictError, NotFoundError, ValidationError } from "../../../shared/application/errors";
import type { Clock, IdGenerator, InstantClock, RequestContext } from "../../../shared/application/ports";
import type { Repositories } from "../../../shared/application/repositories";
import { addDays, CERTIFICATE_DAYS, labelOf, newCertificateCode, normalizeCertificateCode, statusOf, type PaymentCertificate } from "../domain/certificate";
import type { CertificateRepository } from "./ports";

const INVALID_CODE = "Ese código no corresponde a ninguna constancia vigente. Revisa que esté completo o pídele a tu prestamista una nueva.";

interface Deps {
  repository: CertificateRepository;
  repositories: Repositories;
  /** El nombre del negocio que emitió la constancia. */
  organizationName: (organizationId: string) => Promise<string>;
  /** Las solicitudes de una persona en el mercado (para adjuntarles la constancia). */
  requests: { requestsOfApplicant(userId: string): Promise<Array<{ id: string; status: string }>> };
  audit: AuditLog;
  clock: Clock;
  instants: InstantClock;
  ids: IdGenerator;
}

/**
 * La constancia de pagos que controla el cliente. El prestamista emite a SU cliente un papel con los hechos de cómo le ha pagado y un
 * código; la persona decide a quién se lo muestra, puede anularlo cuando quiera y, si quiere, adjuntarlo a su solicitud del mercado.
 * No hay ninguna base compartida entre prestamistas (eso sería actividad de buró de crédito): cada constancia solo dice lo que ese
 * prestamista sabe de su propio cliente, y el sistema no la interpreta ni decide nada con ella.
 */
export class PaymentCertificates {
  constructor(private readonly deps: Deps) {}

  private viewOf(certificate: PaymentCertificate, lenderName: string, today: string): CertificateView {
    return {
      id: certificate.id,
      code: certificate.code,
      borrowerId: certificate.borrowerId,
      borrowerLabel: certificate.borrowerLabel,
      lenderName,
      issuedOn: certificate.issuedOn,
      expiresOn: certificate.expiresOn,
      status: statusOf(certificate, today),
      stats: certificate.stats,
    };
  }

  /** El prestamista emite la constancia de un cliente. La anterior (si tenía) queda anulada: vale solo la última. */
  async issue(context: RequestContext, borrowerId: string): Promise<CertificateView> {
    const today = this.deps.clock.today();
    const borrower = await this.deps.repositories.borrowers.findById(context.organizationId, borrowerId);
    if (!borrower) {
      throw new NotFoundError("Cliente", borrowerId);
    }
    const assessment = (await assessBorrowers(this.deps.repositories, context.organizationId, [borrowerId], today)).get(borrowerId)!;
    const { stats } = assessment;
    if (stats.dueInstallments === 0 && stats.paidOffLoans === 0) {
      throw new ValidationError("Todavía no tiene historial de pagos: la constancia necesita al menos una cuota que ya haya vencido o un préstamo pagado");
    }
    const certificateStats: CertificateStatsView = {
      dueInstallments: stats.dueInstallments,
      paidOnTime: stats.paidOnTime,
      paidLate: stats.paidLate,
      unpaidOverdue: stats.unpaidOverdue,
      worstDaysLate: stats.worstDaysLate,
      paidOffLoans: stats.paidOffLoans,
      writtenOffLoans: stats.writtenOffLoans,
    };
    const now = this.deps.instants.now();
    for (const previous of await this.deps.repository.listByBorrower(context.organizationId, borrowerId)) {
      if (!previous.revokedAt) {
        await this.deps.repository.revoke(previous.id, context.actorId, now);
      }
    }
    const certificate: PaymentCertificate = {
      id: this.deps.ids.newId(),
      organizationId: context.organizationId,
      borrowerId,
      issuedBy: context.actorId,
      code: newCertificateCode(),
      borrowerLabel: labelOf(borrower.fullName),
      stats: certificateStats,
      issuedOn: today,
      expiresOn: addDays(today, CERTIFICATE_DAYS),
      revokedAt: null,
    };
    await this.deps.repository.save(certificate);
    await this.deps.audit.record({
      organizationId: context.organizationId,
      actorId: context.actorId,
      action: "CERTIFICATE_ISSUED",
      entity: "borrower",
      entityId: borrowerId,
      on: today,
      details: { dueInstallments: stats.dueInstallments, paidOnTime: stats.paidOnTime, paidLate: stats.paidLate },
    });
    return this.viewOf(certificate, await this.deps.organizationName(context.organizationId), today);
  }

  async forBorrower(context: RequestContext, borrowerId: string): Promise<CertificateView[]> {
    const today = this.deps.clock.today();
    const name = await this.deps.organizationName(context.organizationId);
    return (await this.deps.repository.listByBorrower(context.organizationId, borrowerId)).map((certificate) => this.viewOf(certificate, name, today));
  }

  /** Las constancias de quien entra al portal (la persona misma). */
  async mine(context: RequestContext, borrowerId: string | null): Promise<CertificateView[]> {
    return borrowerId ? this.forBorrower(context, borrowerId) : [];
  }

  /** El prestamista anula una constancia que emitió. */
  async revokeAsLender(context: RequestContext, certificateId: string): Promise<CertificateView> {
    const certificate = await this.deps.repository.findById(certificateId);
    if (!certificate || certificate.organizationId !== context.organizationId) {
      throw new NotFoundError("Constancia", certificateId);
    }
    return this.revoke(certificate, context.actorId);
  }

  /** La persona anula su propia constancia: el código deja de servir para quien lo tenga. */
  async revokeAsBorrower(context: RequestContext, borrowerId: string | null, certificateId: string): Promise<CertificateView> {
    const certificate = await this.deps.repository.findById(certificateId);
    if (!certificate || !borrowerId || certificate.borrowerId !== borrowerId || certificate.organizationId !== context.organizationId) {
      throw new NotFoundError("Constancia", certificateId);
    }
    return this.revoke(certificate, context.actorId);
  }

  private async revoke(certificate: PaymentCertificate, actorId: string): Promise<CertificateView> {
    const now = this.deps.instants.now();
    if (!(await this.deps.repository.revoke(certificate.id, actorId, now))) {
      throw new ConflictError("Esta constancia ya estaba anulada");
    }
    await this.deps.audit.record({
      organizationId: certificate.organizationId,
      actorId,
      action: "CERTIFICATE_REVOKED",
      entity: "borrower",
      entityId: certificate.borrowerId,
      on: this.deps.clock.today(),
      details: { byBorrower: actorId !== certificate.issuedBy },
    });
    const updated = (await this.deps.repository.findById(certificate.id))!;
    return this.viewOf(updated, await this.deps.organizationName(updated.organizationId), this.deps.clock.today());
  }

  /** Cualquiera con el código comprueba una constancia. Sin datos personales: solo el nombre de pila y la inicial. */
  async verify(code: string): Promise<PublicCertificateView | null> {
    const normalized = normalizeCertificateCode(code);
    const certificate = normalized ? await this.deps.repository.findByCode(normalized) : null;
    if (!certificate) {
      return null;
    }
    const status = statusOf(certificate, this.deps.clock.today());
    return {
      valid: status === "VALID",
      status,
      borrowerLabel: certificate.borrowerLabel,
      lenderName: await this.deps.organizationName(certificate.organizationId),
      issuedOn: certificate.issuedOn,
      expiresOn: certificate.expiresOn,
      stats: certificate.stats,
    };
  }

  /** La persona adjunta su constancia a una solicitud abierta del mercado. Solo una vigente. */
  async attach(context: RequestContext, requestId: string, code: string): Promise<CertificateSummaryView> {
    await this.requireOpenRequest(context, requestId);
    const normalized = normalizeCertificateCode(code);
    const certificate = normalized ? await this.deps.repository.findByCode(normalized) : null;
    if (!certificate || statusOf(certificate, this.deps.clock.today()) !== "VALID") {
      throw new ValidationError(INVALID_CODE);
    }
    await this.deps.repository.attach(requestId, certificate.id, this.deps.instants.now());
    await this.deps.audit.record({
      organizationId: context.organizationId,
      actorId: context.actorId,
      action: "CERTIFICATE_ATTACHED",
      entity: "credit_request",
      entityId: requestId,
      on: this.deps.clock.today(),
      details: { issuedOn: certificate.issuedOn },
    });
    return this.summaryOf(certificate, await this.deps.organizationName(certificate.organizationId));
  }

  async detach(context: RequestContext, requestId: string): Promise<void> {
    await this.requireOpenRequest(context, requestId);
    await this.deps.repository.detach(requestId);
  }

  /** Lo que ven los prestamistas del mercado: solo constancias vigentes, sin el nombre de la persona. */
  async summariesFor(requestIds: readonly string[]): Promise<Map<string, CertificateSummaryView>> {
    const today = this.deps.clock.today();
    const found = await this.deps.repository.forRequests(requestIds);
    const names = new Map<string, string>();
    const result = new Map<string, CertificateSummaryView>();
    for (const [requestId, certificate] of found) {
      if (statusOf(certificate, today) !== "VALID") continue;
      if (!names.has(certificate.organizationId)) names.set(certificate.organizationId, await this.deps.organizationName(certificate.organizationId));
      result.set(requestId, this.summaryOf(certificate, names.get(certificate.organizationId)));
    }
    return result;
  }

  private summaryOf(certificate: PaymentCertificate, lenderName = ""): CertificateSummaryView {
    return { lenderName, issuedOn: certificate.issuedOn, expiresOn: certificate.expiresOn, stats: certificate.stats };
  }

  private async requireOpenRequest(context: RequestContext, requestId: string): Promise<void> {
    const mine = await this.deps.requests.requestsOfApplicant(context.actorId);
    const request = mine.find((item) => item.id === requestId);
    // Una solicitud de otra persona «no existe» para quien intenta adjuntarle algo.
    if (!request) {
      throw new NotFoundError("Solicitud", requestId);
    }
    if (request.status !== "OPEN") {
      throw new ConflictError("Solo se puede cambiar la constancia de una solicitud abierta");
    }
  }
}
