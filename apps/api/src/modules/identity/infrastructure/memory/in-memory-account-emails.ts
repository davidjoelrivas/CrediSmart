import { DuplicateUserError, type AccountEmailRepository, type EmailSettings, type MailRecipient, type PendingEmailCode } from "../../application/ports";
import type { InMemoryUserRepository } from "./in-memory-identity";

interface ResetToken {
  userId: string;
  expiresAt: Date;
  usedAt: Date | null;
}

/** Correo de las cuentas en memoria, para pruebas. El correo vive en los usuarios; aquí, si se comprobó y lo demás. */
export class InMemoryAccountEmails implements AccountEmailRepository {
  readonly tokens = new Map<string, ResetToken>();
  readonly codes = new Map<string, PendingEmailCode & { userId: string; usedAt: Date | null }>();
  /** Qué correo se comprobó en cada cuenta: si el correo de la cuenta cambia, deja de contar como comprobado. */
  private readonly verified = new Map<string, string>();
  private readonly muted = new Set<string>();

  /** `businessNames` dice cómo se presenta cada negocio en sus correos (null para la plataforma). */
  constructor(
    private readonly users: InMemoryUserRepository,
    private readonly businessNames: (organizationId: string) => Promise<string | null> = async () => null,
  ) {}

  async saveResetToken(token: { id: string; userId: string; tokenHash: string; expiresAt: Date }, now: Date): Promise<void> {
    for (const existing of this.tokens.values()) {
      if (existing.userId === token.userId && !existing.usedAt) existing.usedAt = now;
    }
    this.tokens.set(token.tokenHash, { userId: token.userId, expiresAt: token.expiresAt, usedAt: null });
  }

  async activeResetToken(tokenHash: string, now: Date): Promise<string | null> {
    const token = this.tokens.get(tokenHash);
    return token && !token.usedAt && token.expiresAt > now ? token.userId : null;
  }

  async consumeResetToken(tokenHash: string, now: Date): Promise<string | null> {
    const userId = await this.activeResetToken(tokenHash, now);
    if (userId) this.tokens.get(tokenHash)!.usedAt = now;
    return userId;
  }

  async saveEmailCode(code: { id: string; userId: string; email: string; codeHash: string; expiresAt: Date }): Promise<void> {
    for (const [id, existing] of this.codes) {
      if (existing.userId === code.userId && !existing.usedAt) this.codes.delete(id);
    }
    this.codes.set(code.id, { ...code, attempts: 0, usedAt: null });
  }

  async pendingEmailCode(userId: string): Promise<PendingEmailCode | null> {
    const found = [...this.codes.values()].find((code) => code.userId === userId && !code.usedAt);
    return found ? { id: found.id, email: found.email, codeHash: found.codeHash, attempts: found.attempts, expiresAt: found.expiresAt } : null;
  }

  async registerFailedCodeAttempt(codeId: string): Promise<void> {
    const code = this.codes.get(codeId);
    if (code) code.attempts++;
  }

  async confirmEmail(codeId: string, userId: string, email: string, now: Date): Promise<void> {
    for (const record of this.users.records.values()) {
      if (record.id !== userId && record.email === email) throw new DuplicateUserError("Ya existe una cuenta con ese correo");
    }
    this.codes.get(codeId)!.usedAt = now;
    const record = this.users.records.get(userId)!;
    this.users.records.set(userId, { ...record, email });
    this.verified.set(userId, email);
  }

  async settingsOf(userId: string): Promise<EmailSettings | null> {
    const record = this.users.records.get(userId);
    if (!record) return null;
    return { email: record.email, verified: record.email !== null && this.verified.get(userId) === record.email, notifications: !this.muted.has(userId) && record.status === "ACTIVE" };
  }

  async markEmailVerified(userId: string): Promise<void> {
    const email = this.users.records.get(userId)?.email;
    if (email) this.verified.set(userId, email);
  }

  async setNotifications(userId: string, enabled: boolean): Promise<void> {
    if (enabled) this.muted.delete(userId);
    else this.muted.add(userId);
  }

  async mailRecipients(userIds: string[]): Promise<MailRecipient[]> {
    const recipients: MailRecipient[] = [];
    for (const userId of new Set(userIds)) {
      const record = this.users.records.get(userId);
      const settings = await this.settingsOf(userId);
      if (record?.email && record.status === "ACTIVE" && settings?.verified && settings.notifications) {
        recipients.push({ userId, email: record.email, fullName: record.fullName, role: record.role, businessName: await this.businessNames(record.organizationId) });
      }
    }
    return recipients;
  }

  async businessNameOf(organizationId: string): Promise<string | null> {
    return this.businessNames(organizationId);
  }
}
