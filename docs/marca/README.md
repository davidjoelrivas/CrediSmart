# Marca de CrediSmart

El logo es una **«C» abierta con un punto**: la C de *Credi* y el punto como la moneda (o el pago) que entra. Sobre un cuadrado de esquinas redondeadas verde azulado, el mismo que se ve en la barra lateral, en el inicio de sesión, en el ícono de la aplicación y en el favicon.

| Archivo | Para qué |
|---|---|
| [`logo-marca.svg`](logo-marca.svg) | Solo el símbolo. Íconos, favicon, perfil de redes. |
| [`logo-horizontal.svg`](logo-horizontal.svg) | Símbolo y nombre, sobre fondo claro. Documentos, correos, diapositivas claras. |
| [`logo-horizontal-sobre-oscuro.svg`](logo-horizontal-sobre-oscuro.svg) | Versión para fondos oscuros (verde menta con el nombre en blanco). |
| [`logo-monocromo.svg`](logo-monocromo.svg) | Una sola tinta: sellos, fax, impresión en blanco y negro. |

> El nombre del logo horizontal usa la letra del sistema (Segoe UI o Arial). Para imprenta, conviértelo a curvas en el programa de diseño.

## Colores

Salen de la [paleta del sistema](../paleta-de-colores.md): cuadrado `#0f3d3e`, trazo y punto `#7ee0c3`. Sobre fondo oscuro se invierte: cuadrado menta `#1fb58f` y trazo `#04261d`.

## Reglas de uso

- **Espacio libre:** deja alrededor del símbolo al menos la mitad de su ancho sin texto ni bordes.
- **Tamaño mínimo:** 16 px de alto en pantalla (el favicon); 8 mm en impresión.
- **No** estirarlo, girarlo, ponerle sombra ni cambiarle los colores fuera de las versiones de arriba.
- **No** ponerlo sobre una foto o un color que le quite contraste: usa la versión monocromo o la de fondo oscuro.
- Cuando un prestamista pone **su propio logo y color** (Configuración → Marca de tu negocio), el suyo se ve en la página de sus clientes, en su inicio de sesión y en lo que imprime; dentro de la aplicación y en el resto del sistema sigue la marca de CrediSmart.

## Dónde vive en el código

- Símbolo del sistema: `apps/web/public/favicon.svg` (mismo dibujo que `logo-marca.svg`) y los íconos `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`.
- Imagen que se ve al compartir el enlace (WhatsApp, redes): `apps/web/public/og-image.png`.
