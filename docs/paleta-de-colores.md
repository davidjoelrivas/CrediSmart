# Paleta de colores de CrediSmart

Todos los colores del sistema salen de **variables** (tokens) definidas al inicio de `apps/web/src/styles.css`. Ninguna pantalla pinta un color suelto: si se cambia un token, cambia en todo el sistema, en modo claro y en modo oscuro. La paleta se llama **«Marino y coral»**.

## Ideas de diseño

- **Azul marino** como identidad (confianza y seriedad financiera) y un **coral** como acento, solo para lo que se debe tocar: «Solicitar acceso», «Nuevo préstamo», «Guardar cambios».
- **Superficies oscuras** (menú lateral, la tarjeta de «Capital total», la franja de «Si pides un crédito» y el cierre de la portada) en un marino profundo, también en modo claro.
- **Cada texto lleva su color «sobre»** (`--on-brand`, `--on-accent`, `--on-deep`): nunca queda texto claro sobre un fondo claro. La prueba `palette.test.ts` lo comprueba con números (4.5 a 1 o más, nivel AA de WCAG), en claro y en oscuro.
- **El estado se dice con palabra, punto y color**, no solo con color (las etiquetas llevan un punto y su texto).
- El color de un prestamista (su marca) reemplaza al marino solo dentro de su pantalla; sobre él siempre va texto blanco.
- Tipografías: **Bricolage Grotesque** (titulares) y **Figtree** (todo lo demás), alojadas en el propio sistema (`apps/web/src/fonts/`, licencia SIL OFL) para que se vean igual sin internet.
- El **modo oscuro** se elige con un botón; si la persona nunca lo toca, sigue al dispositivo.

## Colores principales

| Token | Modo claro | Modo oscuro |
|---|---|---|
| `--bg` | `#f6f8fb` | `#08111e` |
| `--surface` | `#ffffff` | `#0e1b2e` |
| `--text` | `#10223a` | `#e8eef7` |
| `--muted` | `#4f5e76` | `#9db0cc` |
| `--line` | `#dae1ea` | `#223755` |
| `--brand` (botones, marca) | `#12355b` | `#8cb8f5` |
| `--accent` (coral) | `#ff6b57` | `#ff7c6a` |
| `--on-brand` | `#ffffff` | `#08203f` |
| `--on-accent` | `#3a0a03` | `#3a0a03` |
| `--danger` | `#b3261e` | `#ff8a80` |
| `--warn` | `#7d5200` | `#f1c35b` |
| `--ok` | `#0b6b4f` | `#67e0b5` |
| `--info` | `#1d5fa8` | `#8cbcf2` |
| `--deep` (superficies oscuras) | `#0b1f3a` | `#060e1b` |
| `--sidebar-bg` | `#0b1f3a` | `#060e1b` |
| `--link` | `#1a56a0` | `#8cb8f5` |

## Dónde más aparece la paleta

- **Recibos, contratos y constancias en PDF:** el color de cada prestamista, o el azul marino de CrediSmart (`DEFAULT_PDF_COLOR` en `apps/api/src/shared/infrastructure/pdf-brand.ts`); el recuadro del monto del recibo es azul claro.
- **Correos:** botón y nombre en marino y un punto coral (`apps/api/src/shared/application/mail.ts`).
- **App instalable (PWA):** `theme_color` y `background_color` del manifiesto, el ícono (`icon-192.png`, `icon-512.png`, `icon-maskable-512.png`), `favicon.svg` y la imagen que se ve al compartir el enlace (`og-image.png`).
- **Presentación de la feria:** `scripts/build-presentation.mjs`.

## Cómo cambiar un color

1. Edita el token en `apps/web/src/styles.css`: en el bloque `:root` (claro), en el de `prefers-color-scheme: dark` y en el de `:root[data-theme="dark"]` (los dos últimos llevan los mismos valores).
2. Corre `pnpm --filter @app/web exec vitest run src/palette.test.ts`: si algo queda ilegible, falla.
