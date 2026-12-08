import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { greeting, markWelcome, WelcomeSplash } from "./components/welcome";

beforeEach(() => {
  vi.useFakeTimers();
  window.sessionStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("bienvenida al entrar", () => {
  it("saluda por el primer nombre y desaparece del todo (no se queda encima tapando los clics)", () => {
    markWelcome("Mauricio Mejía Cárcamo");
    render(<WelcomeSplash />);

    expect(screen.getByRole("status")).toHaveTextContent("Bienvenido, Mauricio");
    act(() => vi.advanceTimersByTime(1950));
    expect(screen.getByRole("status")).toHaveClass("out");
    act(() => vi.advanceTimersByTime(500));
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("aparece una sola vez: al recargar la página ya no está", () => {
    markWelcome("Ana López");
    const first = render(<WelcomeSplash />);
    first.unmount();

    render(<WelcomeSplash />);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("sin haber iniciado sesión (nada anotado) no sale", () => {
    render(<WelcomeSplash />);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("si la persona pidió menos movimiento, no se muestra", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
    markWelcome("Ana López");
    render(<WelcomeSplash />);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("el saludo cambia con la hora", () => {
    expect(greeting(new Date(2026, 11, 7, 8))).toBe("Buenos días");
    expect(greeting(new Date(2026, 11, 7, 15))).toBe("Buenas tardes");
    expect(greeting(new Date(2026, 11, 7, 21))).toBe("Buenas noches");
  });
});
