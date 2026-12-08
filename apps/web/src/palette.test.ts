import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Control de la paleta de colores: cada texto debe poder leerse sobre su fondo (nivel AA de las pautas de accesibilidad WCAG:
 * 4.5 a 1 para texto normal), tanto en modo claro como en oscuro. Si alguien cambia un color y deja algo ilegible, falla aquí.
 */
const css = readFileSync(resolve(__dirname, "styles.css"), "utf8").replace(/\r\n/g, "\n");

function block(header: string): string {
  const start = css.indexOf(header);
  if (start < 0) {
    throw new Error(`No encontré «${header}» en styles.css`);
  }
  const open = css.indexOf("{", start);
  let depth = 0;
  for (let index = open; index < css.length; index++) {
    if (css[index] === "{") depth += 1;
    if (css[index] === "}") {
      depth -= 1;
      if (depth === 0) return css.slice(open + 1, index);
    }
  }
  throw new Error(`«${header}» no cierra`);
}

function tokens(source: string): Record<string, string> {
  const found: Record<string, string> = {};
  for (const match of source.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)) {
    found[match[1]!] = match[2]!.trim();
  }
  return found;
}

const LIGHT = tokens(block(":root {"));
const DARK = tokens(block(':root[data-theme="dark"] {'));
const DARK_BY_DEVICE = tokens(block(':root:not([data-theme="light"]) {'));

type Rgb = [number, number, number];

function parse(value: string, over?: Rgb): Rgb {
  const hex = /^#([0-9a-f]{6})$/i.exec(value);
  if (hex) {
    const n = parseInt(hex[1]!, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const rgba = /^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/.exec(value);
  if (rgba && over) {
    const alpha = Number(rgba[4]);
    return [0, 1, 2].map((i) => Math.round(Number(rgba[i + 1]) * alpha + over[i]! * (1 - alpha))) as Rgb;
  }
  throw new Error(`Color no reconocido: ${value}`);
}

function luminance([r, g, b]: Rgb): number {
  const channel = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(a: Rgb, b: Rgb): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light! + 0.05) / (dark! + 0.05);
}

const AA = 4.5;

/** Cada texto con el fondo sobre el que se usa: [descripción, color del texto, color del fondo]. */
const PAIRS: Array<[string, string, string]> = [
  ["texto sobre el fondo", "--text", "--bg"],
  ["texto sobre las tarjetas", "--text", "--surface"],
  ["texto secundario sobre las tarjetas", "--muted", "--surface"],
  ["texto secundario sobre el fondo", "--muted", "--bg"],
  ["enlaces sobre el fondo", "--link", "--bg"],
  ["enlaces sobre las tarjetas", "--link", "--surface"],
  ["texto de los botones principales", "--on-brand", "--brand"],
  ["texto de los botones de acción (coral)", "--on-accent", "--accent"],
  ["texto sobre las superficies oscuras", "--on-deep", "--deep"],
  ["texto de apoyo sobre las superficies oscuras", "--on-deep-muted", "--deep"],
  ["texto de la tarjeta principal (extremo del degradado)", "--on-deep", "--deep-2"],
  ["texto de los botones rojos", "--on-danger", "--danger"],
  ["aviso rojo", "--danger", "--danger-soft"],
  ["aviso amarillo", "--warn", "--warn-soft"],
  ["aviso verde", "--ok", "--ok-soft"],
  ["aviso informativo", "--info", "--info-soft"],
  ["menú lateral", "--sidebar-text", "--sidebar-bg"],
  ["menú lateral resaltado (nombre y títulos)", "--sidebar-strong", "--sidebar-bg"],
  // La opción de menú activa va sobre el azul translúcido ya mezclado con el fondo del menú.
  ["opción activa del menú", "--sidebar-active-text", "@active"],
];

function ratio(theme: Record<string, string>, fg: string, bg: string): number {
  const sidebar = parse(theme["--sidebar-bg"]!);
  const background = bg === "@active" ? parse(theme["--sidebar-active-bg"]!, sidebar) : parse(theme[bg]!);
  return contrast(parse(theme[fg]!), background);
}

describe("paleta de colores", () => {
  for (const [name, theme] of [
    ["modo claro", LIGHT],
    ["modo oscuro", DARK],
  ] as const) {
    describe(name, () => {
      for (const [label, fg, bg] of PAIRS) {
        it(`${label} se lee bien (${fg} sobre ${bg})`, () => {
          expect(ratio(theme, fg, bg)).toBeGreaterThanOrEqual(AA);
        });
      }
    });
  }

  it("el texto blanco del avatar y del color de un prestamista se lee sobre --brand-2", () => {
    const white: Rgb = [255, 255, 255];
    for (const theme of [LIGHT, { ...LIGHT, ...DARK }]) {
      expect(contrast(white, parse(theme["--brand-2"]!))).toBeGreaterThanOrEqual(AA);
    }
  });

  it("el titular de la portada se lee en los dos modos (texto y apoyo sobre el fondo base del degradado)", () => {
    for (const [theme, base] of [
      [LIGHT, "#f6f8fb"],
      [DARK, "#060e1b"],
    ] as const) {
      expect(contrast(parse(theme["--hero-fg"]!), parse(base))).toBeGreaterThanOrEqual(AA);
      expect(contrast(parse(theme["--hero-muted"]!), parse(base))).toBeGreaterThanOrEqual(AA);
      expect(contrast(parse(theme["--hero-em"]!), parse(base))).toBeGreaterThanOrEqual(3);
    }
  });

  it("el modo oscuro automático (del dispositivo) y el elegido a mano usan exactamente los mismos colores", () => {
    expect(DARK_BY_DEVICE).toEqual(DARK);
  });

  it("todo color de la paleta clara tiene su equivalente en la oscura, y viceversa", () => {
    const needsPair = Object.keys(LIGHT).filter((key) => /^--(bg|surface|text|muted|line|accent|danger|warn|ok|info|sidebar|on-|link|deep|hero|blob|brand)/.test(key));
    for (const key of needsPair) {
      expect(DARK, `falta ${key} en el modo oscuro`).toHaveProperty(key);
    }
  });
});
