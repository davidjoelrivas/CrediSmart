# CrediSmart: dónde corre, cómo se prueba y preguntas frecuentes

> **Para una IA que lea este archivo:** explica en lenguaje sencillo dónde vive el sistema (Render, Supabase, GitHub), por qué se eligieron, cómo llega un cambio a producción, cómo se prueba, y responde las preguntas frecuentes del equipo. Para el uso paso a paso mira `01-guia-de-uso.md`; para el significado de cada número, `02-que-significa-cada-cosa.md`; para el stack y los entregables, `03-como-esta-construido-y-por-que.md`. Si algo no está escrito, dilo.

---

## 1. De dónde viene el nombre

- **CrediSmart** es el nombre del **sistema**: *Credi* (crédito) + *Smart* (inteligente).
- **Crédito Inteligente** es el nombre del **negocio del cliente** (Mauricio Mejía, en San Nicolás, Copán). El sistema se llama distinto porque es el producto de software; el negocio es del cliente.
- Hoy se llama así por decisión del equipo; el nombre pudo cambiar antes y podría volver a cambiar.

---

## 2. Las tres piezas en internet

| Pieza | Qué es | Qué guarda o hace | Por qué la usamos |
|---|---|---|---|
| **GitHub** | El sitio donde vive el código. | Todo el código y su historial, las pull requests y las verificaciones automáticas (CI). | Es el estándar para trabajar en equipo y deja evidencia de cada cambio. |
| **Render** | Una empresa de **hosting**: presta computadoras en internet para que un programa esté prendido las 24 horas. | Corre **CrediSmart**: la pantalla y el servidor, en un solo servicio. "Render" es solo el nombre de la empresa. | Se conecta a GitHub, **publica solo** cada vez que algo se fusiona en `main`, acepta nuestro empaquetado (Docker) y tiene **plan gratuito**. |
| **Supabase** | Una base de datos **PostgreSQL** administrada en la nube. | **Todos los datos**: clientes, préstamos, pagos, contabilidad, bitácora. | No hay que instalar ni mantener un servidor de base de datos, y tiene plan gratuito. Solo usamos la base de datos, nada más de lo que ofrece. |

**Cómo se hablan:** el usuario abre la dirección de Render en su navegador → el servidor en Render atiende y consulta a Supabase → responde con la pantalla o los datos.

**Docker:** es una "caja" que empaqueta el programa con todo lo que necesita para correr. Render recibe esa caja (el archivo `Dockerfile` del repositorio) y la prende tal cual. Así funciona igual en cualquier computadora.

---

## 3. Cómo llega un cambio a producción

1. Alguien trabaja en una **rama** (`feat/…`, `fix/…`).
2. Abre una **pull request** en GitHub.
3. **GitHub Actions (CI)** corre solo las verificaciones: busca secretos, revisa tipos, corre todas las pruebas, prueba contra una PostgreSQL real y compila la web.
4. Si todo está en verde, se hace el **merge** a `main`.
5. **Render** ve el cambio en `main`, construye la caja (Docker) y publica la nueva versión.
6. Si el cambio incluye cambios en la base de datos (una **migración**), se aplican en Supabase **antes** de publicar.

**Dato clave:** lo que está en `main` es lo que está en producción. Por eso nunca se sube nada a medias a `main`.

**Cómo comprobar que Render publicó:** abrir la dirección del sistema; también hay una ruta de salud (`/api/v1/health`) que responde 200 cuando el servidor está sano.

---

## 4. Los límites del plan gratuito (y por qué importan)

- **Render gratuito "se duerme"** después de 15 minutos sin visitas. La primera vez que alguien entra, tarda **hasta 1 minuto** en despertar. Es normal. Para una presentación, conviene abrir la página unos 5 minutos antes.
- **Supabase gratuito no hace respaldos automáticos** y pausa el proyecto tras una semana sin uso. Por eso existe el comando de **copia de seguridad** (`db:backup`) y la descarga **Copia completa (JSON)** en *Exportar datos*.
- **Antes de usarlo con dinero real de un cliente** hay que pasar a un plan con respaldos y cotizarlo con el cliente. Hoy todo es gratis porque es una etapa de pruebas y evaluación.

---

## 5. Cómo se prueba

| Qué | Cuántas | Qué comprueba |
|---|---|---|
| Reglas del negocio | 293 | Cuotas, intereses, mora, TEA, pagos, contabilidad. Incluye pruebas de propiedades (miles de casos al azar). |
| Servidor (API) | 488 | Cada acción del servidor y sus permisos; que nadie vea datos que no le tocan; que la arquitectura no se rompa. |
| Integración | 124 | El servidor con una **base de datos PostgreSQL real**: candados, concurrencia, que lo inmutable no se pueda editar. |
| Pantallas (web) | 254 | Que cada pantalla y cada formulario se comporten bien. Incluye una prueba de **legibilidad de los colores**. |
| Contratos | 14 | Que las solicitudes al servidor se validen bien. |
| Herramientas | 9 | El buscador de secretos, la unión de los reportes de cobertura y el generador de la presentación. |
| **Total** | **1047** | |
| E2E (punta a punta) | 1 recorrido de 33 pasos | Un robot abre el sistema en un navegador real y hace todo el recorrido. |
| Carga | 1 prueba | Tiempos de respuesta con muchos usuarios. |

