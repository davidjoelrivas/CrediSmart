import { useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";

/**
 * Movimiento de las páginas públicas. Reglas: corto, con motivo y fácil de apagar.
 * Todo respeta «reducir movimiento» del dispositivo, y lo importante ya está visible antes de que algo se mueva.
 */
export function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  } catch {
    return false;
  }
}

/** El titular aparece palabra por palabra (la animación está en el CSS, con retraso por palabra). */
export function SplitWords({ text, from = 0 }: { text: string; from?: number }) {
  const words = text.split(" ");
  return (
    <>
      {words.map((word, index) => (
        <span key={`${word}-${index}`}>
          <span className="w" style={{ "--i": from + index } as CSSProperties}>
            {word}
          </span>
          {index < words.length - 1 ? " " : null}
        </span>
      ))}
    </>
  );
}

/** Un número que sube hasta su valor la primera vez que se ve. El valor final ya está escrito: sin movimiento, se queda tal cual. */
export function CountUp({ value, format, className }: { value: number; format: (value: number) => string; className?: string }) {
  const [shown, setShown] = useState(value);
  const ref = useRef<HTMLSpanElement>(null);
  const done = useRef(false);

  useEffect(() => {
    const element = ref.current;
    if (!element || prefersReducedMotion() || typeof IntersectionObserver === "undefined") return;
    let frame = 0;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting) || done.current) return;
        done.current = true;
        observer.disconnect();
        const started = performance.now();
        const tick = (now: number) => {
          const k = Math.min(1, (now - started) / 900);
          setShown(value * (1 - Math.pow(1 - k, 4)));
          if (k < 1) frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
      },
      { threshold: 0.6 },
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [value]);

  return (
    <span ref={ref} className={className}>
      {format(shown)}
    </span>
  );
}

/** Las tarjetas del titular siguen suavemente al cursor (solo con ratón; en el teléfono no hace nada). */
export function useParallax(area: RefObject<HTMLElement | null>, target: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const zone = area.current;
    const item = target.current;
    if (!zone || !item || prefersReducedMotion()) return;
    if (!window.matchMedia?.("(pointer: fine)").matches) return;
    const move = (event: PointerEvent) => {
      const box = zone.getBoundingClientRect();
      item.style.setProperty("--mx", (((event.clientX - box.left) / box.width - 0.5) * 2).toFixed(3));
      item.style.setProperty("--my", (((event.clientY - box.top) / box.height - 0.5) * 2).toFixed(3));
    };
    const leave = () => {
      item.style.setProperty("--mx", "0");
      item.style.setProperty("--my", "0");
    };
    zone.addEventListener("pointermove", move);
    zone.addEventListener("pointerleave", leave);
    return () => {
      zone.removeEventListener("pointermove", move);
      zone.removeEventListener("pointerleave", leave);
    };
  }, [area, target]);
}

/** Desplazamiento suave con Lenis, solo en la portada y solo con ratón. Se carga cuando hace falta, no pesa en el resto del sistema. */
export function useSmoothScroll() {
  useEffect(() => {
    if (prefersReducedMotion() || typeof ResizeObserver === "undefined" || !window.matchMedia?.("(pointer: fine)").matches) return;
    let stop: (() => void) | null = null;
    let cancelled = false;
    void import("lenis")
      .then(({ default: Lenis }) => {
        if (cancelled) return;
        const lenis = new Lenis({ lerp: 0.1, smoothWheel: true });
        let frame = requestAnimationFrame(function raf(time) {
          lenis.raf(time);
          frame = requestAnimationFrame(raf);
        });
        stop = () => {
          cancelAnimationFrame(frame);
          lenis.destroy();
        };
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);
}

/** El encabezado se vuelve sólido cuando la página baja un poco. */
export function useScrolled(offset = 24): boolean {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > offset);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [offset]);
  return scrolled;
}
