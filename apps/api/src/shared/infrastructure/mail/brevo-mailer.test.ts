import { describe, expect, it } from "vitest";
import { composeMail, NO_MAILER, senderDisplayName } from "../../application/mail";
import { BrevoMailer, mailerFromEnv } from "./brevo-mailer";

const message = composeMail({
  to: "persona@ejemplo.com",
  toName: "Persona <b>",
  subject: "Asunto",
  greeting: "Hola, <Juan>:",
  paragraphs: ["Motivo: <script>alert(1)</script> & más"],
  action: { label: "Abrir", url: "https://credismart.test/mercado?a=1&b=2" },
  footer: "Pie",
});

describe("composeMail", () => {
  it("escapa todo lo que escribe una persona y deja una versión de texto simple", () => {
    expect(message.html).not.toContain("<script>");
    expect(message.html).toContain("&lt;script&gt;alert(1)&lt;/script&gt; &amp; más");
    expect(message.html).toContain("Hola, &lt;Juan&gt;:");
    expect(message.html).toContain('href="https://credismart.test/mercado?a=1&amp;b=2"');
    expect(message.text).toContain("Motivo: <script>alert(1)</script> & más");
    expect(message.text).toContain("Abrir: https://credismart.test/mercado?a=1&b=2");
  });
});

describe("correo a nombre de un negocio", () => {
  it("el remitente es «Negocio (vía CrediSmart)», sin nada que altere el encabezado", () => {
    expect(senderDisplayName("CrediSmart", "Juan Créditos")).toBe("Juan Créditos (vía CrediSmart)");
    expect(senderDisplayName("CrediSmart", null)).toBe("CrediSmart");
    expect(senderDisplayName("CrediSmart", "   ")).toBe("CrediSmart");
    expect(senderDisplayName("CrediSmart", 'Juan\r\nBcc: otro@x.com "<b>"')).toBe("Juan Bcc: otro@x.com b (vía CrediSmart)");
    expect(senderDisplayName("CrediSmart", "x".repeat(200))).toBe(`${"x".repeat(60)} (vía CrediSmart)`);
  });

  it("el negocio encabeza el correo (escapado) y al pie dice «Con tecnología de CrediSmart»", () => {
    const mail = composeMail({ to: "a@b.co", subject: "S", greeting: "Hola:", paragraphs: ["P"], footer: "Pie", business: "Créditos <Juan>" });
    expect(mail.senderName).toBe("Créditos <Juan>");
    expect(mail.html).toContain("Créditos &lt;Juan&gt; <span");
    expect(mail.html).toContain("Con tecnología de CrediSmart");
    expect(mail.text.endsWith("Créditos <Juan> · Con tecnología de CrediSmart")).toBe(true);
    expect(message.senderName).toBeNull();
    expect(message.html).not.toContain("Con tecnología de CrediSmart");
  });
});

describe("BrevoMailer", () => {
  it("envía por la API web de Brevo con la clave en el encabezado", async () => {
    const calls: Array<{ url: string; headers: Record<string, string>; body: string }> = [];
    const mailer = new BrevoMailer({
      apiKey: "clave-de-prueba",
      fromAddress: "avisos@ejemplo.com",
      fromName: "CrediSmart",
      fetch: async (url, init) => {
        calls.push({ url, headers: init.headers, body: init.body });
        return { ok: true, status: 201 };
      },
    });

    expect(await mailer.send(message)).toBe(true);
    expect(calls[0]!.url).toBe("https://api.brevo.com/v3/smtp/email");
    expect(calls[0]!.headers["api-key"]).toBe("clave-de-prueba");
    expect(JSON.parse(calls[0]!.body)).toMatchObject({
      sender: { name: "CrediSmart", email: "avisos@ejemplo.com" },
      to: [{ email: "persona@ejemplo.com", name: "Persona <b>" }],
      subject: "Asunto",
    });
  });

  it("el correo de un negocio sale con su nombre y la dirección de siempre", async () => {
    const bodies: string[] = [];
    const mailer = new BrevoMailer({
      apiKey: "k",
      fromAddress: "avisos@ejemplo.com",
      fromName: "CrediSmart",
      fetch: async (_url, init) => {
        bodies.push(init.body);
        return { ok: true, status: 201 };
      },
    });
    await mailer.send(composeMail({ to: "a@b.co", subject: "S", greeting: "Hola:", paragraphs: [], footer: "Pie", business: "Juan Créditos" }));
    expect(JSON.parse(bodies[0]!).sender).toEqual({ name: "Juan Créditos (vía CrediSmart)", email: "avisos@ejemplo.com" });
  });

  it("si el proveedor rechaza o no responde, devuelve falso y anota el motivo sin la dirección de la persona", async () => {
    const warnings: string[] = [];
    const rejected = new BrevoMailer({ apiKey: "k", fromAddress: "a@b.co", fromName: "C", fetch: async () => ({ ok: false, status: 401 }), warn: (text) => warnings.push(text) });
    const broken = new BrevoMailer({
      apiKey: "k",
      fromAddress: "a@b.co",
      fromName: "C",
      fetch: async () => {
        throw new TypeError("fetch failed");
      },
      warn: (text) => warnings.push(text),
    });

    expect(await rejected.send(message)).toBe(false);
    expect(await broken.send(message)).toBe(false);
    expect(warnings).toEqual(["Correo no enviado: el proveedor respondió 401", "Correo no enviado: TypeError"]);
    expect(warnings.join(" ")).not.toContain("persona@ejemplo.com");
  });

  it("sin clave o sin remitente, el correo queda apagado", () => {
    expect(mailerFromEnv({})).toBe(NO_MAILER);
    expect(mailerFromEnv({ BREVO_API_KEY: "k" })).toBe(NO_MAILER);
    expect(mailerFromEnv({ MAIL_FROM_ADDRESS: "a@b.co" })).toBe(NO_MAILER);
    const on = mailerFromEnv({ BREVO_API_KEY: "k", MAIL_FROM_ADDRESS: "a@b.co" });
    expect(on.enabled).toBe(true);
  });
});