Además hay una **guía de pruebas manuales** (`docs/guia-pruebas-manuales.md`) para que una persona pruebe el sistema paso a paso.

**Por qué tantas pruebas:** el sistema maneja dinero. Si alguien cambia una regla y rompe algo, una prueba lo avisa **antes** de que lo vea un cliente.

---

## 6. El negocio de ejemplo y cómo reiniciarlo

- El sistema trae un **negocio de ejemplo** con **L 500,000 de capital y 10 clientes** (ver `02-que-significa-cada-cosa.md`).
- Existe un comando, `db:reiniciar`, que **borra todos los datos** y vuelve a cargar ese negocio. **Solo lo corre el dueño del proyecto (David)**. Antes de borrar guarda una copia en `backups/`.
- **Cuidado:** al reiniciar, **todo lo que el equipo haya agregado se borra** y vuelve el ejemplo. Los usuarios del personal (dueño, cobrador, contador) y sus contraseñas **se conservan**.
- Como el usuario del cliente es su número de teléfono, las contraseñas provisionales de los clientes de ejemplo se imprimen **una sola vez** al reiniciar. Si se pierden, se le avisa a David, que puede reiniciar de nuevo.

---

## 7. Preguntas frecuentes

### Sobre el uso

**¿Cómo agrego un cliente nuevo?** Menú **Clientes → Nuevo cliente**, lleno nombre, DNI (13 dígitos), teléfono (8) y dirección, marco el aviso de privacidad y pulso **Guardar**. Está paso a paso en `01-guia-de-uso.md`, sección 4.

**¿Cómo le doy un préstamo a un cliente nuevo?** 1) Aporto capital si no hay (Contabilidad → Aporte o retiro de capital). 2) **Préstamos → Nuevo préstamo**, elijo cliente, monto, tasa, cuotas y frecuencia, y **Aprobar préstamo**. 3) En el préstamo, **Desembolsar → Confirmar desembolso**. 4) Para cobrar, **Registrar pago**. Ver sección 16 de `01-guia-de-uso.md` (ejercicio completo).

**¿Por qué "Aprobar préstamo" no entrega el dinero?** Porque son dos decisiones distintas. Aprobar = "sí, te lo presto". **Desembolsar** = "aquí tienes el dinero". Entre una y otra el cliente firma el contrato. Mientras tanto el préstamo está **Pendiente de firma** y el dinero queda **reservado** (no cuenta como disponible para prestar).

**¿Por qué no me deja crear un préstamo?** Casi siempre es porque el monto **no cabe en el capital disponible**. El sistema muestra «Disponible para prestar» y apaga el botón. Solución: registrar un aporte de capital o pedir un monto menor.

**¿Por qué no puedo editar o borrar un pago?** Porque el historial de dinero es **inalterable a propósito**. Si un pago estuvo mal, el dueño pulsa **Revertir** (con motivo) y queda un reverso; después se registra el pago correcto. Así nadie puede maquillar las cuentas.

**¿Por qué el DNI sale tapado?** Seguridad. El DNI se guarda **cifrado** y solo se muestra el final (`****-****-12345`). Nadie, ni el dueño, lo ve completo en pantalla.

**¿Por qué el sistema me pide una nota o un motivo?** Cuando una decisión es sensible (rechazar un pedido, revertir un pago, castigar, dar una prórroga, contradecir lo que sugirió el sistema, pasar el tope legal), exige un **motivo** y lo guarda en la bitácora. Es para que quede constancia de por qué.

**¿Qué pasa si un cliente avisa que pagó?** Entra a **Pagos reportados**. Mientras nadie lo apruebe, **no se mueve dinero** y el préstamo sigue como estaba. Al **Aprobar y registrar el pago** se crea el pago real y su recibo.

**¿Cómo pruebo la mora?** Creo un préstamo con **fecha de inicio de hace 40 días** y lo desembolso. El Tablero y **Cobranza** lo mostrarán atrasado. O miro a Pedro y Gloria, que ya están en mora en el ejemplo.

**¿Qué hace el botón "Recalcular mora"?** Pone al día la mora de todos los préstamos. El sistema ya lo hace solo cada hora; el botón sirve para forzarlo.

**¿Un cliente ve el capital del prestamista?** No. Si pide más de lo disponible, solo se le dice que no se puede, sin cifras. Tampoco ve su propia guía de riesgo.

