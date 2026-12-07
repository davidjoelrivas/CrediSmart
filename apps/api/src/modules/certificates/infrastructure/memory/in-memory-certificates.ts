import type { CertificateRepository } from "../../application/ports";
import type { PaymentCertificate } from "../../domain/certificate";

/** Las constancias en memoria, para pruebas. Se comporta igual que la de PostgreSQL. */
export class InMemoryCertificateRepository implements CertificateRepository {
  private readonly certificates = new Map<string, PaymentCertificate>();
  private readonly links = new Map<string, string>();

  async save(certificate: PaymentCertificate): Promise<void> {
    if ([...this.certificates.values()].some((existing) => existing.code === certificate.code)) {
      throw new Error("El código ya existe");
    }
    this.certificates.set(certificate.id, { ...certificate });
  }

  async findById(id: string): Promise<PaymentCertificate | null> {
    const found = this.certificates.get(id);
    return found ? { ...found } : null;
  }

  async findByCode(code: string): Promise<PaymentCertificate | null> {
    const found = [...this.certificates.values()].find((certificate) => certificate.code === code);
    return found ? { ...found } : null;
  }

  async listByBorrower(organizationId: string, borrowerId: string): Promise<PaymentCertificate[]> {
    return [...this.certificates.values()]
      .filter((certificate) => certificate.organizationId === organizationId && certificate.borrowerId === borrowerId)
      // Lo último guardado primero; entre fechas distintas, la más reciente (el orden estable conserva lo anterior).
      .reverse()
      .sort((a, b) => b.issuedOn.localeCompare(a.issuedOn))
      .map((certificate) => ({ ...certificate }));
  }

  async revoke(id: string, _revokedBy: string, at: Date): Promise<boolean> {
    const certificate = this.certificates.get(id);
    if (!certificate || certificate.revokedAt) return false;
    certificate.revokedAt = at;
    return true;
  }

  async attach(requestId: string, certificateId: string): Promise<void> {
    this.links.set(requestId, certificateId);
  }

  async detach(requestId: string): Promise<void> {
    this.links.delete(requestId);
  }

  async forRequests(requestIds: readonly string[]): Promise<Map<string, PaymentCertificate>> {
    const result = new Map<string, PaymentCertificate>();
    for (const requestId of requestIds) {
      const certificate = this.certificates.get(this.links.get(requestId) ?? "");
      if (certificate) result.set(requestId, { ...certificate });
    }
    return result;
  }
}
