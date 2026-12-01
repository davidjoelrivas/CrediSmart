# Guion explicativo para presentar CrediSmart al equipo (12 a 15 minutos)

Para hablar con tus compañeros: qué es, por qué se hizo, cómo está construido y qué significa cada pantalla. Cada bloque trae **qué decir** (en tus palabras) y, cuando aplica, **qué mostrar**.

> Si la demo está casi vacía, no pasa nada: explica cada pantalla con lo que dice este guion y, si quieres verla llena, antes de presentar corre el comando de limpieza con `--sample` (carga clientes, préstamos y pagos de ejemplo).

---

## 1. Por qué hicimos este proyecto (1 min)

**Qué decir:**
- «Tenemos un cliente real: **Mauricio Mejía**, de Crédito Inteligente, en San Nicolás, Copán. Presta con su propio dinero.»
- «Hoy lleva todo en **un cuaderno y una calculadora**. Pre-califica por WhatsApp, el contrato es una **plantilla de Word en blanco** que el cliente llena a mano y **no da recibos**.»
- «Consecuencia: no sabe en tiempo real cuánto tiene, quién se atrasó ni cuánto ha ganado, y si hay una discusión no puede demostrar nada.»
- «CrediSmart reemplaza ese cuaderno: lleva el ciclo completo de un préstamo y le muestra al dueño cuánto capital tiene y cuánto ha ganado.»

## 2. Qué hace, en una línea por función (2 min)

**Qué decir:** «El ciclo completo de un préstamo, dentro de un solo sistema.»

| Paso | Qué hace el sistema |
|---|---|
| Solicitud | Un enlace público con 5 preguntas; el sistema orienta (aplica / revisar / no aplica) y **explica por qué**. La decisión siempre es de una persona. |
| Simulación | Calcula el plan de cuotas, el total y la **tasa efectiva anual (TEA)**, que es el costo real. |
| Aprobación y contrato | Aprueba y genera el **contrato y pagaré en PDF ya llenados** con los datos del cliente. |
| Desembolso | Registra la entrega del dinero. |
| Cobros | Registra pagos, los reparte solos (mora → interés → capital) y emite un **recibo con código QR** verificable. |
| Cobranza | Lista de atrasados, recordatorio por WhatsApp y **bitácora de contactos y promesas de pago**. |
| Contabilidad | Partida doble invisible: el dueño ve balance, estado de resultados y libro diario sin ser contador. |
| Cliente | Portal donde ve sus cuotas, a qué cuentas pagar, descarga su contrato y recibos, **avisa que ya pagó** con la foto del comprobante y **pide préstamos**. |
| Sin internet | Un cobro se guarda en el teléfono y se envía solo después, **sin duplicarse**. |

## 3. Cómo está construido (3 min)

**Qué decir:**
- «Es **una sola aplicación** que sirve la pantalla y la lógica, con una base de datos detrás. Se abre desde el navegador y se instala en el teléfono como app (PWA).»

**El stack, de un vistazo:**

| Capa | Herramienta | Para qué |
|---|---|---|
| Lenguaje | **TypeScript** en todo | Un solo lenguaje en pantalla, servidor y reglas; el compilador atrapa errores |
| Pantalla | **React 19 + Vite**, TanStack Query | La interfaz |
| Servidor | **Fastify 5** | La API |
| Datos | **PostgreSQL con SQL escrito a mano** (sin ORM, restricción del curso), en **Supabase** | Guardar todo |
| Contratos | **Zod** | Una sola definición de datos para pantalla y servidor |
| Documentos | **PDFKit y QRCode** | Contratos, recibos y códigos QR |
| Pruebas | **Vitest y fast-check** | 971 pruebas automáticas |
| Despliegue | **Docker en Render**, **GitHub Actions** como CI | Publicar y revisar cada cambio |
| Repositorio | **Monorepo con pnpm**: `apps/web`, `apps/api`, `packages/domain`, `packages/contracts` | Todo en un solo lugar |

