import { useEffect, useState } from "react";

/**
 * Instalar CrediSmart como aplicación (escritorio o teléfono). Chrome y Edge avisan con «beforeinstallprompt» cuando se
 * puede instalar; se guarda ese aviso para ofrecer «Instalar la app» en el menú de la cuenta. Safari no lo tiene: ahí se
 * instala desde «Compartir → Agregar a inicio».
 */
interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let deferred: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferred = event as InstallPromptEvent;
    notify();
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    notify();
  });
}

export function useInstallPrompt(): { available: boolean; install: () => Promise<void> } {
  const [available, setAvailable] = useState(deferred !== null);
  useEffect(() => {
    const listener = () => setAvailable(deferred !== null);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
  return {
    available,
    install: async () => {
      if (!deferred) return;
      await deferred.prompt();
      await deferred.userChoice.catch(() => undefined);
      deferred = null;
      notify();
    },
  };
}
