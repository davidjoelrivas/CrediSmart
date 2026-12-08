/** Un correo listo para enviar: siempre con versión de texto simple y versión HTML. */
export interface MailMessage {
  to: string;
  toName?: string | null;
  subject: string;
  text: string;
  html: string;
}

/**
 * El envío de correos. Sin proveedor configurado está apagado (`enabled` falso) y no envía nada: el sistema funciona igual,
 * solo que sin correos. `send` nunca lanza un error: un correo que no sale no debe tumbar la operación que lo originó;
 * devuelve si el proveedor lo aceptó.
 */
export interface Mailer {
  readonly enabled: boolean;
  send(message: MailMessage): Promise<boolean>;
}

export const NO_MAILER: Mailer = {
  enabled: false,
  send: async () => false,
};

const escapeHtml = (value: string): string =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/**
 * Arma un correo sencillo y legible en cualquier programa: saludo, párrafos, un botón opcional y una nota al pie.
 * Todo el texto se escapa: un nombre o un motivo escrito por una persona no puede inyectar HTML.
 */
export function composeMail(input: {
  to: string;
  toName?: string | null;
  subject: string;
  greeting: string;
  paragraphs: string[];
  action?: { label: string; url: string };
  footer: string;
}): MailMessage {
  const textParts = [input.greeting, "", ...input.paragraphs.flatMap((paragraph) => [paragraph, ""])];
  if (input.action) {
    textParts.push(`${input.action.label}: ${input.action.url}`, "");
  }
  textParts.push("—", input.footer, "CrediSmart");

  const button = input.action
    ? `<p style="margin:24px 0"><a href="${escapeHtml(input.action.url)}" style="background:#12355b;color:#ffffff;padding:12px 22px;border-radius:10px;text-decoration:none;display:inline-block;font-weight:600">${escapeHtml(input.action.label)}</a></p>
<p style="font-size:13px;color:#555">Si el botón no funciona, copia esta dirección en tu navegador:<br>${escapeHtml(input.action.url)}</p>`
    : "";
  const html = `<!doctype html>
<html lang="es"><body style="margin:0;padding:24px;background:#f6f8fb;font-family:Arial,Helvetica,sans-serif;color:#10223a">
<div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:16px;padding:28px;border:1px solid #dae1ea">
<p style="font-size:18px;font-weight:700;color:#12355b;margin:0 0 16px">CrediSmart <span style="color:#ff6b57">&bull;</span></p>
<p>${escapeHtml(input.greeting)}</p>
${input.paragraphs.map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`).join("\n")}
${button}
<hr style="border:none;border-top:1px solid #dae1ea;margin:24px 0">
<p style="font-size:12px;color:#666">${escapeHtml(input.footer)}</p>
</div></body></html>`;

  return { to: input.to, toName: input.toName ?? null, subject: input.subject, text: textParts.join("\n"), html };
}
