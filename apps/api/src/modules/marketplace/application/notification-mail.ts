import { composeMail, type Mailer } from "../../../shared/application/mail";
import type { MailRecipient } from "../../identity/application/ports";
import { writesAsBusiness } from "../../identity/domain/user";
import type { NewNotification } from "./ports";

interface NotificationSink {
  addNotifications(notifications: NewNotification[], at: Date): Promise<void>;
}

/** Envía una copia por correo de cada aviso a quien tiene su correo comprobado y los avisos por correo encendidos. */
export async function mailNotificationCopies(
  notifications: NewNotification[],
  deps: { mailer: Mailer; recipients: (userIds: string[]) => Promise<MailRecipient[]>; publicBaseUrl: string },
): Promise<void> {
  if (!deps.mailer.enabled || notifications.length === 0) {
    return;
  }
  try {
    const recipients = new Map((await deps.recipients([...new Set(notifications.map((item) => item.userId))])).map((recipient) => [recipient.userId, recipient]));
    const sends = notifications.flatMap((item) => {
      const recipient = recipients.get(item.userId);
      if (!recipient) return [];
      const business = writesAsBusiness(recipient.role) ? recipient.businessName : null;
      const message = composeMail({
        to: recipient.email,
        toName: recipient.fullName,
        subject: item.title,
        greeting: `Hola, ${recipient.fullName.trim().split(/\s+/)[0] ?? recipient.fullName}:`,
        paragraphs: [item.title, ...(item.body ? [item.body] : [])],
        action: item.link ? { label: `Abrir ${business ?? "CrediSmart"}`, url: `${deps.publicBaseUrl}${item.link}` } : undefined,
        footer: "Recibes este correo porque tienes encendidos los avisos por correo. Puedes apagarlos en «Mi correo», en el menú de tu cuenta.",
        business,
      });
      return [deps.mailer.send(message)];
    });
    await Promise.allSettled(sends);
  } catch {
    // Un fallo al buscar a quién escribir no deshace el aviso: la campana ya lo tiene.
  }
}

/**
 * Envuelve el lugar donde se guardan los avisos para que, además de la campana, salga una copia por correo. Todo lo demás del
 * repositorio queda igual. Sin proveedor de correo devuelve el repositorio tal cual.
 */
export function withEmailCopies<T extends NotificationSink>(
  repository: T,
  deps: { mailer: Mailer; recipients: (userIds: string[]) => Promise<MailRecipient[]>; publicBaseUrl: string },
): T {
  if (!deps.mailer.enabled) {
    return repository;
  }
  return new Proxy(repository, {
    get(target, property) {
      if (property === "addNotifications") {
        return async (notifications: NewNotification[], at: Date) => {
          await target.addNotifications(notifications, at);
          await mailNotificationCopies(notifications, deps);
        };
      }
      const value: unknown = Reflect.get(target, property, target);
      return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  });
}
