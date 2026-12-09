# CrediSmart

Sistema de gestión de préstamos para prestamistas independientes. Acompaña el ciclo completo del crédito: desde que una persona pide un préstamo (precalificación) hasta que termina de pagarlo (contrato, plan de pagos, recibos, mora y control del capital).

> **Estado del proyecto:** el flujo completo funciona de punta a punta (API, aplicación web y base de datos real). Cada sección indica qué existe hoy y qué está planificado; lo pendiente está en la [hoja de ruta](#hoja-de-ruta).

## Verificación del proyecto

Código de verificación: `LEARN-CAP-00A9235F`

## El problema

Un prestamista independiente de Honduras, con cerca de un año de operación y un negocio en crecimiento, lleva hoy su cartera a papel y lápiz: un bloc de notas y una calculadora.

- **Precalificación por chat:** le escribe por WhatsApp al interesado, le hace cinco preguntas y con las respuestas se forma una idea de si aplica. Las respuestas no quedan ordenadas ni son comparables.
- **Contratos:** una plantilla de Word en blanco que se envía por WhatsApp y que el cliente llena a mano.
- **Pagos:** no se entregan recibos.
- **Control:** para saber cuánto capital tiene colocado, cuánto interés genera o quién está atrasado, hay que sumar y revisar las notas.

## La solución

CrediSmart convierte ese proceso manual en un flujo de trabajo completo, y no solo en una hoja de cálculo:

1. **Evaluación.** El interesado responde las preguntas desde su teléfono, en un enlace público que el prestamista comparte por WhatsApp. El sistema aplica reglas configurables y devuelve un resultado orientativo (aplica, revisar o no aplica) **con las razones**. **La decisión final siempre es humana**, y si contradice al sistema debe dejar por escrito el motivo.
2. **Aprobación.** El prestamista define monto, interés, frecuencia, plazo y política de mora. El sistema calcula el plan de pagos, la tasa efectiva anual y genera el **contrato y el pagaré ya llenados** con los datos del cliente.
3. **Cobro.** Cada pago se registra y se aplica a la cuota más antigua (mora, luego interés, luego capital). La mora se calcula sola cada hora y se emite un **recibo en PDF con código QR** que cualquiera puede verificar sin iniciar sesión.
4. **Control.** Un tablero muestra el capital total, el dinero prestado, los intereses ganados, lo cobrado en el mes, la cartera en riesgo y los clientes en mora, respaldado por contabilidad de partida doble. Una bitácora encadenada con huellas digitales detecta si alguien altera el historial.

## Qué existe hoy

**Aplicación web** (`apps/web`, React + Vite), en español y adaptada a teléfono:

- Inicio de sesión, tablero, clientes, préstamos (nuevo, detalle, desembolso, cobro, reverso, **liquidación anticipada**, **prórroga de cuotas**), cobranza con recordatorio por WhatsApp y **bitácora de contactos con promesas de pago**, simulador, solicitudes de precalificación, **pagos reportados por los clientes**, **contabilidad** (libro diario, balance de comprobación, estado de resultados, balance general y aportes o retiros de capital), **importación de la cartera del cuaderno** (CSV), **exportación de clientes, préstamos y pagos** (CSV), **aviso de privacidad**, bitácora, equipo y cambio de contraseña.
- Página pública de **verificación de recibos** (`/verificar/…`) y **formulario público de solicitud** (`/aplicar/…`).
- **Portal del cliente:** el dueño le da acceso con un clic; el cliente consulta sus préstamos, cuotas y pagos, ve **a qué cuentas pagar**, descarga su **contrato, recibos y constancia de cancelación**, **avisa que ya pagó** con la foto del comprobante (el prestamista lo revisa y, al aprobarlo, se registra el pago con su recibo) y **pide un préstamo** (una persona decide).
- **Más funciones del prestamista:** referencias personales y **documentos** del cliente (foto o PDF), **fiador** del préstamo (sale en el contrato), escaneo del **contrato firmado**, **control de caja** al desembolsar, **castigo** de préstamos incobrables con asiento contable, **checklist de entrevista**, **pedidos de clientes**, **configuración del negocio** (datos legales en contrato y recibos, tope legal de tasa, valores iniciales), tablero con **concentración y liquidez**, restablecer contraseñas del equipo, **copia completa de los datos en JSON**, **guía de riesgo explicable** en la ficha del cliente y en cada pedido (solo con su historial de pagos, con los motivos y las reglas a la vista; no decide nada) **conciliación bancaria** (el estado de cuenta del banco en CSV contra los pagos y avisos del sistema; no guarda nada), **ruta del día** del cobrador (a quién ver hoy, en orden), **ubicación opcional al cobrar** (la persona decide en cada cobro; solo la ve el dueño) **alertas del tablero** cuando se pasan los límites de concentración y liquidez que el dueño configura, **control de capital** (no se crea, ni se aprueba un pedido, de un préstamo que no quepa en el capital disponible; con el capital agotado no entra ninguno), **bitácora en frases** que cualquiera entiende, **campos numéricos con su longitud exacta** (DNI de 13 dígitos, teléfono de 8, RTN de 14 y montos solo con números), tablero ligero con el detalle en Contabilidad, **menú que se adapta al teléfono** y **modo claro u oscuro** con una paleta de colores documentada (`docs/paleta-de-colores.md`) y vigilada por una prueba automática de legibilidad.
- **Correo (se enciende con un proveedor; sin él, todo funciona igual):** **«¿Olvidaste tu contraseña?»** con un enlace de un solo uso que vence a los 30 minutos; **«Mi correo»** en el menú de la cuenta para agregar o cambiar el correo, comprobado con un código de 6 dígitos; y **cada aviso de la campana llega también por correo** a quien tiene su correo comprobado (se puede apagar). Se envía por la API web de Brevo, no por SMTP.
- **Pagar la suscripción por transferencia:** la plataforma registra sus cuentas de banco; el prestamista las ve en «Mi suscripción», paga y **avisa su pago** (fecha, referencia y, si quiere, el comprobante); la plataforma lo compara con su banco y lo **confirma** (la factura queda pagada) o lo **rechaza con un motivo**. Es el puente hasta que exista el cobro con tarjeta.
- **Marca propia del prestamista:** su **logo** y el **color** de su negocio salen en la página que ven sus clientes (`/l/…`), en su inicio de sesión y en los recibos, el contrato y la constancia de cancelación. Sin ellos, los colores de CrediSmart.
- **Constancia de pagos que controla el cliente:** en lugar de un historial compartido entre prestamistas (actividad de buró de crédito, regulada), el prestamista emite a **su** cliente un papel con los hechos de cómo le ha pagado y un **código de verificación**; la persona decide a quién se lo muestra, puede **anularlo** y, si quiere, **adjuntarlo a su solicitud del mercado** (los demás prestamistas ven los hechos y quién los emitió, nunca su nombre). Cualquiera comprueba el código en `/constancia/…`.
- **Cartera por cobrador:** el dueño asigna clientes a cada cobrador (uno por uno o en lote desde Clientes, o toda la cartera de alguien que se va con «Pasar su cartera»). El cobrador ve y toca **solo su cartera**: clientes, préstamos, cobranza, ruta del día, cobros, recibos, contactos y archivos; lo ajeno «no existe» para él (404). Un cliente que registra un cobrador nace en su cartera; uno sin cobrador lo ve solo el dueño. Cobranza trae los **resultados por cobrador** del mes (clientes, saldo, atraso y cobrado). El cobrador ya no ve el tablero del negocio (capital, ingresos y clientes de los demás).
- **Verificación en dos pasos (2FA):** en «Mi seguridad», con una app autenticadora (Google Authenticator, Microsoft Authenticator, Authy, 1Password o Bitwarden; estándar TOTP) y **10 códigos de respaldo** de un solo uso. Con ella, la contraseña sola no abre la cuenta; es **obligatoria para el administrador de plataforma** y opcional para los demás. Quien perdió su teléfono se la pide al dueño (equipo) o a la plataforma, que se la quitan y queda en la bitácora. Sin cuentas externas ni costo.
- **API para otros sistemas:** el dueño crea en Configuración una **clave de API** por cada sistema que quiera conectar (contabilidad, una hoja de cálculo). Es de **solo lectura**, se muestra completa **una sola vez** (después solo queda su resumen SHA-256, como una contraseña), tiene su propio límite de 60 peticiones por minuto, se revoca al instante y entrega lo mínimo: el DNI sale enmascarado y no hay teléfonos ni direcciones. Rutas `/api/v1/integration/*` (préstamos, clientes, resumen y contabilidad), documentadas en el OpenAPI.
- **Lectura de comprobantes (OCR):** al avisar un pago con la foto del comprobante, «Leer el comprobante» **sugiere** monto, fecha y referencia; la persona los revisa y toca «Usar estos datos». Se lee **en el propio equipo** (Tesseract en WebAssembly, servido desde este mismo sitio): la foto no se envía a ningún servidor para esto. Es una ayuda: las fotos de mala calidad se leen mal, y lo que no se reconoce se deja vacío.
- **Instalable y con modo sin conexión (PWA):** abre sin internet y **los cobros hechos sin conexión se guardan en el equipo y se envían solos al volver la señal, sin duplicarse** ([ADR 0011](docs/adr/0011-cobros-sin-conexion-con-cola-e-idempotencia.md)). Limitación: solo se puede cobrar un préstamo que se abrió con conexión, y el recibo se emite al enviar.

**API** (`apps/api`, Fastify, arquitectura hexagonal): sesiones seguras, roles (dueño, cobrador, contador, cliente), validación de todo lo que entra, límites de intentos, cabeceras de seguridad, cálculo automático de mora, PDF de recibo y de contrato/pagaré.

**Dominio** (`packages/domain`, TypeScript puro sin base de datos ni framework): dinero en centavos enteros, planes de cuotas (interés fijo, sobre saldo y solo interés), políticas de mora, reparto de pagos, partida doble, tasa efectiva anual con tope legal configurable y motor de precalificación explicable.

**Base de datos** (`db/migrations`, PostgreSQL con SQL escrito a mano, sin ORM): 32 migraciones versionadas; pagos, asientos y bitácora inmutables por triggers; seguridad por fila activada en todas las tablas; el DNI de los clientes se guarda **cifrado** (AES-256-GCM).

**Documentación de la API:** OpenAPI 3.1 de todas las rutas en [`docs/api`](docs/api/README.md) (también en vivo en `/api/v1/openapi.json`), generada desde el código: una prueba falla si falta una ruta o si una queda sin protección por error.

**Pruebas:** 1464 pruebas automáticas (295 de dominio, 617 de la API, 154 de integración contra PostgreSQL real, 359 de la web (incluida una auditoría de accesibilidad con axe-core), 24 de contratos y 15 de herramientas), más un recorrido de punta a punta en un navegador real (`pnpm e2e`) y una prueba de carga (`pnpm load`); ver [`docs/operaciones/pruebas.md`](docs/operaciones/pruebas.md) y [`docs/security.md`](docs/security.md), incluidas pruebas de propiedades con fast-check, de concurrencia (dos cobros simultáneos con la misma clave no se duplican), de **acceso indebido entre organizaciones** y una **prueba de arquitectura** que hace cumplir los límites entre capas y módulos. Cobertura de líneas: dominio 98 %, API 94 % (solo unitarias), web 90 %, contratos 98 %.

## Cómo correrlo

Requisitos: Node 24, pnpm 12 y un PostgreSQL (local o Supabase).

```bash
pnpm install
cp .env.example .env            # completa DATABASE_URL y genera las llaves:
pnpm --filter @app/api keys:generate
pnpm --filter @app/api db:migrate
pnpm --filter @app/api db:seed:demo   # organización ficticia con usuarios de prueba

pnpm dev:api    # API en http://localhost:3000
pnpm dev:web    # web en http://localhost:5173 (reenvía /api a la API)
```

Para servirlo todo desde un solo proceso (como en producción): `pnpm build && pnpm start`. La guía de despliegue está en [`docs/operaciones/despliegue.md`](docs/operaciones/despliegue.md). Para dejar el negocio en cero y cargar un negocio de ejemplo con 10 clientes (pruebas, presentación): [`docs/operaciones/reiniciar-datos.md`](docs/operaciones/reiniciar-datos.md). Para que el equipo aprenda a usar y entender el sistema: [`docs/equipo/`](docs/equipo/) (guía de uso, qué significa cada cosa, cómo está construido y preguntas frecuentes).

Pruebas: `pnpm test` (unitarias, sin base de datos) y `pnpm --filter @app/api test:integration` (necesita un PostgreSQL **local**; se niega a correr contra una base remota).

## Principios de diseño

- **Que cuadre, siempre:** los números se pueden demostrar (partida doble e invariantes verificados con pruebas).
- **El dinero no se edita, se compensa:** pagos y asientos son inmutables; un error se corrige con un reverso.
- **Evidencia por defecto:** cada operación relevante deja un rastro auditable y encadenado.
- **Configurable, no cableado:** tasas, mora, preguntas de precalificación y topes legales son datos, no constantes.
- **Explicable antes que "inteligente":** el sistema orienta; no aprueba ni rechaza personas por sí solo.
- **Privacidad:** el DNI se guarda cifrado, se muestra enmascarado y solo se descifra para el contrato.

## Stack

| Capa | Tecnología |
|---|---|
| Lenguaje | TypeScript (frontend y backend) |
| Frontend | React + Vite, TanStack Query |
| Backend | Fastify, arquitectura hexagonal, monolito modular ([ADR 0010](docs/adr/0010-api-fastify-y-sesiones-con-cookie.md)) |
| Base de datos | PostgreSQL con SQL escrito a mano (sin ORM), alojada en Supabase |
| Documentos | pdfkit y qrcode (recibo, contrato y pagaré) |
| Validación | Zod, compartido entre API y web |
| Pruebas | Vitest, fast-check (propiedades), Testing Library |

## Arquitectura

Monolito modular con puertos y adaptadores. La lógica financiera vive en un paquete de dominio en TypeScript puro; los casos de uso dependen solo de puertos (reloj, generador de ids, unidad de trabajo, repositorios) y tienen adaptadores para PostgreSQL y para memoria (pruebas rápidas).

```
apps/api            API: módulos identidad, clientes, préstamos, cobranza,
                    contabilidad, reportes, precalificación y auditoría
apps/web            Aplicación web para el prestamista y el cliente
packages/domain     Motor financiero puro
packages/contracts  Esquemas y tipos compartidos entre API y web
db/migrations       Migraciones SQL versionadas
docs/               Arquitectura (C4), decisiones (ADR) y operaciones
```

## Hoja de ruta

| Fase | Contenido | Estado |
|---|---|---|
| 0. Fundaciones | Repositorio, flujo de Git, motor de cuotas con pruebas | Hecho |
| 1. Núcleo operativo | Esquema de datos, autenticación, clientes, préstamos, pagos, recibos, mora, tablero | Hecho |
| 2. Documentos y flujo de solicitud | Contrato y pagaré, precalificación con enlace público, portal del cliente (consulta) | Hecho (el texto legal del contrato es un **borrador** pendiente de revisión por un abogado) |
| 3. Producción | Despliegue en un solo servicio, base de datos en Supabase | Guía y Dockerfile listos |
| 4. Calidad y operación | Pruebas de arquitectura, integración continua con cobertura y búsqueda de secretos, exportación del modelo de datos, modo sin conexión para cobros, prueba E2E y de carga, documento de seguridad (ASVS nivel 1) | Hecho (falta el token de SonarCloud) |
| 4b. Riesgo, cobro y alertas (R2) | Guía de riesgo explicable, conciliación bancaria, ruta del día, ubicación al cobrar y alertas de concentración y liquidez | Hecho |
| 5. Pendiente (R2) | Lecturas sin conexión cifradas localmente, envío automático de mensajes por WhatsApp, lectura automática de comprobantes (la recuperación de contraseña por correo y el segundo factor ya están hechos) | Planificado |

## Cómo contribuir y flujo de trabajo

- Ramas cortas desde `main` y cambios mediante pull requests.
- Mensajes de commit con [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`, `test:`, `refactor:`, `chore:`).
- Nunca se versionan secretos: las variables de entorno van en `.env` (ignorado) y se documentan en `.env.example`.

## Licencia

Software propietario. Todos los derechos reservados. El código se publica con fines académicos y de evaluación; no se concede licencia de uso, copia ni distribución.
