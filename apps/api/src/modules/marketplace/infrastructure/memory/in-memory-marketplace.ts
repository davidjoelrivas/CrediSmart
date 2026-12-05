import { randomUUID } from "node:crypto";
import type { UserRecord } from "../../../identity/domain/user";
import type { CreditOffer, CreditRequest, OfferStatus } from "../../domain/credit-request";
import type { HandoffInfo, LenderInfo, LenderTarget, MarketplaceRepository, NewNotification, NotificationRecord } from "../../application/ports";

interface MemoryOrganizations {
  organizations: Map<string, { id: string; kind: "LENDER" | "PLATFORM"; verificationStatus: "PENDING" | "VERIFIED" | "SUSPENDED"; name: string; department: string | null; municipality: string | null; createdOn: string }>;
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

  async openRequestsInDepartment(department: string, now: Date): Promise<CreditRequest[]> {
    return [...this.requests.values()].filter((request) => request.department === department && request.status === "OPEN" && request.expiresAt > now).reverse();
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

  async lendersInDepartment(department: string): Promise<LenderTarget[]> {
    return [...this.platform.organizations.values()]
      .filter((organization) => organization.kind === "LENDER" && organization.verificationStatus === "VERIFIED" && organization.department === department)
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
    };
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
