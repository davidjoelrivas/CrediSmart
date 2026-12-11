import { randomUUID } from "node:crypto";
import type { UserRecord } from "../../../identity/domain/user";
import type { BusinessType, CreditKind, LenderPlan, MarketMetricsView } from "@app/contracts";
import type { CreditOffer, CreditRequest, CreditRequestStatus, OfferStatus } from "../../domain/credit-request";
import type { HandoffInfo, LenderInfo, LenderTarget, MarketplaceRepository, NewNotification, NotificationRecord, OfferTerms } from "../../application/ports";

interface MemoryOrganizations {
  organizations: Map<string, { id: string; kind: "LENDER" | "PLATFORM"; verificationStatus: "PENDING" | "VERIFIED" | "SUSPENDED"; name: string; department: string | null; municipality: string | null; createdOn: string; plan?: LenderPlan | null; businessType?: BusinessType }>;
  applications?: Map<string, { status: string }>;
  disabledModulesOf?: (organizationId: string) => string[];
}

/** Mercado en memoria, para probar la API sin base de datos. Lee los negocios y las cuentas de la plataforma en memoria. */
export class InMemoryMarketplaceRepository implements MarketplaceRepository {
  readonly requests = new Map<string, CreditRequest>();
  readonly offers = new Map<string, CreditOffer>();
  readonly notifications = new Map<string, NotificationRecord & { userId: string }>();

  constructor(
    private readonly platform: MemoryOrganizations,
    private readonly users: { records: Map<string, UserRecord> },
    /** Lee los pedidos de los prestamistas (en las pruebas viven en otro repositorio en memoria). */
    private readonly loanRequests: (organizationId: string, id: string) => Promise<HandoffInfo | null> = async () => null,
  ) {}

  async saveRequest(request: CreditRequest): Promise<void> {
    this.requests.set(request.id, request);
  }

  async findRequest(id: string): Promise<CreditRequest | null> {
    return this.requests.get(id) ?? null;
  }

  async openRequestOfApplicant(userId: string): Promise<CreditRequest | null> {
    return [...this.requests.values()].find((request) => request.applicantUserId === userId && request.status === "OPEN") ?? null;
  }

  async requestsOfApplicant(userId: string): Promise<CreditRequest[]> {
    return [...this.requests.values()].filter((request) => request.applicantUserId === userId).reverse();
  }

  async openRequestsInDepartment(department: string, kind: CreditKind, now: Date): Promise<CreditRequest[]> {
    return [...this.requests.values()]
      .filter((request) => request.department === department && request.kind === kind && request.status === "OPEN" && request.expiresAt > now)
      .reverse();
  }

  async expireOverdue(now: Date): Promise<void> {
    for (const request of this.requests.values()) {
      if (request.status === "OPEN" && request.expiresAt <= now) {
        this.requests.set(request.id, { ...request, status: "EXPIRED" });
      }
    }
  }

  async cancelRequest(id: string): Promise<void> {
    const request = this.requests.get(id)!;
    this.requests.set(id, { ...request, status: "CANCELLED" });
    for (const offer of this.offers.values()) {
      if (offer.requestId === id && offer.status === "SENT") {
        this.offers.set(offer.id, { ...offer, status: "DECLINED" });
      }
    }
  }

  async saveOffer(offer: CreditOffer): Promise<void> {
    this.offers.set(offer.id, offer);
  }

  async findOffer(id: string): Promise<CreditOffer | null> {
    return this.offers.get(id) ?? null;
  }

  async offersOfRequest(requestId: string): Promise<CreditOffer[]> {
    return [...this.offers.values()].filter((offer) => offer.requestId === requestId);
  }

  async offersOfRequests(requestIds: string[]): Promise<CreditOffer[]> {
    const wanted = new Set(requestIds);
    return [...this.offers.values()].filter((offer) => wanted.has(offer.requestId));
  }

  async reviseOffer(offer: CreditOffer): Promise<void> {
    const current = this.offers.get(offer.id);
    if (current && (current.status === "SENT" || current.status === "WITHDRAWN")) {
      this.offers.set(offer.id, { ...offer, status: "SENT" });
    }
  }

  async offerOfLender(requestId: string, organizationId: string): Promise<CreditOffer | null> {
    return [...this.offers.values()].find((offer) => offer.requestId === requestId && offer.lenderOrganizationId === organizationId) ?? null;
  }

