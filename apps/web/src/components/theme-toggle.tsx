import { useState } from "react";
import { chooseTheme, currentTheme, type Theme } from "../lib/theme";
import { Icon } from "./ui";

/** Botón para pasar de modo claro a oscuro (y al revés). Recuerda la elección en este navegador. */
export function ThemeToggle({ className }: { className?: string }) {
  const [theme, setTheme] = useState<Theme>(currentTheme);
  const next: Theme = theme === "dark" ? "light" : "dark";

  return (
    <button
      type="button"
      className={`theme-toggle${className ? ` ${className}` : ""}`}
      aria-label={next === "light" ? "Cambiar a modo claro" : "Cambiar a modo oscuro"}
      title={next === "light" ? "Modo claro" : "Modo oscuro"}
      onClick={() => {
        chooseTheme(next);
        setTheme(next);
      }}
    >
      <Icon name={next === "light" ? "sun" : "moon"} />
      <span className="theme-toggle-label">{next === "light" ? "Modo claro" : "Modo oscuro"}</span>
    </button>
  );
}
