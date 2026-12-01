# Paleta de colores de CrediSmart

Todos los colores del sistema salen de **variables** (tokens) definidas al inicio de `apps/web/src/styles.css`. Ninguna pantalla pinta un color suelto: si se cambia un token, cambia en todo el sistema, en modo claro y en modo oscuro.

## Ideas de diseño

- **Verde azulado** como identidad (confianza y dinero sin ser frío) y un **verde menta** como acento para lo importante.
- **Menú lateral oscuro en ambos modos**, para que el contenido destaque. En modo oscuro es un tono más profundo que el fondo, con un filo sutil, para que se distinga sin pelear con las tarjetas.
- **Cada texto lleva su color «sobre»:** los botones verdes llevan texto verde muy oscuro y los rojos, texto oscuro en modo oscuro. Así nunca queda texto claro sobre un fondo claro.
- **El estado se dice con palabra, ícono y color**, no solo con color.
- El **modo oscuro** se elige con un botón; si la persona nunca lo toca, sigue al dispositivo.

## Colores principales

| Token | Modo claro | Modo oscuro |
|---|---|---|
| `--bg` | `#f4f7f7` | `#0c1515` |
| `--surface` | `#ffffff` | `#132020` |
| `--text` | `#14201f` | `#e8f1f0` |
| `--muted` | `#5c6d6c` | `#93a9a7` |
| `--line` | `#dde5e5` | `#243737` |
| `--accent` | `#1fb58f` | `#3fd4ab` |
| `--danger` | `#b3261e` | `#ff8a80` |
| `--warn` | `#8a5a00` | `#f1c35b` |
| `--ok` | `#0b6b4f` | `#67e0b5` |
| `--info` | `#1d5fa8` | `#8cbcf2` |
| `--sidebar-bg` | `#0f3d3e` | `#091616` |
| `--sidebar-text` | `#cfe7e1` | `#a9c4c0` |
| `--sidebar-active-text` | `#ffffff` | `#86edd0` |
| `--on-accent` | `#04261d` | `#04261d` |
| `--link` | `#14595a` | `#3fd4ab` |

(Los demás tokens, como los fondos suaves de los avisos, están en el mismo archivo.)

## Legibilidad (contraste)

Mínimo exigido por las pautas WCAG de accesibilidad, nivel AA: **4.5 a 1** para texto normal. Los valores de abajo se calculan del propio CSS.

| Combinación | Modo claro | Modo oscuro |
|---|---|---|
| Texto principal sobre el fondo | 15.5:1 | 16.1:1 |
| Texto principal sobre las tarjetas | 16.7:1 | 14.6:1 |
| Texto secundario sobre las tarjetas | 5.4:1 | 6.8:1 |
| Enlaces sobre las tarjetas | 8.1:1 | 8.9:1 |
| Texto de los botones verdes | 6.2:1 | 8.6:1 |
| Texto de los botones rojos | 6.5:1 | 7.4:1 |
| Aviso rojo | 5.7:1 | 7.0:1 |
| Aviso amarillo | 5.4:1 | 8.0:1 |
| Aviso verde | 5.7:1 | 8.3:1 |
| Aviso informativo | 5.6:1 | 7.5:1 |
| Menú lateral | 9.2:1 | 10.0:1 |
| Menú lateral: títulos y nombre | 11.9:1 | 16.9:1 |
| Menú lateral: opción activa | 7.9:1 | 9.7:1 |

## Cómo se mantiene bien

La prueba automática `apps/web/src/palette.test.ts` lee `styles.css`, calcula cada una de estas combinaciones en modo claro y oscuro y **falla** si alguna baja de 4.5. También comprueba que el modo oscuro automático (del dispositivo) y el elegido a mano tengan exactamente los mismos colores, y que cada color claro tenga su pareja oscura. Si alguien cambia un color y deja algo ilegible, el CI lo detiene.

## Regla para el código

- Usar siempre las variables (`var(--text)`, `var(--accent)`…), nunca un color escrito a mano.
- Un enlace toma `--link`; un botón de color fuerte toma el texto `--on-accent` o `--on-danger`.
- Las reglas de color de un tema no deben tener más prioridad que las de los componentes: así fue como el modo oscuro dejó ilegible un botón, y por eso hoy los enlaces usan una variable en vez de una regla propia.