  async setOfferStatus(id: string, status: OfferStatus): Promise<void> {
    this.offers.set(id, { ...this.offers.get(id)!, status });
  }

  async acceptOffer(input: { requestId: string; offerId: string; today: string; handoffLoanRequestId: string }): Promise<void> {
    const request = this.requests.get(input.requestId)!;
    if (request.status !== "OPEN") {
      throw new Error("La solicitud ya no está abierta");
    }
    this.requests.set(request.id, { ...request, status: "ACCEPTED", acceptedOfferId: input.offerId, acceptedOn: input.today, handoffLoanRequestId: input.handoffLoanRequestId });
    for (const offer of this.offers.values()) {
      if (offer.requestId !== input.requestId) continue;
      this.offers.set(offer.id, { ...offer, status: offer.id === input.offerId ? "ACCEPTED" : offer.status === "SENT" ? "DECLINED" : offer.status });
    }
  }

  async lendersInDepartment(department: string, businessType: BusinessType): Promise<LenderTarget[]> {
    return [...this.platform.organizations.values()]
      .filter(
        (organization) =>
          organization.kind === "LENDER" &&
          organization.verificationStatus === "VERIFIED" &&
          organization.department === department &&
          (organization.businessType ?? "LENDER") === businessType &&
          !(this.platform.disabledModulesOf?.(organization.id) ?? []).includes("MARKETPLACE"),
      )
      .map((organization) => ({
        organizationId: organization.id,
        name: organization.name,
        ownerUserIds: [...this.users.records.values()].filter((user) => user.organizationId === organization.id && user.role === "OWNER" && user.status === "ACTIVE").map((user) => user.id),
      }));
  }

  async lenderInfo(organizationId: string): Promise<LenderInfo | null> {
    const organization = this.platform.organizations.get(organizationId);
    if (!organization || organization.kind !== "LENDER") return null;
    return {
      name: organization.name,
      department: organization.department,
      municipality: organization.municipality,
      active: organization.verificationStatus !== "SUSPENDED",
      verifiedSince: organization.createdOn,
      businessType: organization.businessType ?? "LENDER",
    };
  }

  async recentOfferTerms(kind: CreditKind, department: string | undefined, since: Date, limit: number): Promise<OfferTerms[]> {
    return [...this.offers.values()]
      .filter((offer) => {
        const request = this.requests.get(offer.requestId);
        return offer.status !== "WITHDRAWN" && offer.createdAt >= since && request?.kind === kind && (department === undefined || request.department === department);
      })
      .sort((first, second) => second.createdAt.getTime() - first.createdAt.getTime())
      .slice(0, limit)
      .map((offer) => ({ rateBp: offer.rateBp, ratePeriod: offer.ratePeriod, interestMethod: offer.interestMethod }));
  }

  async lenderInfos(organizationIds: string[]): Promise<Map<string, LenderInfo>> {
    const found = new Map<string, LenderInfo>();
    for (const id of organizationIds) {
      const info = await this.lenderInfo(id);
      if (info) found.set(id, info);
    }
    return found;
  }

  async handoffStatus(lenderOrganizationId: string, loanRequestId: string): Promise<HandoffInfo | null> {
    return this.loanRequests(lenderOrganizationId, loanRequestId);
  }

  async addNotifications(notifications: NewNotification[], at: Date): Promise<void> {
    for (const item of notifications) {
      const id = randomUUID();
      this.notifications.set(id, { id, userId: item.userId, kind: item.kind, title: item.title, body: item.body ?? null, link: item.link ?? null, readAt: null, createdAt: at });
    }
  }

  async notificationsOf(userId: string, limit: number): Promise<NotificationRecord[]> {
    return [...this.notifications.values()].filter((item) => item.userId === userId).reverse().slice(0, limit);
  }