**La arquitectura en una frase:** «**Arquitectura hexagonal en un monolito modular**: las reglas del negocio (cuotas, intereses, mora, contabilidad) son código puro que no depende de la base de datos ni del framework. Por eso se prueban solas y el sistema crece sin enredarse. Hay una prueba que **falla si alguien rompe esa separación**.»

**Tres decisiones que vale la pena mencionar:**
1. **El dinero va en enteros de centavos**, nunca con decimales, para que no haya errores de redondeo.
2. **Pagos y asientos no se editan ni se borran**: un error se corrige con un reverso. La propia base de datos lo impide.
3. **La bitácora está encadenada**: cada registro incluye la huella del anterior, y si alguien altera uno, se detecta.

## 4. Recorrido por las pestañas: qué significa cada una (6 min)

### Tablero: la foto del negocio
**Qué decir:** «Lo primero que ve el dueño al entrar.»

| Tarjeta | Qué significa |
|---|---|
| **Capital total** | Caja y bancos **más** lo que está prestado. Es lo que vale el negocio hoy: lo prestado sigue siendo tuyo porque te lo deben. |
| **Intereses ganados** | Los intereses que ya se **cobraron**. Debajo, la mora cobrada. |
| **Cobrado este mes** | Todo lo recibido desde el día 1 del mes. |
| **Vencido por cobrar** | Lo que ya debió pagarse y no se pagó, y cuántos préstamos están en mora. |
| **Dónde está tu dinero** | Qué parte está en caja y bancos y cuál prestada; préstamos activos, pendientes de firma y terminados. |
| **Salud de la cartera** | Qué porcentaje del capital está en préstamos atrasados más de 7 y más de 30 días. **Menos de 5 % se considera sano.** Es la medida de riesgo más importante. |
| **Más atrasados / Próximos 7 días / Últimos pagos** | A quién cobrar ya, qué vence esta semana y los últimos cobros. |

**Idea clave:** «El capital total solo cambia por dos cosas: aportes o retiros del dueño, y ganancias. Prestar o cobrar capital solo mueve el dinero de lugar.»

### Las demás pestañas, en una línea cada una
| Pestaña | Para qué sirve (qué decir) |
|---|---|
| **Clientes** | Registrar y buscar a las personas a las que se presta. El DNI **va cifrado** y siempre se ve enmascarado. En la ficha: **guía de riesgo** (solo con su historial de pagos, con los motivos y las reglas a la vista; no decide nada), referencias, fotos de los documentos y acceso al portal. |
| **Préstamos** | Todos los créditos, de la aprobación al último pago. Aquí se crea el préstamo, se genera el contrato, se desembolsa, se cobra y se corrige. Estados: pendiente de firma, activo, en mora, pagado. |
| **Solicitudes** | La bandeja de precalificación: lo que llega por el enlace público. El sistema sugiere y explica; **la persona decide**, y si contradice al sistema debe escribir una nota. |
| **Pedidos de clientes** | Los préstamos que los clientes piden desde su portal. El sistema muestra su situación (préstamos activos y atraso); **el dueño aprueba o rechaza** (con motivo) y desde ahí crea el préstamo ya con lo que pidió. |
| **Mi ruta de hoy** | Para quien cobra: la lista de a quién ver hoy y en qué orden (primero quien prometió pagar hoy, luego los más atrasados, al final los que vencen hoy), con botones para llamar, escribir por WhatsApp y abrir la dirección en el mapa. Solo informa: cobrar y anotar contactos se hace en cada préstamo. |
| **Conciliación** | Subes el estado de cuenta de tu banco (CSV) y el sistema te dice qué entradas de dinero ya están registradas, cuáles son avisos de pago por aprobar y cuáles nadie explica. Solo lee: no guarda el archivo ni cambia nada; tú apruebas lo que corresponda. |
| **Pagos reportados** | Los avisos de «ya pagué» que mandan los clientes. **No mueven dinero** hasta que alguien los aprueba; al aprobar se registra el pago real con su recibo. |
| **Cobranza** | La lista de trabajo del cobrador: atrasados del más urgente al menos urgente, con recordatorio por WhatsApp y registro de cada contacto y promesa (pendiente, cumplida o incumplida). |
| **Contabilidad** | Aquí se **pone el capital inicial** (Aporte o retiro de capital) y se ven los reportes: resumen, libro diario y balance. Dice si **la contabilidad cuadra**. |
| **Importar cartera** | Pasar los préstamos del cuaderno al sistema desde un CSV. Se revisa todo antes de guardar y se importa **todo o nada**. |
| **Exportar datos** | Descargar clientes, préstamos y pagos en CSV, y una **copia completa en JSON** con huella de integridad: la información siempre es del prestamista. |
| **Simulador** | Probar monto, tasa y plazo con un cliente **sin guardar nada**. Muestra cuotas, total y TEA. |
| **Bitácora** | El historial de todo lo importante, inalterable y encadenado. Dice **«integridad verificada»**. |
| **Equipo** | Crear usuarios, restablecer contraseñas, registrar las **cuentas donde recibes pagos** y ver qué puede hacer cada rol. |
| **Configuración** | Los datos de tu negocio (RTN, permiso, dirección: salen en contrato y recibos), el **tope legal de la tasa** los valores con que se abre un préstamo nuevo y los **límites de alerta** (cuánto de tu capital puede estar en una sola persona y cuántos días de desembolsos debe cubrir tu caja). El tablero avisa cuando se pasan; son avisos, no bloquean nada. |

