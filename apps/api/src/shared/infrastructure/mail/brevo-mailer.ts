import { NO_MAILER, senderDisplayName, type Mailer, type MailMessage } from "../../application/mail";

const BREVO_URL = "https://api.brevo.com/v3/smtp/email";

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<{ ok: boolean; status: number }>;
type WarnLike = (message: string) => void;

/**
 * Envía correos por la API web de Brevo (HTTPS, puerto 443). No usa SMTP porque los servidores gratuitos de Render bloquean
 * los puertos de SMTP. Un fallo del proveedor se anota en el registro (sin la dirección de la persona) y no interrumpe nada.
 */
export class BrevoMailer implements Mailer {
  readonly enabled = true;

  constructor(
    private readonly options: {
      apiKey: string;
      fromAddress: string;
      fromName: string;
      fetch?: FetchLike;
      warn?: WarnLike;
      timeoutMs?: number;
    },
  ) {}

  async send(message: MailMessage): Promise<boolean> {
    const doFetch: FetchLike = this.options.fetch ?? ((url, init) => fetch(url, init));
    const warn: WarnLike = this.options.warn ?? ((text) => console.warn(text));
    try {
      const response = await doFetch(BREVO_URL, {
        method: "POST",
        headers: { "api-key": this.options.apiKey, "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          sender: { name: senderDisplayName(this.options.fromName, message.senderName), email: this.options.fromAddress },
          to: [message.toName ? { email: message.to, name: message.toName } : { email: message.to }],
          subject: message.subject,
          htmlContent: message.html,
          textContent: message.text,
        }),
        signal: AbortSignal.timeout(this.options.timeoutMs ?? 8000),
      });
      if (!response.ok) {
        warn(`Correo no enviado: el proveedor respondió ${response.status}`);
      }
      return response.ok;
    } catch (error) {
      warn(`Correo no enviado: ${error instanceof Error ? error.name : "error desconocido"}`);
      return false;
    }
  }
}

/**
 * El envío de correos según el entorno: con BREVO_API_KEY y MAIL_FROM_ADDRESS se enciende; sin ellas queda apagado.
 * MAIL_FROM_NAME es opcional (por omisión, «CrediSmart»).
 */
export function mailerFromEnv(env: NodeJS.ProcessEnv = process.env, warn?: WarnLike): Mailer {
  const apiKey = env.BREVO_API_KEY?.trim();
  const fromAddress = env.MAIL_FROM_ADDRESS?.trim();
  if (!apiKey || !fromAddress) {
    return NO_MAILER;
  }
  return new BrevoMailer({ apiKey, fromAddress, fromName: env.MAIL_FROM_NAME?.trim() || "CrediSmart", warn });
}