  async metrics(now: Date, since: Date): Promise<Omit<MarketMetricsView, "generatedAt">> {
    const lenders = [...this.platform.organizations.values()].filter((organization) => organization.kind === "LENDER");
    const requests = [...this.requests.values()];
    const offers = [...this.offers.values()].filter((offer) => offer.status !== "WITHDRAWN");
    const isOpen = (request: CreditRequest) => request.status === "OPEN" && request.expiresAt > now;
    const average = (values: number[]) => (values.length === 0 ? null : Math.round(values.reduce((sum, value) => sum + value, 0) / values.length));
    const firstOfferHours = requests
      .map((request) => {
        const times = offers.filter((offer) => offer.requestId === request.id).map((offer) => offer.createdAt.getTime());
        return times.length === 0 ? null : (Math.min(...times) - request.createdAt.getTime()) / 3_600_000;
      })
      .filter((hours): hours is number => hours !== null);
    const handoffs = { pending: 0, approved: 0, rejected: 0 };
    for (const request of requests) {
      const accepted = offers.find((offer) => offer.requestId === request.id && offer.status === "ACCEPTED");
      if (!request.handoffLoanRequestId || !accepted) continue;
      const info = await this.loanRequests(accepted.lenderOrganizationId, request.handoffLoanRequestId);
      if (info?.status === "PENDING") handoffs.pending++;
      if (info?.status === "APPROVED") handoffs.approved++;
      if (info?.status === "REJECTED") handoffs.rejected++;
    }
    const plans = new Map<LenderPlan | null, number>();
    for (const lender of lenders) plans.set(lender.plan ?? null, (plans.get(lender.plan ?? null) ?? 0) + 1);
    const departments = new Map<string, { openRequests: number; verifiedLenders: number }>();
    const entry = (department: string) => departments.get(department) ?? departments.set(department, { openRequests: 0, verifiedLenders: 0 }).get(department)!;
    for (const request of requests.filter(isOpen)) entry(request.department).openRequests++;
    for (const lender of lenders) if (lender.verificationStatus === "VERIFIED" && lender.department) entry(lender.department).verifiedLenders++;
    const firstHours = firstOfferHours.length === 0 ? null : Math.round((firstOfferHours.reduce((sum, value) => sum + value, 0) / firstOfferHours.length) * 10) / 10;
    return {
      lenders: {
        verified: lenders.filter((lender) => lender.verificationStatus === "VERIFIED").length,
        suspended: lenders.filter((lender) => lender.verificationStatus === "SUSPENDED").length,
        pendingApplications: [...(this.platform.applications?.values() ?? [])].filter((application) => application.status === "REQUESTED" || application.status === "IN_REVIEW").length,
        byPlan: [...plans.entries()].map(([plan, count]) => ({ plan, count })),
      },
      applicants: { active: [...this.users.records.values()].filter((user) => user.role === "APPLICANT" && user.status === "ACTIVE").length },
      requests: {
        total: requests.length,
        open: requests.filter(isOpen).length,
        accepted: requests.filter((request) => request.status === "ACCEPTED").length,
        expired: requests.filter((request) => request.status === "EXPIRED" || (request.status === "OPEN" && request.expiresAt <= now)).length,
        cancelled: requests.filter((request) => request.status === "CANCELLED").length,
        last30Days: requests.filter((request) => request.createdAt >= since).length,
        withOffers: new Set(offers.map((offer) => offer.requestId)).size,
      },
      offers: {
        total: offers.length,
        averageAprBp: average(offers.map((offer) => offer.aprBp)),
        acceptedAverageAprBp: average(offers.filter((offer) => offer.status === "ACCEPTED").map((offer) => offer.aprBp)),
        averageHoursToFirstOffer: firstHours,
      },
      handoffs,
      departments: [...departments.entries()]
        .map(([department, value]) => ({ department, ...value }))
        .sort((a, b) => b.openRequests - a.openRequests || a.department.localeCompare(b.department)),
    };
  }

  async requestsForModeration(status: CreditRequestStatus | undefined, limit: number): Promise<Array<CreditRequest & { applicantName: string; offersCount: number }>> {
    return [...this.requests.values()]
      .filter((request) => !status || request.status === status)
      .reverse()
      .slice(0, limit)
      .map((request) => ({
        ...request,
        applicantName: this.users.records.get(request.applicantUserId)?.fullName ?? "",
        offersCount: [...this.offers.values()].filter((offer) => offer.requestId === request.id && offer.status !== "WITHDRAWN").length,
      }));
  }

  async deleteNotificationsOf(userId: string): Promise<void> {
    for (const [id, item] of this.notifications) {
      if (item.userId === userId) {
        this.notifications.delete(id);
      }
    }
  }

  async unreadCount(userId: string): Promise<number> {
    return [...this.notifications.values()].filter((item) => item.userId === userId && item.readAt === null).length;
  }

  async markRead(userId: string, ids: string[] | undefined, at: Date): Promise<void> {
    for (const item of this.notifications.values()) {
      if (item.userId === userId && item.readAt === null && (ids === undefined || ids.includes(item.id))) {
        this.notifications.set(item.id, { ...item, readAt: at });
      }
    }
  }
}