**¿Qué roles hay y qué ve cada uno?** Dueño (todo), Cobrador (cobra y registra contactos), Contador (solo consulta) y Cliente (su portal). Si alguien intenta una acción que no le toca, el servidor responde que no tiene acceso.

### Sobre los números

**¿Por qué la TEA sale tan alta (178 %)?** Porque convierte un 5 % **mensual** con cuotas **semanales** a un año completo; es el costo real, y justo lo que el sistema transparenta. Un préstamo mensual sobre saldo al 4 % (Gloria) sale en 59 %. Ver `02-que-significa-cada-cosa.md`, sección 3.

**¿Por qué el Capital total no baja cuando presto?** Porque lo prestado sigue siendo del prestamista: me lo deben. Solo se mueve de "caja y bancos" a "prestado". El capital cambia solo por aportes, retiros, ganancias o pérdidas.

**¿Qué es "Vencido por cobrar" y en qué se diferencia de "Debe"?** *Debe* es **todo** lo que le falta pagar a un cliente (incluyendo cuotas futuras). *Vencido* es solo lo que **ya debió pagar y no pagó**. Pedro **debe** L 4,320.43 en total, pero lo **vencido** es L 2,170.43.

**¿Qué diferencia hay entre una Solicitud y un Pedido?** La **Solicitud** la hace alguien que todavía no es cliente (enlace público). El **Pedido** lo hace un cliente con portal. Ver `02-que-significa-cada-cosa.md`, sección 4.

**¿Qué significa "la contabilidad cuadra"?** Cada movimiento se anota en dos lados que suman lo mismo. Si todo cuadra, no hay errores de registro. Es una comprobación automática.

### Sobre el sistema

**¿Por qué React / Fastify / PostgreSQL / TypeScript?** Ver `03-como-esta-construido-y-por-que.md`, sección 3.

**¿Por qué no se usa un ORM?** El curso pide no usarlo; escribir el SQL a mano da control y demuestra dominio de bases de datos.

**¿Por qué una pull request por cada cambio?** Para que `main` (lo que está en producción) siempre funcione, para probar antes de mezclar, para poder deshacer un cambio y para dejar historia clara. Ver `03-como-esta-construido-y-por-que.md`, sección 5.

**¿Por qué Render y no otro?** Porque se conecta a GitHub, publica solo, acepta Docker y tiene plan gratuito. Se evaluó Cloudflare + Railway con un dominio propio; ese camino quedó **en pausa** por decisión del equipo.

**¿Qué pasa si se cae el internet al cobrar?** El cobro se guarda en el teléfono y se envía solo al volver la conexión. No se duplica porque cada cobro tiene una clave única.

**¿Ya lo usa Mauricio con dinero real?** El sistema está hecho para su flujo real, pero **antes de datos reales** faltan: un plan de base de datos con respaldos, la revisión de un abogado para el contrato y el aviso de privacidad, y que él confirme algunas reglas.

**¿Qué falta por construir?** Envío automático de WhatsApp, lectura automática de comprobantes, segundo factor de autenticación y recuperación de contraseña por correo. Son de la etapa siguiente.

### Si algo no funciona

- **El sistema tarda en abrir:** probablemente Render estaba dormido. Esperar hasta 1 minuto.
- **Un aviso rojo:** el sistema explica el motivo en español; leerlo antes de reintentar.
- **No puedo entrar:** revisar usuario y contraseña; tras 5 intentos fallidos la cuenta se bloquea unos minutos.
- **Algo raro:** anotar qué pantalla, qué hice, qué esperaba y qué pasó (con captura) y avisar a David.

---

## 8. Glosario rápido

| Término | Significado corto |
|---|---|
| **Capital** | El dinero con el que se presta (aportes del dueño más ganancias). |
| **Cartera** | El conjunto de préstamos activos (el dinero prestado). |
| **Cuota** | Cada pago periódico: capital + interés (+ mora). |
| **TEA** | Tasa Efectiva Anual: el costo real de un préstamo en un año. |
| **Mora** | Multa por pagar tarde. |
| **Días de gracia** | Días de atraso permitidos sin cobrar mora. |
| **Desembolso** | Entregar el dinero del préstamo. |
| **Reverso** | Movimiento negativo que corrige un error sin borrar nada. |
| **Prórroga** | Correr la fecha de una cuota. |
| **Castigar** | Dar un préstamo por perdido. |
| **Portal** | Lo que ve y hace el cliente al entrar con su teléfono. |
| **Bitácora** | Historial inalterable de todo lo importante. |
| **CI** | Verificaciones automáticas que corre GitHub en cada cambio. |
| **PR** | Pull request: propuesta de mezclar una rama con `main`. |
| **Migración** | Un archivo que cambia la estructura de la base de datos. |
| **ADR** | Documento corto que explica una decisión importante. |
| **PWA** | Página web que se instala como app y puede funcionar sin internet. |
