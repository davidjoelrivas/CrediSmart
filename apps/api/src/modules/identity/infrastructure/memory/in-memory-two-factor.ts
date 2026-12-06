import type { LoginChallenge, TwoFactorRecord, TwoFactorRepository } from "../../application/ports";

interface MemoryChallenge extends LoginChallenge {
  tokenHash: string;
  expiresAt: Date;
  usedAt: Date | null;
}

/** La verificación en dos pasos en memoria, para pruebas. Se comporta igual que la de PostgreSQL. */
export class InMemoryTwoFactor implements TwoFactorRepository {
  private readonly records = new Map<string, TwoFactorRecord>();
  private readonly backups = new Map<string, Array<{ id: string; codeHash: string; usedAt: Date | null }>>();
  private readonly challenges = new Map<string, MemoryChallenge>();

  async find(userId: string): Promise<TwoFactorRecord | null> {
    const record = this.records.get(userId);
    return record ? { ...record } : null;
  }

  async isEnabled(userId: string): Promise<boolean> {
    return this.records.get(userId)?.confirmed === true;
  }

  async enabledAmong(userIds: string[]): Promise<Set<string>> {
    return new Set(userIds.filter((id) => this.records.get(id)?.confirmed === true));
  }

  async saveUnconfirmed(userId: string, secret: string): Promise<void> {
    if (this.records.get(userId)?.confirmed) return;
    this.records.set(userId, { userId, secret, confirmed: false, lastStep: null });
  }

  async activate(userId: string, backupCodes: Array<{ id: string; codeHash: string }>): Promise<void> {
    const record = this.records.get(userId);
    if (!record || record.confirmed) throw new Error("No hay una configuración pendiente de confirmar");
    record.confirmed = true;
    this.backups.set(userId, backupCodes.map((code) => ({ ...code, usedAt: null })));
  }

  async acceptStep(userId: string, step: number): Promise<boolean> {
    const record = this.records.get(userId);
    if (!record || (record.lastStep !== null && record.lastStep >= step)) return false;
    record.lastStep = step;
    return true;
  }

  async useBackupCode(userId: string, codeHash: string, now: Date): Promise<boolean> {
    const code = this.backups.get(userId)?.find((item) => item.codeHash === codeHash && !item.usedAt);
    if (!code) return false;
    code.usedAt = now;
    return true;
  }

  async backupCodesLeft(userId: string): Promise<number> {
    return (this.backups.get(userId) ?? []).filter((code) => !code.usedAt).length;
  }

  async replaceBackupCodes(userId: string, backupCodes: Array<{ id: string; codeHash: string }>): Promise<void> {
    this.backups.set(userId, backupCodes.map((code) => ({ ...code, usedAt: null })));
  }

  async remove(userId: string): Promise<boolean> {
    const wasEnabled = this.records.get(userId)?.confirmed === true;
    this.records.delete(userId);
    this.backups.delete(userId);
    for (const [id, challenge] of this.challenges) {
      if (challenge.userId === userId) this.challenges.delete(id);
    }
    return wasEnabled;
  }

  async saveChallenge(challenge: { id: string; userId: string; tokenHash: string; expiresAt: Date }): Promise<void> {
    this.challenges.set(challenge.id, { ...challenge, attempts: 0, usedAt: null });
  }

  async findChallenge(tokenHash: string, now: Date): Promise<LoginChallenge | null> {
    const found = [...this.challenges.values()].find((item) => item.tokenHash === tokenHash && !item.usedAt && item.expiresAt > now);
    return found ? { id: found.id, userId: found.userId, attempts: found.attempts } : null;
  }

  async registerChallengeFailure(challengeId: string): Promise<number> {
    const challenge = this.challenges.get(challengeId);
    if (!challenge) return 0;
    challenge.attempts += 1;
    return challenge.attempts;
  }

  async consumeChallenge(challengeId: string, now: Date): Promise<boolean> {
    const challenge = this.challenges.get(challengeId);
    if (!challenge || challenge.usedAt || challenge.expiresAt <= now) return false;
    challenge.usedAt = now;
    return true;
  }
}
