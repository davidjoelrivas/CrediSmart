import type { Mailer, MailMessage } from "../shared/application/mail";

/** Buzón de pruebas: guarda cada correo en lugar de enviarlo. Nunca sale nada a internet. */
export class RecordingMailer implements Mailer {
  readonly enabled = true;
  readonly sent: MailMessage[] = [];
  /** Para simular que el proveedor no acepta el correo. */
  failing = false;

  async send(message: MailMessage): Promise<boolean> {
    if (this.failing) {
      return false;
    }
    this.sent.push(message);
    return true;
  }

  to(address: string): MailMessage[] {
    return this.sent.filter((message) => message.to === address);
  }

  last(address: string): MailMessage | undefined {
    return this.to(address).at(-1);
  }
}
