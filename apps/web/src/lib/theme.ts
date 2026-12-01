/**
 * Modo claro u oscuro. Si la persona nunca eligió, se sigue el del dispositivo; si elige, se recuerda en este navegador.
 * Todo está protegido con try/catch: en una ventana privada o con el almacenamiento bloqueado simplemente no se recuerda.
 */
export type Theme = "light" | "dark";

const KEY = "credismart.theme";

export function storedTheme(): Theme | null {
  try {
    const value = window.localStorage.getItem(KEY);
    return value === "light" || value === "dark" ? value : null;
  } catch {
    return null;
  }
}

export function systemTheme(): Theme {
  try {
    return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  } catch {
    return "light";
  }
}

/** El tema que se está viendo ahora. */
export function currentTheme(): Theme {
  return storedTheme() ?? systemTheme();
}

/** Aplica el tema elegido. Sin elección guardada no se fuerza nada y manda el dispositivo. */
export function applyTheme(theme: Theme | null): void {
  const root = document.documentElement;
  if (theme) {
    root.setAttribute("data-theme", theme);
  } else {
    root.removeAttribute("data-theme");
  }
}

export function chooseTheme(theme: Theme): void {
  try {
    window.localStorage.setItem(KEY, theme);
  } catch {
    // Sin almacenamiento: el tema vale solo para esta visita.
  }
  applyTheme(theme);
}

/** Se llama al arrancar, antes de pintar, para que no parpadee. */
export function initTheme(): void {
  applyTheme(storedTheme());
}
