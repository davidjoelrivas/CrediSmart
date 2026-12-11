import { describe, expect, it } from "vitest";
import { RecordingMailer } from "../../../testing/recording-mailer";
import type { MailRecipient } from "../../identity/application/ports";
import { mailNotificationCopies } from "./notification-mail";

const recipients: MailRecipient[] = [
  { userId: "cliente", email: "rosa@ejemplo.com", fullName: "Rosa Martínez", role: "CLIENT", businessName: "Juan Créditos" },
  { userId: "duena", email: "duena@ejemplo.com", fullName: "Ana López", role: "OWNER", businessName: "Juan Créditos" },
];

describe("copias por correo de los avisos", () => {
  it("al cliente le escribe su negocio; a la dueña, CrediSmart", async () => {
    const mailer = new RecordingMailer();
    await mailNotificationCopies(
      [
        { userId: "cliente", kind: "PAYMENT_REPORT_APPROVED", title: "Tu pago fue aprobado", link: "/portal" },
        { userId: "duena", kind: "INVOICE_ISSUED", title: "Tu factura de diciembre", link: "/configuracion" },
      ],
      { mailer, recipients: async () => recipients, publicBaseUrl: "https://ejemplo.test" },
    );

    expect(mailer.last("rosa@ejemplo.com")).toMatchObject({ senderName: "Juan Créditos" });
    expect(mailer.last("rosa@ejemplo.com")!.text).toContain("Abrir Juan Créditos: https://ejemplo.test/portal");
    expect(mailer.last("duena@ejemplo.com")).toMatchObject({ senderName: null });
    expect(mailer.last("duena@ejemplo.com")!.text).toContain("Abrir CrediSmart: https://ejemplo.test/configuracion");
  });
});