### Los roles
**Qué decir:** «Cada persona ve solo lo que le toca.»
- **Dueño:** todo; decide quién recibe dinero y corrige errores.
- **Cobrador:** cobra, registra clientes y contactos; no mueve capital ni revierte pagos.
- **Contador:** solo consulta y descarga datos.
- **Cliente:** su portal; ve lo suyo y avisa pagos.

### El recibo
**Qué decir:** «Cada pago genera un recibo con folio (`REC-000001`), el desglose de cómo se aplicó y un **QR**. Cualquiera lo escanea y ve **"Recibo auténtico"**. Si el pago se revierte, el recibo queda **anulado**.»

## 5. Seguridad y calidad (1 min)
- Contraseñas con **scrypt**, bloqueo tras 5 intentos, sesión por cookie segura que dura 12 horas.
- **Roles y permisos** en cada operación y **aislamiento entre organizaciones**: hay una prueba que intenta entrar a datos de otra organización. Una vez encontró un fallo real y se corrigió.
- **971 pruebas automáticas** (293 de reglas, 388 de API, 70 contra PostgreSQL real, 201 de pantallas, 14 de contratos, 5 de herramientas), un recorrido completo en navegador real y una prueba de carga, cobertura de 87 a 98 % y un CI que corre en cada cambio.

## 6. Qué falta y qué sigue (1 min)
**Qué decir con honestidad:**
- «**Falta:** avisos automáticos por WhatsApp, lectura automática de comprobantes y segundo factor: son de la etapa siguiente. **La primera versión está completa**, y ya tiene guía de riesgo, conciliación bancaria, ruta del día, ubicación al cobrar y alertas de liquidez.»
- «**Antes de usarlo con dinero real:** un plan de base de datos con respaldos (el gratuito no los tiene), la revisión de un abogado para el contrato y el aviso de privacidad, y que Mauricio confirme algunas reglas.»
- «Hoy corre en planes **gratuitos** de Render y Supabase; se cotiza un plan de pago cuando Mauricio lo use con datos reales.»

## 7. Si preguntan
| Pregunta | Respuesta corta |
|---|---|
| ¿Por qué sin ORM? | Restricción del curso; SQL a mano nos da control de candados, índices y seguridad por fila. |
| ¿Por qué Fastify y no NestJS? | Menos riesgo; la lógica no depende del framework (decisión documentada en un ADR). |
| ¿Y si se cae internet al cobrar? | El cobro se guarda en el equipo con una clave única y se envía solo; no se duplica. |
| ¿Por qué la TEA sale tan alta? | Porque convierte un 5 % mensual con cuotas quincenales a un año; es justo lo que el sistema transparenta. |
| ¿Ya lo usa Mauricio? | Está hecho para él con su flujo real; falta lo legal y la base con respaldos antes de datos reales. |
