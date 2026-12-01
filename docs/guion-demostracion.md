# Guion de la demostración (feria, 5 a 7 minutos)

Siempre con la **organización de demostración** (datos ficticios). Nunca mostrar datos de clientes reales.

## Antes de empezar (10 minutos antes)

1. Abre la dirección pública del sistema (la de Render) y **espera a que cargue**: si el servicio estaba dormido, tarda hasta 1 minuto.
2. Inicia sesión como **dueño**: `dueno@credismart.app` (la contraseña la tienes tú; no se escribe en el repositorio).
3. En otra pestaña, inicia sesión como cliente o ten abierta la página `/aplicar/credito-inteligente` en el teléfono.
4. Ten a la mano el teléfono para escanear un recibo.
5. Plan B si falla internet: la aplicación abre desde la memoria del navegador (modo sin conexión) y puedes mostrar el cobro guardado; ver `docs/operaciones/despliegue.md` para el plan B con `cloudflared`.

## Historia en 7 pasos

**1. El problema (30 s).** «Mauricio presta con su propio capital y lo lleva en un cuaderno y una calculadora. Pre-califica por WhatsApp, el contrato es una plantilla de Word y no da recibos.»

**2. El tablero (45 s).** Muestra **Tablero**: capital total, intereses ganados, cobrado del mes, vencido por cobrar y la cartera en riesgo. «Antes esto eran horas de sumar a mano.»

**3. Una solicitud de principio a fin (90 s).**
- En el teléfono, abre el enlace público y llena la solicitud (nombre, teléfono y las 5 preguntas).
- En **Solicitudes**, abre la nueva: el sistema dice **aplica / revisar / no aplica y por qué**.
- Decide tú. Si decides **en contra** del sistema, te obliga a escribir una nota. «La decisión sobre una persona siempre es humana.»

**4. Un préstamo (60 s).** **Nuevo préstamo** → elige cliente, monto, tasa y mora → muestra el plan de cuotas y la **tasa efectiva anual** → **Aprobar** → botón **Contrato y pagaré** (PDF ya lleno). «Reemplaza la plantilla de Word.»

**5. El cobro y el recibo (75 s).** Abre un préstamo en mora (por ejemplo PR-0006) → **Registrar pago** → muestra cómo se reparte (mora, interés, capital) → abre el **recibo en PDF** → **escanea el QR con el teléfono**: abre la página que dice «Recibo auténtico». «Cualquiera puede comprobar que el recibo es real.»

**6. Sin internet (45 s).** Con un préstamo abierto, desactiva el internet del equipo → **Registrar pago** → «Cobro guardado sin conexión» → vuelve el internet → el cobro se envía solo y **no se duplica**. «Un prestamista cobra donde no hay señal.»

**7. Confianza (45 s).** Muestra **Bitácora** («integridad verificada: nadie alteró el historial») y **Contabilidad** («lo que tienes = lo que es tuyo»). Menciona: DNI cifrado, pagos que no se editan y 900 pruebas automáticas.

## Si preguntan…

| Pregunta | Respuesta honesta |
|---|---|
| ¿Ya lo usa Mauricio? | Está construido para él con su flujo real; antes de usarlo con dinero real falta que un abogado revise el contrato y el tope legal de tasas, y confirmar con él algunas reglas. |
| ¿Por qué no usaron un ORM? | Es la única restricción del curso; usamos PostgreSQL con SQL escrito a mano para controlar triggers, índices y seguridad por fila. |
| ¿Por qué Fastify y no NestJS? | Menos riesgo antes de la entrega; la lógica de negocio no depende del framework (ver ADR 0010). |
| ¿Qué pasa si se cae internet al cobrar? | El cobro se guarda en el equipo con su clave de idempotencia y se envía solo; no se duplica (ADR 0011). |
| ¿Qué falta? | Avisos automáticos por WhatsApp, lectura automática de comprobantes y segundo factor (etapa R2). La primera versión está completa y de R2 ya están la guía de riesgo, la conciliación bancaria, la ruta del día, la ubicación al cobrar y las alertas de liquidez. |
| ¿Es seguro? | Sesiones con cookie HttpOnly, contraseñas con scrypt, roles, DNI cifrado, seguridad por fila y una prueba que intenta acceder a datos de otra organización. Un fallo real de ese tipo se encontró y se corrigió. |

## Después de la demostración

- Si cobraste pagos de prueba en la organización de demostración, no importa: son datos ficticios.
- No dejes la sesión abierta en un equipo compartido.
