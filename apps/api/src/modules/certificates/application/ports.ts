import type { PaymentCertificate } from "../domain/certificate";

export interface CertificateRepository {
  save(certificate: PaymentCertificate): Promise<void>;
  findById(id: string): Promise<PaymentCertificate | null>;
  findByCode(code: string): Promise<PaymentCertificate | null>;
  /** Más recientes primero. */
  listByBorrower(organizationId: string, borrowerId: string): Promise<PaymentCertificate[]>;
  /** Anula la constancia. Falso si ya estaba anulada. */
  revoke(id: string, revokedBy: string, at: Date): Promise<boolean>;
  /** Adjunta una constancia a una solicitud del mercado (reemplaza la que hubiera). */
  attach(requestId: string, certificateId: string, at: Date): Promise<void>;
  detach(requestId: string): Promise<void>;
  /** La constancia adjunta de cada solicitud (solo las que tienen). */
  forRequests(requestIds: readonly string[]): Promise<Map<string, PaymentCertificate>>;
}
